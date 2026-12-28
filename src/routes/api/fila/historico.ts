import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/fila/historico")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { requireUser, db, ok, fail } = await import("@/lib/fila.server");
        const denied = await requireUser(request);
        if (denied) return denied;
        const { data, error } = await db
          .from("historico_leads")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50);
        if (error) return fail("Falha ao consultar", 500);
        // Mesmo cliente no Instagram e no WhatsApp com vendedores diferentes (varrerDoisCanais).
        const { data: linhas, error: e2 } = await db
          .from("fila_simulacao")
          .select("ticket_id, sinais->doisCanais")
          .not("sinais->doisCanais->>dono", "is", null)
          .gte("criado_em", new Date(Date.now() - 3 * 86_400_000).toISOString())
          .order("criado_em", { ascending: false });
        if (e2) return fail("Falha ao consultar", 500);
        // Quem ligou ou desligou a chave de cada vendedor, e quando.
        const { data: pausas, error: e3 } = await db
          .from("fila_pausas")
          .select("id, criado_em, vendedor_nome, acao, por_email, volta_em, recebendo_depois")
          .order("criado_em", { ascending: false })
          .limit(20);
        if (e3) console.error("[fila-pausas]", e3.message);
        return ok({ historico: data ?? [], avisos: linhas ?? [], pausas: pausas ?? [] });
      },
    },
  },
});
