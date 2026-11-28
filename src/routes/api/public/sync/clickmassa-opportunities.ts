import { createFileRoute } from "@tanstack/react-router";
import { isSyncAuthorized } from "@/lib/sync-auth";

// Oportunidades do ClickMassa -> crm_opportunities. A lógica fica em
// src/lib/sync/clickmassa-opportunities.server.ts; o agendamento roda no GitHub Actions
// (scripts/sync/clickmassa.ts). Esta rota fica para disparo manual. Query opcional: ?from=<id>&to=<id>.
export const Route = createFileRoute("/api/public/sync/clickmassa-opportunities")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isSyncAuthorized(request))
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        const url = new URL(request.url);
        const { syncClickMassaOpportunities } = await import(
          "@/lib/sync/clickmassa-opportunities.server"
        );
        const r = await syncClickMassaOpportunities({
          from: Number(url.searchParams.get("from")) || 0,
          to: Number(url.searchParams.get("to")) || 0,
        });
        return Response.json(r.body, { status: r.status });
      },
    },
  },
});
