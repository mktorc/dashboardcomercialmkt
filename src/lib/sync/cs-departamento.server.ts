// Conversa de quem tem card aberto no funil Sucesso do Cliente (inclusive criado à mão) e está sem
// departamento vai para o Sucesso do Cliente (8). Sem isso o ClickMassa trata como Comercial e a
// IA atende como lead novo (pedido da gestora comercial, 21/12).
// Só escreve com cs_automacao_config.ativo e fora do modo teste. ÚNICA escrita: PUT /tickets/{id}.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";

const DEPTO_SUCESSO_CLIENTE = 8;
type Obj = Record<string, unknown>;

let tokenCache: { token: string; ate: number } | null = null;
async function token(): Promise<string> {
  if (tokenCache && tokenCache.ate > Date.now()) return tokenCache.token;
  const t = await getClickMassaToken();
  tokenCache = { token: t, ate: Date.now() + 4 * 3_600_000 };
  return t;
}

/**
 * Sem departamento, em qualquer situação: a encerrada também, porque quando o cliente responde ela
 * volta sem departamento e a IA do Comercial pega. Testado em 22/12 (ticket 459149): o PUT com
 * status "closed" grava o departamento sem reabrir.
 */
export function precisaDepartamentoCS(t: Obj | null | undefined): boolean {
  return !!t && t["id"] != null && t["queueId"] == null;
}

const db = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;

async function podeEscrever(contactId: number): Promise<boolean> {
  const { data: cfg } = await db
    .from("cs_automacao_config")
    .select("ativo, modo_teste")
    .eq("id", 1)
    .maybeSingle();
  if (!cfg?.ativo || cfg.modo_teste) return false;
  const { data: cs } = await db
    .from("crm_opportunities")
    .select("opportunity_id")
    .eq("lead_id", `cm-${contactId}`)
    .eq("pipeline_name", "Sucesso do Cliente")
    .eq("status", "open")
    .limit(1);
  return !!cs?.length;
}

/**
 * ticket: o atendimento do aviso NewTicket (evita um GET). Sem ele, lê o último do contato
 * (aviso de card criado ou movido).
 */
export async function garantirDepartamentoCS(contactId: number, ticket?: Obj): Promise<void> {
  if (!Number.isFinite(contactId)) return;
  if (ticket && !precisaDepartamentoCS(ticket)) return;
  if (!(await podeEscrever(contactId))) return;
  const base = clickMassaBase();
  const headers = { Authorization: `Bearer ${await token()}`, Accept: "application/json" };
  let t = ticket;
  if (!t) {
    const r = await fetch(`${base}/tickets/${contactId}/lastTicket`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (r.status === 404) return;
    if (!r.ok) throw new Error(`lastTicket ${contactId}: HTTP ${r.status}`);
    t = (await r.json()) as Obj;
    if (!precisaDepartamentoCS(t)) return;
  }
  // status e userId vão iguais: muda só o departamento.
  const put = await fetch(`${base}/tickets/${t["id"]}`, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      queueId: DEPTO_SUCESSO_CLIENTE,
      status: t["status"],
      userId: t["userId"] ?? null,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!put.ok)
    throw new Error(
      `departamento CS ticket ${t["id"]}: HTTP ${put.status} ${(await put.text()).slice(0, 200)}`,
    );
}
