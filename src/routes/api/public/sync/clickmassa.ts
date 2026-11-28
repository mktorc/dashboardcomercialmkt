import { createFileRoute } from "@tanstack/react-router";
import { isSyncAuthorized } from "@/lib/sync-auth";

// Sincronização ClickMassa (API) -> `crm_leads`. A lógica fica em src/lib/sync/clickmassa-contacts.server.ts;
// o agendamento roda no GitHub Actions (scripts/sync/clickmassa.ts). Esta rota fica para disparo manual.
// Query opcional: ?startPage=1&maxPages=400
export const Route = createFileRoute("/api/public/sync/clickmassa")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isSyncAuthorized(request)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        const url = new URL(request.url);
        const { syncClickMassaContacts } = await import("@/lib/sync/clickmassa-contacts.server");
        const r = await syncClickMassaContacts({
          startPage: Number(url.searchParams.get("startPage")) || 1,
          maxPages: Number(url.searchParams.get("maxPages")) || 1000,
        });
        return Response.json(r.body, { status: r.status });
      },
    },
  },
});
