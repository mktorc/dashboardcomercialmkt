// Fila de Leads: descobre o canal do lead (Instagram ou não) para usar o rodízio certo.
// Lead do Instagram tem rodízio próprio (vendedores.ultimo_lead_instagram_at); os demais usam o normal.
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";

export type Canal = "instagram" | null;

type TicketCanal = {
  createdAt?: string;
  channel?: string | null;
  whatsapp?: { type?: string | null } | null;
  contact?: { number?: string | null } | null;
};

/** Canal de um atendimento do ClickMassa: a conexão do Instagram tem type/channel "instagram". */
export function canalDoTicket(t: TicketCanal | null | undefined): Canal {
  if (!t) return null;
  return t.channel === "instagram" || t.whatsapp?.type === "instagram" ? "instagram" : null;
}

/**
 * Canal pelo "telefone" que a IA manda: procura no ClickMassa o atendimento aberto desse contato.
 * No Instagram o contato não tem telefone, e sim um id de 16 dígitos. Se a busca falhar ou passar
 * do tempo, usa isso como pista: telefone tem no máximo 15 dígitos (E.164).
 * Nunca lança erro: na dúvida, devolve null (rodízio normal).
 */
export async function canalPeloTelefone(telefone: string | null, limiteMs = 3_000): Promise<Canal> {
  const digitos = (telefone ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  const pista: Canal = digitos.length >= 16 ? "instagram" : null;
  const base = clickMassaBase();
  if (!base) return pista;
  const fim = Date.now() + limiteMs;
  try {
    const token = await getClickMassaToken();
    for (const status of ["pending", "open"]) {
      const resta = fim - Date.now();
      if (resta <= 200) break;
      const r = await fetch(
        `${base}/tickets/?searchParam=${digitos}&showAll=true&status=${status}`,
        {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          signal: AbortSignal.timeout(resta),
        },
      );
      if (!r.ok) continue;
      const d = (await r.json()) as { tickets?: TicketCanal[] };
      const doContato = (d.tickets ?? [])
        .filter((t) => (t.contact?.number ?? "").replace(/\D/g, "") === digitos)
        .sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""));
      if (doContato.length) return canalDoTicket(doContato[0]);
    }
  } catch (e) {
    console.error("[fila/canal] busca no ClickMassa falhou:", String(e));
  }
  return pista;
}
