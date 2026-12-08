// Fila de Leads: SIMULAÇÃO da atribuição dos atendimentos pendentes do ClickMassa.
// Só faz GET no ClickMassa (nunca transfere nem grava lá) e grava em fila_simulacao, no nosso banco.
// Objetivo: conferir por 1-2 dias quem a fila escolheria para cada atendimento que fica sem dono,
// e comparar com quem a autodistribuição do ClickMassa entregou, antes de desligá-la.
// Roda no GitHub Actions (scripts/sync/fila-atribuicao.ts), não na Vercel.
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

export type Ticket = {
  id: number;
  contactId: number;
  userId: number | null;
  status: string;
  origem?: string;
  createdAt: string;
  queueId?: number | null;
  chatFlowId?: number | null;
  fluxoId?: number | null;
  stepChatFlow?: unknown;
  botRetries?: number | null;
  lastInteractionBot?: unknown;
  lastMessageAgentAt?: string | null;
  contact?: { name?: string; number?: string };
  channel?: string | null;
  whatsappId?: number | null;
  whatsapp?: { type?: string | null } | null;
};
export type Contato = { id: number; name?: string; number?: string; wallets?: unknown[] };
export type Vendedor = {
  id: number;
  nome: string;
  cm_user_id: number;
  ativo: boolean;
  usar_horario: boolean;
  horarios: unknown;
  forcar_ativo: boolean;
  pausado_ate: string | null;
  ultimo_lead_at: string | null;
  cobre_fora_expediente: boolean;
};

export type ResultadoSimulacao = {
  janelaHoras: number;
  pendentesSemDono: number;
  elegiveis: number;
  novos: {
    ticket: number;
    nome: string | null;
    criado: string;
    sugerido: string | null;
    motivo: string;
  }[];
  comDonoAgora: number;
  erros: string[];
};

/**
 * Lead do Comercial: sem fila definida ou na fila 7 (Comercial). Atendimentos de "Sucesso Cliente" (8),
 * Logística (9) etc. são clientes de reserva da equipe, com nome no formato "#1234 Fulano 3/12".
 */
export function ehLead(
  nome: string | null | undefined,
  queueId: number | null | undefined,
): boolean {
  if (queueId != null && queueId !== 7) return false;
  return !/^\s*#\d+/.test(nome ?? "");
}

