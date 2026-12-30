// Alocação automática: coloca carro nas reservas sem carro no HQ (regras em frota-alocacao.ts).
// Com a chave desligada (Regras da frota), só mostra o que faria.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FrotaLocation, FrotaSegment, FrotaVehicle } from "@/lib/frota";
import { parseAdjustments, pinsOf, type DoneRow } from "@/lib/frota-ajustes";
import {
  ALOCACAO_APLICAR_DIAS,
  AUTOMATICO,
  planejarAlocacao,
  proximaGravacao,
  remanejaveisDe,
  type Alocacao,
} from "@/lib/frota-alocacao";
import { diariaPorCategoria, regrasDe } from "@/lib/frota-config";
import { carName } from "@/lib/frota-sugestao";
import { hqWallToInstant } from "@/lib/frota-timeline";

const DAY = 86_400_000;

/** Uma rodada; se alguma gravação não saiu, tenta de novo quem ficou sem carro, sem remanejar ninguém. */
export async function alocarFrota() {
  const r = await rodada(true);
  if (!r.ligada || !r.incompleta) return r;
  const r2 = await rodada(false);
  return { ...r2, linhas: [...r.linhas, "SEGUNDA TENTATIVA, sem remanejar", ...r2.linhas] };
}

async function rodada(remanejar: boolean) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient;
  const now = new Date();
  const desde = (dias: number) => new Date(now.getTime() - dias * DAY).toISOString();

  // Leitura que falha derruba a rodada: plano com dado faltando não pode ir para o HQ.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- builder do Supabase sem tipos
  const todas = async <T>(q: () => any): Promise<T[]> => {
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await q().range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...(data as T[]));
      if (data.length < 1000) return out;
    }
  };
  const [locations, vehicles, segs, done, reservas, log, cfg] = await Promise.all([
    todas<FrotaLocation>(() => db.from("fleet_locations").select("id, name, region").order("id")),
    todas<FrotaVehicle>(() =>
      db
        .from("fleet_vehicles")
        .select(
          "id, plate, label, vehicle_class_id, class_label, current_location_id, exit_date, entry_date",
        )
        .order("id"),
    ),
    todas<FrotaSegment>(() =>
      db
        .from("reservation_segments")
        .select(
          "reservation_id, seq, status, pick_up_at, return_at, vehicle_id, vehicle_class_id, pick_up_location_id, return_location_id",
        )
        .eq("status", "confirmed")
        .gte("return_at", desde(120))
        .order("reservation_id")
        .order("seq"),
    ),
    todas<DoneRow>(() => db.from("fleet_transfers_done").select("*").order("key")),
    todas<{ car_category: string | null; total_amount: number; rental_days: number }>(() =>
      db
        .from("reservations")
        .select("car_category, total_amount, rental_days")
        .eq("status", "confirmed")
        .gte("pick_up_at", desde(30))
        .lte("pick_up_at", now.toISOString())
        .order("reservation_id"),
    ),
    todas<{ reservation_id: string; vehicle_id: number; user_email: string | null }>(() =>
      db
        .from("fleet_hq_log")
        .select("reservation_id, vehicle_id, user_email")
        .eq("ok", true)
        .order("at", { ascending: false })
        .order("id", { ascending: false }),
    ),
    db.from("fleet_settings").select("regras").eq("id", 1).single(),
  ]);
  if (cfg.error) throw new Error(cfg.error.message);
  const regras = regrasDe(cfg.data.regras);

  const segments = segs.map((s) => ({
    ...s,
    pick_up_at: hqWallToInstant(s.pick_up_at),
    return_at: hqWallToInstant(s.return_at),
  }));
  const feitos = new Set(done.map((d) => d.key));
  const plano = planejarAlocacao({
    vehicles,
    segments,
    locations,
    now,
    pins: pinsOf(parseAdjustments(done)),
    regras,
    diarias: diariaPorCategoria(reservas),
    ...(remanejar ? { remanejaveis: remanejaveisDe({ segments, log, feitos, now }) } : {}),
  }).filter((a) => a.start <= now.getTime() + ALOCACAO_APLICAR_DIAS * DAY);

  const { aplicarCarro } = await import("@/lib/hq-frota.server");
  const linhas: string[] = [];
  const nome = (id: number | null) => {
    const v = vehicles.find((x) => x.id === id);
    return v ? carName(v) : `#${id}`;
  };
  const texto = (a: Alocacao) =>
    `${a.reservationId} (${a.classLabel ?? "?"}): ${a.atual != null ? `${nome(a.atual)} → ` : ""}${a.vehicle ? carName(a.vehicle) : "nenhum carro serve"}${a.transfer ? `, ${a.transfer.fromRegion} → ${a.transfer.toRegion}` : ""}`;

  for (const a of plano) {
    if (!a.vehicle) linhas.push(`FICA PARA A EQUIPE ${texto(a)}`);
    else if (!regras.alocacaoAutomatica) linhas.push(`SIMULAÇÃO ${texto(a)}`);
  }
  if (!regras.alocacaoAutomatica) return { ligada: false, incompleta: false, linhas };

  // Uma de cada vez, e só quando o carro de destino já foi liberado.
  let pendentes = plano.filter((a) => a.vehicle);
  const presas: Alocacao[] = [];
  for (let a = proximaGravacao(pendentes, presas); a; a = proximaGravacao(pendentes, presas)) {
    const feita = a;
    pendentes = pendentes.filter((x) => x !== feita);
    const vehicleId = a.vehicle!.id;
    const r = await aplicarCarro(
      { reservationId: a.reservationId, vehicleId, carroEsperado: a.atual },
      db,
    ).catch((e: Error) => ({ ok: false, message: `Falha ao falar com o HQ: ${e.message}` }));
    if (!r.ok) presas.push(a);
    linhas.push(`${r.ok ? "OK" : "FALHOU"} ${texto(a)}. ${r.message}`);
    const { error } = await db.from("fleet_hq_log").insert({
      user_id: null,
      user_email: AUTOMATICO,
      reservation_id: a.reservationId,
      vehicle_id: vehicleId,
      ok: r.ok,
      message: a.atual != null ? `Remanejamento: ${r.message}` : r.message,
    });
    if (error) throw new Error(`Registro do HQ: ${error.message}`); // sem registro, não segue gravando
  }
  for (const a of pendentes) linhas.push(`NÃO GRAVADA (depende de outra troca) ${texto(a)}`);
  return { ligada: true, incompleta: presas.length + pendentes.length > 0, linhas };
}
