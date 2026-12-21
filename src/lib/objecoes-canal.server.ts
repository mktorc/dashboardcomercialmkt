// Canal (número de WhatsApp) de um ticket do ClickMassa, para as conversas que chegaram sem ele
// (o backup importado em 19/12 só tem contato e mensagens). Só leitura: GET /tickets/{id}.
import {
  clickMassaBase,
  clickMassaConfigured,
  getClickMassaToken,
} from "@/lib/clickmassa-auth.server";

let token: Promise<string> | null = null;

/** Nome do canal do ticket, ou null (sem config, ticket sumido, falha de rede): nunca interrompe quem chama. */
export async function canalDoTicket(ticketId: string): Promise<string | null> {
  if (!clickMassaConfigured()) return null;
  try {
    token ??= getClickMassaToken();
    const r = await fetch(`${clickMassaBase()}/tickets/${encodeURIComponent(ticketId)}`, {
      headers: { Authorization: `Bearer ${await token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { whatsapp?: { name?: unknown } };
    return typeof j.whatsapp?.name === "string" ? j.whatsapp.name : null;
  } catch {
    token = null; // login falhou ou expirou: tenta de novo no próximo ticket
    return null;
  }
}
