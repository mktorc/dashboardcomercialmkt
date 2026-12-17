import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// Webhook ClickMassa "atendimento finalizado" + histórico da conversa -> `crm_conversas`.
// Mesma proteção do webhook principal: Authorization: Bearer <CLICKMASSA_WEBHOOK_SECRET>.
// shortcut: guarda o JSON cru e só tira ticket/contato/vendedor; quebrar em mensagens
// quando virmos o formato real do primeiro evento.

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown) => (v == null || String(v).trim() === "" ? null : String(v).trim());

function autorizado(request: Request): boolean {
  const secret = process.env["CLICKMASSA_WEBHOOK_SECRET"];
  if (!secret) return false;
  // Aceita o segredo com ou sem "Bearer" (o campo do ClickMassa é digitado à mão em cada canal).
  const recebido = (request.headers.get("authorization") ?? "")
    .replace(/^(\s*bearer\s+)+/i, "")
    .trim();
  const a = Buffer.from(recebido);
  const b = Buffer.from(secret.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export const Route = createFileRoute("/api/public/webhooks/clickmassa-conversas")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ok = autorizado(request);
        console.log(
          "[webhook-conversas] chamada recebida, token ok:",
          ok,
          ok ? "" : `(tamanho ${(request.headers.get("authorization") ?? "").length})`,
        );
        if (!ok) return Response.json({ error: "Unauthorized" }, { status: 401 });
        let payload: Obj;
        try {
          payload = obj(JSON.parse(await request.text()));
        } catch {
          return Response.json({ error: "JSON inválido" }, { status: 400 });
        }
        const ticket = obj(payload["ticket"]);
        const ticketId = str(ticket["id"]) ?? str(payload["ticketId"]) ?? str(payload["id"]);
        if (!ticketId) {
          console.warn("[webhook-conversas] sem id de ticket; campos:", Object.keys(payload));
          return Response.json({ status: "ignored" }); // 4xx seguidos desativam o webhook no ClickMassa
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // Ticket reaberto e finalizado de novo: o histórico mais novo substitui o anterior.
        const { error } = await (supabaseAdmin as unknown as SupabaseClient)
          .from("crm_conversas")
          .upsert(
            {
              ticket_id: ticketId,
              contact_id: str(obj(ticket["contact"])["id"]) ?? str(payload["contactId"]),
              vendedor: str(obj(ticket["user"])["name"]),
              // "config" traz o nosso segredo e um token de API do ClickMassa: não guardar.
              payload: { ...payload, config: undefined },
              recebido_em: new Date().toISOString(),
            },
            { onConflict: "ticket_id" },
          );
        if (error) {
          console.error("[webhook-conversas] erro ao gravar:", error.message);
          return Response.json({ error: "falha ao gravar" }, { status: 500 });
        }
        return Response.json({ status: "received" });
      },
      GET: async ({ request }) =>
        autorizado(request)
          ? Response.json({ ok: true, status: "active" })
          : Response.json({ error: "Unauthorized" }, { status: 401 }),
    },
  },
});
