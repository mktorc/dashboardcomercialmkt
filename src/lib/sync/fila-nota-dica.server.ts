// Dica para o vendedor na hora em que a Fila transfere o lead: grava uma NOTA INTERNA no atendimento do
// ClickMassa (só a equipe vê; o cliente não recebe nada) com a objeção que mais trava venda naquele canal
// e, se o cliente já escreveu as datas, os carros livres no período.
// Mesma chamada do botão "nota" do ClickMassa: POST /messages/{ticket} com note: true.
// Desligada por padrão: fila_atribuicao_config.nota_dica. Nunca derruba a transferência.
import { randomUUID } from "node:crypto";
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { DICA_OBJECAO, NOME_CATEGORIA } from "@/lib/objecoes";
import { periodoNoTexto } from "@/lib/datas-conversa";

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

const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Carros livres por categoria no período (frota menos o pico de reservas: disponibilidade_frota). */
export async function textoDisponibilidade(de: string, ate: string): Promise<string | null> {
  const { data, error } = await db.rpc("disponibilidade_frota", { de, ate });
  if (error || !data?.length) return null;
  const linhas = data as { categoria: string; livres: number }[];
  const livres = linhas.filter((l) => l.livres > 0).map((l) => `${l.categoria} (${l.livres})`);
  const esgotadas = linhas.filter((l) => l.livres === 0).map((l) => l.categoria);
  return [
    `🚗 De ${br(de)} a ${br(ate)}: ${livres.length ? `livres ${livres.join(", ")}` : "frota toda reservada"}.`,
    esgotadas.length && livres.length ? `Esgotado: ${esgotadas.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Datas que o cliente escreveu nas mensagens do atendimento (só as dele, não as do robô ou do vendedor). */
export async function periodoDoAtendimento(ticketId: number, contactId: number) {
  try {
    const r = await fetch(
      `${clickMassaBase()}/messages/${ticketId}?pageNumber=1&contactId=${contactId}`,
      {
        headers: { Authorization: `Bearer ${await getClickMassaToken()}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!r.ok) return null;
    const j = (await r.json()) as { messages?: { fromMe?: boolean; body?: string | null }[] };
    const texto = (j.messages ?? [])
      .filter((m) => !m.fromMe)
      .map((m) => m.body ?? "")
      .join("\n");
    return periodoNoTexto(texto);
  } catch {
    return null;
  }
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
export async function notaDicaAposTransferir(
  ticketId: number,
  canal: string | null,
  contactId?: number | null,
) {
  const { data: cfg } = await db
    .from("fila_atribuicao_config")
    .select("nota_dica")
    .eq("id", 1)
    .maybeSingle();
  if (!cfg?.nota_dica) return null;
  const periodo = contactId ? await periodoDoAtendimento(ticketId, contactId) : null;
  const partes = await Promise.all([
    textoDica(canal),
    periodo ? textoDisponibilidade(periodo.de, periodo.ate) : null,
  ]);
  const texto = partes.filter(Boolean).join("\n\n");
  return texto ? gravarNota(ticketId, texto) : null;
}
