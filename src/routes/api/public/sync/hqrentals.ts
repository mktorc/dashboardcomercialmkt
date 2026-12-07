import { fetchAll } from "@/lib/fetch-all";
import { createFileRoute } from "@tanstack/react-router";
import { isSyncAuthorized } from "@/lib/sync-auth";
import { recordSyncRun } from "@/lib/sync-runs";
import { notifyReservationsOpened } from "@/lib/push.server";
import { mapReservation, type HqReservation } from "@/lib/hq-reservation";
import { extractFleetVehicle, extractSegments, type FleetVehicleRow } from "@/lib/hq-segments";

// Sincronização HQ Rentals -> tabela `reservations`.
// Autenticação HQ: Basic base64(`${HQ_TENANT_TOKEN}:${HQ_USER_TOKEN}`).
// Proteção do endpoint: header Authorization: Bearer <LOVABLE_CRON_SECRET>.

export const Route = createFileRoute("/api/public/sync/hqrentals")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isSyncAuthorized(request)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        const baseUrl = process.env["HQ_BASE_URL"];
        const tenant = process.env["HQ_TENANT_TOKEN"];
        const user = process.env["HQ_USER_TOKEN"];
        if (!baseUrl || !tenant || !user) {
          return Response.json({ error: "HQ Rentals credentials not configured" }, { status: 500 });
        }

        const basic = btoa(`${tenant}:${user}`);
        const base = `${baseUrl.replace(/\/$/, "")}/car-rental/reservations`;
        // ?days=N: modo incremental (a API devolve as mais recentes primeiro).
        // Sem o parâmetro: histórico completo (acionamento manual).
        const daysParam = Number(new URL(request.url).searchParams.get("days"));
        const cutoff = daysParam > 0 ? Date.now() - daysParam * 86400000 : null;
        const openFrom = Date.now() - 86400000;
        // Hora em que a leitura do HQ começou: o que o webhook gravar depois disso é mais novo que esta lista.
        const startedAt = new Date().toISOString();

        const all: HqReservation[] = [];
        let page = 1;
        let lastPage = 1;
        do {
          const hqRes = await fetch(`${base}?page=${page}`, {
            headers: { Authorization: `Basic ${basic}`, Accept: "application/json" },
          });
          if (!hqRes.ok) {
            const body = await hqRes.text();
            return Response.json(
              { error: `HQ Rentals respondeu ${hqRes.status}`, detail: body.slice(0, 500) },
              { status: 502 },
            );
          }
          const payload = (await hqRes.json()) as {
            data?: HqReservation[];
            last_page?: number;
          };
          const data = payload.data ?? [];
          lastPage = payload.last_page ?? 1;
          page += 1;
          if (cutoff !== null) {
            // Reservas em aberto (devolução de ontem em diante) também entram: cancelamentos e
            // mudanças de data feitos depois da criação alteram a ocupação futura. Também entram as
            // alteradas na janela (ex.: contrato fechado com extras depois da devolução), senão os
            // valores ficam diferentes do HQ. Por isso percorre todas as páginas, mas só grava essas.
            all.push(
              ...data.filter(
                (r) =>
                  Date.parse(String(r["created_at"] ?? "")) >= cutoff ||
                  Date.parse(String(r["updated_at"] ?? "")) >= cutoff ||
                  Date.parse(String(r["return_date"] ?? "")) >= openFrom,
              ),
            );
          } else {
            all.push(...data);
          }
        } while (page <= lastPage);

        const users = new Map<string, string>();
        for (let up = 1; up <= 20; up++) {
          const ur = await fetch(`${baseUrl.replace(/\/$/, "")}/users?page=${up}`, {
            headers: { Authorization: `Basic ${basic}`, Accept: "application/json" },
          });
          if (!ur.ok) break;
          const uj = (await ur.json()) as { data?: { data?: HqReservation[]; last_page?: number } };
          const pageUsers = uj.data?.data ?? [];
          pageUsers.forEach((u) =>
            users.set(String(u["id"]), String(u["full_name"] ?? u["first_name"] ?? "").trim()),
          );
          // HQ does not always return last_page: keep paging until an empty page.
          if (!pageUsers.length) break;
          if (uj.data?.last_page && up >= uj.data.last_page) break;
        }
        // A paginação do HQ pode repetir uma reserva entre páginas (criação durante a leitura): o upsert não aceita duplicadas.
        let mapped = [
          ...new Map(
            all
              .map((raw) => ({ raw, row: mapReservation(raw, users) }))
              .filter(({ row }) => row.reservation_id !== "")
              .map((m) => [m.row.reservation_id, m] as const),
          ).values(),
        ];
        let rows = mapped.map(({ row }) => row);
        // Log diagnóstico dos primeiros registos para verificar se taxas e cobranças estão a ser extraídas
        if (rows.length > 0) {
          const sample = rows.slice(0, 3);
          const hasMiscellaneous = sample.some((r) => r.miscellaneous_price > 0);
          const hasAdditional = sample.some((r) => r.additional_charges_price > 0);
          console.log(
            `[HQ Sync] Processados ${rows.length} registos. Amostra: ${JSON.stringify(
              sample.map((r) => ({
                id: r.reservation_id,
                total: r.total_amount,
                rack_rate: r.rack_rate,
                misc: r.miscellaneous_price,
                addl: r.additional_charges_price,
              })),
              null,
              2,
            )}`,
          );
          console.log(
            `[HQ Sync] Registos com Taxas Diversas: ${hasMiscellaneous ? "SIM" : "NÃO"}, com Cobranças Adicionais: ${hasAdditional ? "SIM" : "NÃO"}`,
          );
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // Tamanho da frota (para a taxa de ocupação)
        const vehicleIds = new Set<string>();
        const fleetRows = new Map<number, FleetVehicleRow>();
        const classOf = new Map<number, number>();
        for (let vp = 1; vp <= 50; vp++) {
          const vr = await fetch(`${baseUrl.replace(/\/$/, "")}/fleets/vehicles?page=${vp}`, {
            headers: { Authorization: `Basic ${basic}`, Accept: "application/json" },
          });
          if (!vr.ok) break;
          const vj = (await vr.json()) as { data?: HqReservation[]; last_page?: number };
          const before = vehicleIds.size;
          (vj.data ?? [])
            .filter((v) => !v["deleted_at"])
            .forEach((v) => {
              vehicleIds.add(String(v["id"]));
              classOf.set(Number(v["id"]), Number(v["vehicle_class_id"]));
              const fleetRow = extractFleetVehicle(v);
              if (fleetRow) fleetRows.set(fleetRow.id, fleetRow);
            });
          if (vehicleIds.size === before || vp >= (vj.last_page ?? 1)) break;
        }
        const vehicles = vehicleIds.size;
        const soldIds: number[] = [];
        // A lista do HQ omite os veículos que já saíram da frota, mas o histórico precisa deles na
        // capacidade. Os que aparecem nas reservas e não estão na lista vêm do endpoint de detalhe,
        // que devolve a data de saída.
        {
          const referenced = new Set<number>();
          for (const raw of all) {
            const info = Array.isArray(raw["reservation_vehicle_information"])
              ? (raw["reservation_vehicle_information"] as HqReservation[])
              : [];
            for (const v of info) {
              const id = Number(v["vehicle_id"]);
              if (Number.isFinite(id) && id > 0 && !fleetRows.has(id)) referenced.add(id);
            }
          }
          if (referenced.size > 0) {
            for (const id of referenced) {
              const dr = await fetch(`${baseUrl.replace(/\/$/, "")}/fleets/vehicles/${id}`, {
                headers: { Authorization: `Basic ${basic}`, Accept: "application/json" },
              });
              if (!dr.ok) continue;
              const dj = (await dr.json()) as { data?: HqReservation };
              const detail = dj.data;
              if (!detail || detail["deleted_at"]) continue;
              classOf.set(id, Number(detail["vehicle_class_id"]));
              // O relatório de Utilização do HQ não conta veículo com status "vendido" na capacidade,
              // nem nos meses em que ele ainda estava na frota (por isso passa de 100% em períodos antigos).
              if (String(detail["status"] ?? "").toLowerCase() === "sold") {
                soldIds.push(id);
                continue;
              }
              const fleetRow = extractFleetVehicle(detail);
              if (fleetRow?.exit_date) fleetRows.set(fleetRow.id, fleetRow);
            }
          }
        }
        if (vehicles > 0) {
          await supabaseAdmin
            .from("fleet_stats")
            .upsert({ id: 1, vehicles, updated_at: new Date().toISOString() });
        }
        // Frota com data de entrada (capacidade da ocupação). Veículos que saíram do HQ deixam a tabela.
        if (fleetRows.size > 0) {
          const { error: fleetError } = await supabaseAdmin.from("fleet_vehicles").upsert(
            [...fleetRows.values()].map((v) => ({ ...v, updated_at: new Date().toISOString() })),
            { onConflict: "id" },
          );
          if (fleetError) return Response.json({ error: fleetError.message }, { status: 500 });
          const { data: stored } = await supabaseAdmin
            .from("fleet_vehicles")
            .select("id, exit_date");
          // Veículos já saídos (com data de saída) ficam: contam na capacidade dos meses em que estavam na frota.
          const gone = (stored ?? [])
            .filter((v) => !fleetRows.has(v.id) && !v.exit_date)
            .map((v) => v.id);
          if (gone.length > 0) await supabaseAdmin.from("fleet_vehicles").delete().in("id", gone);
        }
        // Classes ativas do HQ: veículo de classe removida (ex.: "Extra") não entra na Utilização.
        const excludedVehicles = new Set<number>();
        {
          const cr = await fetch(`${baseUrl.replace(/\/$/, "")}/fleets/vehicle-classes`, {
            headers: { Authorization: `Basic ${basic}`, Accept: "application/json" },
          });
          if (cr.ok) {
            const cj = (await cr.json()) as { fleets_vehicle_classes?: HqReservation[] };
            const valid = new Set((cj.fleets_vehicle_classes ?? []).map((c) => Number(c["id"])));
            if (valid.size > 0)
              for (const [vid, cid] of classOf)
                if (Number.isFinite(cid) && !valid.has(cid)) excludedVehicles.add(vid);
          }
        }
        for (const vid of excludedVehicles) fleetRows.delete(vid);
        if (excludedVehicles.size > 0)
          await supabaseAdmin
            .from("fleet_vehicles")
            .delete()
            .in("id", [...excludedVehicles]);
        if (soldIds.length > 0)
          await supabaseAdmin.from("fleet_vehicles").delete().in("id", soldIds);
        // O sync leva um tempo entre ler o HQ e gravar. Se nesse meio o webhook atualizou uma reserva
        // (ex.: virou confirmed), a lista lida aqui está velha e voltaria o status para pending: pula essas.
        const recentes = await fetchAll((a, b) =>
          supabaseAdmin
            .from("reservation_status_history")
            .select("reservation_id")
            .gte("changed_at", startedAt)
            .range(a, b),
        );
        if (recentes.error) return Response.json({ error: recentes.error.message }, { status: 500 });
        const tocadas = new Set(
          (recentes.data as { reservation_id: string }[]).map((h) => h.reservation_id),
        );
        if (tocadas.size > 0) {
          mapped = mapped.filter(({ row }) => !tocadas.has(row.reservation_id));
          rows = mapped.map(({ row }) => row);
        }
        // Upsert em lotes para não estourar o limite de payload
        const BATCH = 500;
        for (let i = 0; i < rows.length; i += BATCH) {
          const { error } = await supabaseAdmin
            .from("reservations")
            .upsert(rows.slice(i, i + BATCH), { onConflict: "reservation_id" });
          if (error) {
            return Response.json({ error: error.message }, { status: 500 });
          }
        }

        // Trechos de veículo de cada reserva (base da ocupação, no critério do relatório de Utilização do HQ)
        const segments = [
          ...new Map(
            mapped
              .flatMap(({ raw, row }) =>
                extractSegments(raw, row.reservation_id, row.status, excludedVehicles),
              )
              .map((seg) => [`${seg.reservation_id}|${seg.seq}`, seg] as const),
          ).values(),
        ];

        // Trechos: grava por cima (chave reservation_id + seq) e só depois apaga os que sobraram (uma troca
        // de veículo pode reduzir a quantidade de trechos). Apagar tudo antes de reinserir deixava a Gestão
        // de Frota, que recarrega em tempo real, vendo carros livres no meio do sync.
        for (let i = 0; i < segments.length; i += BATCH) {
          const { error } = await supabaseAdmin
            .from("reservation_segments")
            .upsert(segments.slice(i, i + BATCH), { onConflict: "reservation_id,seq" });
          if (error) return Response.json({ error: error.message }, { status: 500 });
        }
        const qtd = new Map<string, number>(rows.map((r) => [r.reservation_id, 0]));
        for (const seg of segments)
          qtd.set(seg.reservation_id, (qtd.get(seg.reservation_id) ?? 0) + 1);
        const porQtd = new Map<number, string[]>();
        for (const [id, n] of qtd) porQtd.set(n, [...(porQtd.get(n) ?? []), id]);
        for (const [n, ids] of porQtd)
          for (let i = 0; i < ids.length; i += 200) {
            const { error } = await supabaseAdmin
              .from("reservation_segments")
              .delete()
              .in("reservation_id", ids.slice(i, i + 200))
              .gte("seq", n);
            if (error) return Response.json({ error: error.message }, { status: 500 });
          }

        await recordSyncRun("hqrentals");
        await notifyReservationsOpened();
        return Response.json({
          ok: true,
          synced: rows.length,
          segments: segments.length,
          fleet: fleetRows.size,
        });
      },
    },
  },
});
