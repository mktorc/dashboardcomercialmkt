import { createFileRoute } from "@tanstack/react-router";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

export const Route = createFileRoute("/api/fila/plantoes/$id")({
  server: {
    handlers: {
      // Ajusta uma faixa já cadastrada (quem, horário e, na escala semanal, semana sim/semana não).
      PATCH: async ({ request, params }) => {
        const { requireUser, readJson, db, ok, fail, intId } = await import("@/lib/fila.server");
        const denied = await requireUser(request);
        if (denied) return denied;
        const id = intId(params.id);
        if (!id) return fail("ID inválido");
        const atual = await db.from("fila_plantoes").select("id, dia").eq("id", id).maybeSingle();
        if (atual.error) return fail("Falha ao consultar", 500);
        if (!atual.data) return fail("Sobreaviso não encontrado", 404);
        const b = await readJson(request);
        const vendedorId = intId(b?.["vendedor_id"]);
        const ini = String(b?.["ini"] ?? "");
        const fim = String(b?.["fim"] ?? "");
        const ref = b?.["alternar_ref"];
        const temRef = typeof ref === "string" && DATA.test(ref);
        if (!vendedorId) return fail("Escolha o vendedor");
        if (!HHMM.test(ini) || !HHMM.test(fim) || ini === fim)
          return fail("Horário inválido (use HH:MM, início diferente do fim)");
        const semanal = atual.data.dia != null;
        if (temRef && !semanal) return fail("Semana sim, semana não vale só para a escala semanal");
        const { error } = await db
          .from("fila_plantoes")
          .update({
            vendedor_id: vendedorId,
            ini,
            fim,
            ...(semanal ? { alternar_ref: temRef ? ref : null } : {}),
          })
          .eq("id", id);
        if (error) return fail("Falha ao salvar o plantão", 500);
        return ok();
      },
      DELETE: async ({ request, params }) => {
        const { requireUser, db, ok, fail, intId } = await import("@/lib/fila.server");
        const denied = await requireUser(request);
        if (denied) return denied;
        const id = intId(params.id);
        if (!id) return fail("ID inválido");
        const { error } = await db.from("fila_plantoes").delete().eq("id", id);
        if (error) return fail("Falha ao remover", 500);
        return ok();
      },
    },
  },
});
