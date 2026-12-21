import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// Resposta da pesquisa ao cliente, enviada pelo n8n -> `pesquisa_respostas`.
// Proteção: Authorization: Bearer <CLICKMASSA_WEBHOOK_SECRET> (o mesmo segredo dos webhooks do ClickMassa).
// Campos aceitos (nomes em português ou inglês): tipo, nota|rating|score, comentario|comment,
// telefone|phone, ticketId|ticket_id, opportunityId|opportunity_id, vendedor|seller. O JSON inteiro fica em payload.

type Obj = Record<string, unknown>;
const str = (v: unknown) => (v == null || String(v).trim() === "" ? null : String(v).trim());
const primeiro = (p: Obj, ...k: string[]) => k.map((x) => str(p[x])).find((v) => v != null) ?? null;

function autorizado(request: Request): boolean {
  const secret = process.env["CLICKMASSA_WEBHOOK_SECRET"];
  if (!secret) return false;
  const recebido = (request.headers.get("authorization") ?? "")
    .replace(/^(\s*bearer\s+)+/i, "")
    .trim();
  const a = Buffer.from(recebido);
  const b = Buffer.from(secret.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Separa os campos do JSON do n8n; exportado para o teste. */
export function lerResposta(p: Obj) {
  const notaTxt = primeiro(p, "nota", "rating", "score");
  const nota = notaTxt != null && /^\d{1,2}$/.test(notaTxt) ? Number(notaTxt) : null;
  const tel = (primeiro(p, "telefone", "phone", "number") ?? "").replace(/\D/g, "");
  return {
    tipo: primeiro(p, "tipo", "type"),
    nota: nota != null && nota <= 10 ? nota : null,
    comentario: primeiro(p, "comentario", "comment", "texto")?.slice(0, 4000) ?? null,
    phone8: tel.length >= 8 ? tel.slice(-8) : null,
    ticket_id: primeiro(p, "ticketId", "ticket_id"),
    opportunity_id: primeiro(p, "opportunityId", "opportunity_id"),
    vendedor: primeiro(p, "vendedor", "seller"),
  };
}

export const Route = createFileRoute("/api/public/webhooks/pesquisa-resposta")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!autorizado(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
        let payload: Obj;
        try {
          const v: unknown = JSON.parse(await request.text());
          payload = v && typeof v === "object" ? (v as Obj) : {};
        } catch {
          return Response.json({ error: "JSON inválido" }, { status: 400 });
        }
        const r = lerResposta(payload);
        if (r.nota == null && !r.comentario) return Response.json({ status: "ignored" });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await (supabaseAdmin as unknown as SupabaseClient)
          .from("pesquisa_respostas")
          .insert({ ...r, payload });
        if (error) return Response.json({ error: error.message }, { status: 500 });
        return Response.json({ status: "ok" });
      },
    },
  },
});
