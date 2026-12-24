import { createFileRoute } from "@tanstack/react-router";

// Escala de plantão fora do expediente (tabela fila_plantoes, sql-para-gravar/fila_plantoes.sql).
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

export const Route = createFileRoute("/api/fila/plantoes/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { requireUser, db, ok, fail } = await import("@/lib/fila.server");
        const denied = await requireUser(request);
        if (denied) return denied;
        const [lista, agora, receptores] = await Promise.all([
          db
            .from("fila_plantoes")
            .select("id, vendedor_id, dia, data, ini, fim, alternar_ref")
            .order("data", { ascending: true, nullsFirst: true })
            .order("dia", { ascending: true })
            .order("ini", { ascending: true }),
          db.rpc("fila_plantao_ids"),
          db.rpc("fila_receptores"),
        ]);
        if (lista.error || agora.error || receptores.error) return fail("Falha ao consultar", 500);
        const hm = (t: string) => String(t).slice(0, 5);
        return ok({
          plantoes: (lista.data ?? []).map((p: { ini: string; fim: string }) => ({
            ...p,
            ini: hm(p.ini),
            fim: hm(p.fim),
          })),
          // Vendedores (id) de plantão neste momento, pela mesma função que a fila usa.
          agora: (agora.data ?? []).map(Number),
          // Quem está na fila agora e por quê (data especial, expediente ou cobertura).
          receptores: receptores.data ?? [],
        });
      },
      POST: async ({ request }) => {
        const { requireUser, readJson, db, ok, fail, intId } = await import("@/lib/fila.server");
        const denied = await requireUser(request);
        if (denied) return denied;
        const b = await readJson(request);
        const vendedorId = intId(b?.["vendedor_id"]);
        const ini = String(b?.["ini"] ?? "");
        const fim = String(b?.["fim"] ?? "");
        const dia = b?.["dia"];
        const data = b?.["data"];
        // Semana sim, semana não: uma data da semana em que a faixa vale (só na escala semanal).
        const ref = b?.["alternar_ref"];
        const temRef = typeof ref === "string" && DATA.test(ref);
        if (!vendedorId) return fail("Escolha o vendedor");
        if (!HHMM.test(ini) || !HHMM.test(fim) || ini === fim)
          return fail("Horário inválido (use HH:MM, início diferente do fim)");
        const temDia = Number.isInteger(dia) && (dia as number) >= 0 && (dia as number) <= 6;
        const temData = typeof data === "string" && DATA.test(data);
        if (temDia === temData) return fail("Informe o dia da semana ou uma data");
        if (temRef && !temDia) return fail("Semana sim, semana não vale só para a escala semanal");
        const { data: row, error } = await db
          .from("fila_plantoes")
          .insert({
            vendedor_id: vendedorId,
            ini,
            fim,
            dia: temDia ? dia : null,
            data: temData ? data : null,
            alternar_ref: temRef ? ref : null,
          })
          .select("id")
          .single();
        if (error) return fail("Falha ao salvar o plantão", 500);
        return ok({ id: row.id }, 201);
      },
    },
  },
});