// Só leitura: não existe nenhum método além de GET neste módulo.
async function cm<T>(token: string, path: string): Promise<T> {
  const r = await fetch(`${clickMassaBase()}${path}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`ClickMassa ${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

/** Mesma regra de fila_proximo: quem recebe pela regra normal; se ninguém, quem cobre fora do expediente. */
async function candidatos(vs: Vendedor[]): Promise<{ lista: Vendedor[]; motivo: string }> {
  const normais: Vendedor[] = [];
  for (const v of vs) {
    const { data, error } = await db.rpc("fila_recebendo", {
      p_ativo: v.ativo,
      p_usar: v.usar_horario,
      p_horarios: v.horarios,
      p_forcar: v.forcar_ativo,
      p_pausado_ate: v.pausado_ate,
    });
    if (error) throw new Error(`fila_recebendo: ${error.message}`);
    if (data === true) normais.push(v);
  }
  if (normais.length) return { lista: normais, motivo: "normal" };
  // Plantão do momento; sem plantão, "Recebe fora do expediente" (mesma função da fila real).
  const { data: ids, error: e2 } = await db.rpc("fila_cobertura_ids");
  if (e2) throw new Error(`fila_cobertura_ids: ${e2.message}`);
  const cobertura = new Set(((ids ?? []) as number[]).map(Number));
  const cobre = vs.filter((v) => cobertura.has(v.id));
  return { lista: cobre, motivo: cobre.length ? "fora_expediente" : "sem_vendedor" };
}

export async function simularAtribuicao(opts: {
  janelaHoras: number;
}): Promise<ResultadoSimulacao> {
  const corte = Date.now() - opts.janelaHoras * 3_600_000;
  const out: ResultadoSimulacao = {
    janelaHoras: opts.janelaHoras,
    pendentesSemDono: 0,
    elegiveis: 0,
    novos: [],
    comDonoAgora: 0,
    erros: [],
  };

  const vendedores = await lerVendedores();
  const nomePorUser = new Map(vendedores.map((v) => [v.cm_user_id, v.nome]));

  const token = await getClickMassaToken();

  // 1) Faixa de IDs da janela: a listagem mostra os atendimentos recentes (menos os de departamento).
  const vistos = new Map<number, Ticket>();
  for (const status of ["open", "pending", "closed"]) {
    for (let page = 1; page <= 10; page++) {
      const r = await cm<{ tickets?: Ticket[]; hasMore?: boolean }>(
        token,
        `/tickets/?pageNumber=${page}&showAll=true&status=${status}`,
      );
      const lista = r.tickets ?? [];
      for (const t of lista) if (Date.parse(t.createdAt) >= corte) vistos.set(t.id, t);
      const maisAntigo = Math.min(...lista.map((t) => Date.parse(t.createdAt)));
      if (!r.hasMore || !lista.length || maisAntigo < corte) break;
    }
  }
  if (!vistos.size) return out;

  // 2) Os IDs são sequenciais: lê um a um os que faltam (inclui os do departamento Comercial).
  const ini = Math.min(...vistos.keys());
  let falhasSeguidas = 0;
  for (let id = ini; id < ini + 3000; id++) {
    if (id > Math.max(...vistos.keys()) && falhasSeguidas >= 10) break;
    if (vistos.has(id)) continue;
    try {
      const t = await cm<Ticket>(token, `/tickets/${id}`);
      falhasSeguidas = 0;
      if (t?.id && Date.parse(t.createdAt) >= corte) vistos.set(t.id, t);
    } catch {
      falhasSeguidas++;
    }
  }

  // 3) Atendimentos que já estavam na simulação e agora têm dono: registra quem e quando.
  const { data: abertos } = await db
    .from("fila_simulacao")
    .select("ticket_id, criado_em, nome, sinais")
    .is("dono_cm_user_id", null)
    .gte("criado_em", new Date(corte - 24 * 3_600_000).toISOString());
  for (const a of (abertos ?? []) as {
    ticket_id: number;
    criado_em: string;
    nome: string | null;
    sinais: { queueId?: number | null } | null;
  }[]) {
    if (!ehLead(a.nome, a.sinais?.queueId)) continue;
    let t = vistos.get(a.ticket_id);
    if (!t) {
      try {
        t = await cm<Ticket>(token, `/tickets/${a.ticket_id}`);
      } catch {
        continue;
      }
    }
    if (t.userId) {
      const agora = new Date();
      await db
        .from("fila_simulacao")
        .update({
          dono_cm_user_id: t.userId,
          dono_nome: nomePorUser.get(t.userId) ?? String(t.userId),
          dono_em: agora.toISOString(),
          espera_min: Math.max(0, Math.round((agora.getTime() - Date.parse(a.criado_em)) / 60_000)),
        })
        .eq("ticket_id", a.ticket_id);
      out.comDonoAgora++;
    }
  }

  // 4) Pendentes sem dono, iniciados pelo cliente, sem vendedor tendo falado, ainda não simulados.
  // Só lead do Comercial: sem fila definida ou na fila 7 (Comercial). Atendimentos de "Sucesso
  // Cliente" (8), Logística (9) etc. são clientes de reserva da equipe, com nome "#1234 Fulano 3/12".
  const pendentes = [...vistos.values()].filter(
    (t) =>
      t.status === "pending" && !t.userId && t.origem === "C" && ehLead(t.contact?.name, t.queueId),
  );
  out.pendentesSemDono = pendentes.length;
  const { data: jaSim } = await db
    .from("fila_simulacao")
    .select("ticket_id")
    .in(
      "ticket_id",
      pendentes.map((t) => t.id),
    );
  const jaVistos = new Set((jaSim ?? []).map((r: { ticket_id: number }) => r.ticket_id));

  const novos: { t: Ticket; c: Contato }[] = [];
  for (const t of pendentes) {
    if (jaVistos.has(t.id) || t.lastMessageAgentAt) continue;
    try {
      const c = await cm<Contato>(token, `/contacts/${t.contactId}`);
      // Cliente com carteira volta direto ao dono; não é lead novo.
      if ((c.wallets ?? []).length) continue;
      novos.push({ t, c });
    } catch (e) {
      out.erros.push(`contato ${t.contactId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  out.elegiveis = novos.length;
  if (!novos.length) return out;

  await sugerir(novos, vendedores, out);
  return out;
}

export async function lerVendedores(): Promise<Vendedor[]> {
  const { data, error } = await db
    .from("vendedores")
    .select(
      "id, nome, cm_user_id, ativo, usar_horario, horarios, forcar_ativo, pausado_ate, ultimo_lead_at, cobre_fora_expediente",
    );
  if (error) throw new Error(`vendedores: ${error.message}`);
  return data as Vendedor[];
}

/**
 * Rodízio simulado: parte do último lead real (ou da última sugestão já gravada, o que for mais
 * recente) e avança a cada atendimento, na ordem em que eles abriram. Grava em fila_simulacao.
 * Usado pela rotina (varredura) e pelo webhook do ClickMassa (Novo atendimento, em tempo real).
 */
export async function sugerir(
  novos: { t: Ticket; c: Contato }[],
  vendedores: Vendedor[],
  out: ResultadoSimulacao,
): Promise<void> {
  const { lista, motivo } = await candidatos(vendedores);
  const ultimo = new Map<number, number>();
  for (const v of vendedores)
    ultimo.set(v.cm_user_id, v.ultimo_lead_at ? Date.parse(v.ultimo_lead_at) : 0);
  const { data: sims } = await db
    .from("fila_simulacao")
    .select("sugerido_cm_user_id, visto_em, nome, sinais")
    .not("sugerido_cm_user_id", "is", null)
    .order("visto_em", { ascending: false })
    .limit(200);
  for (const s of (sims ?? []) as {
    sugerido_cm_user_id: number;
    visto_em: string;
    nome: string | null;
    sinais: { queueId?: number | null } | null;
  }[]) {
    if (!ehLead(s.nome, s.sinais?.queueId)) continue;
    const ms = Date.parse(s.visto_em);
    if (ms > (ultimo.get(s.sugerido_cm_user_id) ?? 0)) ultimo.set(s.sugerido_cm_user_id, ms);
  }

  novos.sort((a, b) => Date.parse(a.t.createdAt) - Date.parse(b.t.createdAt));
  let relogio = Date.now();
  for (const { t, c } of novos) {
    const escolhido = [...lista].sort(
      (a, b) =>
        (ultimo.get(a.cm_user_id) ?? 0) - (ultimo.get(b.cm_user_id) ?? 0) ||
        a.cm_user_id - b.cm_user_id,
    )[0];
    if (escolhido) ultimo.set(escolhido.cm_user_id, ++relogio);
    const nome = c.name ?? t.contact?.name ?? null;
    const { error: e } = await db.from("fila_simulacao").insert({
      ticket_id: t.id,
      contact_id: t.contactId,
      nome,
      telefone: c.number ?? t.contact?.number ?? null,
      criado_em: t.createdAt,
      sugerido_cm_user_id: escolhido?.cm_user_id ?? null,
      sugerido_nome: escolhido?.nome ?? null,
      sugerido_motivo: motivo,
      sinais: {
        queueId: t.queueId ?? null,
        chatFlowId: t.chatFlowId ?? null,
        fluxoId: t.fluxoId ?? null,
        stepChatFlow: t.stepChatFlow ?? null,
        botRetries: t.botRetries ?? null,
        lastInteractionBot: t.lastInteractionBot ?? null,
      },
    });
    if (e) out.erros.push(`ticket ${t.id}: ${e.message}`);
    else
      out.novos.push({
        ticket: t.id,
        nome,
        criado: t.createdAt,
        sugerido: escolhido?.nome ?? null,
        motivo,
      });
  }
}
