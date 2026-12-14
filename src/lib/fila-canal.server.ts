// Fila de Leads: descobre o canal do lead (Instagram ou não) para usar o rodízio certo.
// Lead do Instagram tem rodízio próprio (vendedores.ultimo_lead_instagram_at); os demais usam o normal.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import { formasDoNumero } from "@/lib/fila-dois-canais";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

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
 * Cliente que volta no Instagram fica com o primeiro vendedor que o recebeu, mesmo de folga (decisão
 * do usuário em 14/12). Devolve null se é a primeira vez dele. Vendedor que saiu da fila não conta.
 * O "telefone" do Instagram é o id da conta: sempre o mesmo para a mesma pessoa.
 */
export async function primeiroVendedorInstagram(
  telefone: string | null | undefined,
  signal: AbortSignal = AbortSignal.timeout(8_000),
): Promise<{ cm_user_id: number; nome: string } | null> {
  const digitos = (telefone ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  const { data: vends, error } = await db
    .from("vendedores")
    .select("cm_user_id, nome")
    .abortSignal(signal);
  if (error) throw new Error(`vendedores: ${error.message}`);
  const vendedores = (vends ?? []) as { cm_user_id: number; nome: string }[];
  const { data, error: e2 } = await db
    .from("historico_leads")
    .select("vendedor_cm_user_id")
    .eq("canal", "instagram")
    .eq("telefone", digitos)
    .in(
      "vendedor_cm_user_id",
      vendedores.map((v) => v.cm_user_id),
    )
    .order("created_at", { ascending: true })
    .limit(1)
    .abortSignal(signal);
  if (e2) throw new Error(`historico_leads: ${e2.message}`);
  const id = data?.[0]?.vendedor_cm_user_id;
  return vendedores.find((v) => v.cm_user_id === id) ?? null;
}

/**
 * Lead novo do WhatsApp cujo número foi digitado numa conversa do Instagram nos últimos 30 dias: é o
 * mesmo cliente e fica com o vendedor de lá. Os números vêm de varrerDoisCanais.
 * Nunca lança erro: na dúvida, devolve null (rodízio normal).
 */
export async function vendedorPeloNumeroDigitado(
  telefone: string | null | undefined,
): Promise<{ cm_user_id: number; nome: string } | null> {
  const formas = formasDoNumero(telefone);
  if (!formas.length) return null;
  try {
    const signal = AbortSignal.timeout(3_000);
    const { data, error } = await db
      .from("fila_simulacao")
      .select("telefone, sinais")
      .not("sinais->telefones", "is", null)
      .gte("criado_em", new Date(Date.now() - 30 * 86_400_000).toISOString())
      .order("criado_em", { ascending: true })
      .abortSignal(signal);
    if (error) throw new Error(error.message);
    const linha = (
      (data ?? []) as { telefone: string | null; sinais: { telefones: string[] } }[]
    ).find((l) => l.sinais.telefones.some((n) => formas.includes(n)));
    return linha ? await primeiroVendedorInstagram(linha.telefone, signal) : null;
  } catch (e) {
    console.error("[fila/canal] busca pelo número digitado falhou:", String(e));
    return null;
  }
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
