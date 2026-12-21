// Dica para o vendedor na hora em que a Fila transfere o lead: grava uma NOTA INTERNA no atendimento do
// ClickMassa (só a equipe vê; o cliente não recebe nada) com a objeção que mais trava venda naquele canal.
// Mesma chamada do botão "nota" do ClickMassa: POST /messages/{ticket} com note: true.
// Desligada por padrão: fila_atribuicao_config.nota_dica. Nunca derruba a transferência.
import { randomUUID } from "node:crypto";
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { DICA_OBJECAO, NOME_CATEGORIA } from "@/lib/objecoes";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

/** Texto da nota: a objeção que mais ficou de pé no canal nos últimos 30 dias, com a dica do roteiro. */
export async function textoDica(canal: string | null): Promise<string | null> {
  if (!canal) return null;
  const { data } = await db
    .from("crm_objecoes")
    .select("categoria")
    .eq("canal", canal)
    .neq("contornou", "sim")
    .neq("categoria", "outro")
    .gte("finalizado_em", new Date(Date.now() - 30 * 864e5).toISOString())
    .limit(2000);
  const conta = new Map<string, number>();
  for (const r of (data ?? []) as { categoria: string }[])
    conta.set(r.categoria, (conta.get(r.categoria) ?? 0) + 1);
  const [cat, n] = [...conta.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!cat || (n ?? 0) < 3 || !DICA_OBJECAO[cat]) return null;
  return `💡 Dica do painel: clientes de ${canal} costumam travar em *${NOME_CATEGORIA[cat] ?? cat}*.\n${DICA_OBJECAO[cat]}`;
}

/** Grava a nota interna no atendimento. Devolve o erro em texto (ou null) em vez de lançar. */
export async function gravarNota(ticketId: number, body: string): Promise<string | null> {
  try {
    const r = await fetch(`${clickMassaBase()}/messages/${ticketId}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await getClickMassaToken()}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        read: 1,
        fromMe: true,
        mediaUrl: "",
        body,
        scheduleDate: null,
        quotedMsg: null,
        idFront: randomUUID(),
        note: true,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    return r.ok ? null : `nota HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Chamado logo após a transferência da Fila. Só age com a chave ligada e quando há dica para o canal. */
export async function notaDicaAposTransferir(ticketId: number, canal: string | null) {
  const { data: cfg } = await db
    .from("fila_atribuicao_config")
    .select("nota_dica")
    .eq("id", 1)
    .maybeSingle();
  if (!cfg?.nota_dica) return null;
  const texto = await textoDica(canal);
  return texto ? gravarNota(ticketId, texto) : null;
}
