// Automação do funil Sucesso do Cliente (ClickMassa, pipeline 3): regras puras, sem rede nem banco.
// O executor (src/lib/sync/sucesso-cliente.server.ts) lê os cards, chama decidir() e move no ClickMassa.

/** Etapas do pipeline 3 (GET /pipeline-step?pipelineId=3). */
export const ETAPAS = {
  novas: 7,
  boasVindas: 8,
  previa: 9,
  chegada: 10,
  andamento: 11,
  saida: 12,
  concluida: 13,
  cancelada: 14,
} as const;

export const NOME_ETAPA: Record<number, string> = {
  7: "Novas reservas",
  8: "Boas-vindas",
  9: "Prévia da viagem",
  10: "Chegada (D, D+1)",
  11: "Reserva em andamento",
  12: "Saída (D, D+1)",
  13: "Reserva concluída",
  14: "Reserva cancelada",
};

/** Cards nestas etapas podem ser movidos pela automação (Novas reservas e Cancelada, nunca). */
export const ETAPAS_MOVIVEIS = [8, 9, 10, 11, 12, 13];

const MESES: Record<string, number> = {
  jan: 1,
  fev: 2,
  mar: 3,
  abr: 4,
  mai: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  set: 9,
  out: 10,
  nov: 11,
  dez: 12,
};

const sem = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Dia (AAAA-MM-DD) → número de dias desde 1970, para comparar e somar sem fuso. */
export const diaNum = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
export const numDia = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

const valido = (a: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const iso = `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return numDia(diaNum(iso)) === iso ? iso : null; // descarta 31/02 etc.
};

/** Hoje em Orlando (as datas do campo são hora local de Orlando, como no HQ). */
export function hojeOrlando(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(agora);
}

/** Momento como relógio de parede (minutos desde 1970, sem fuso): para comparar datas e horas. */
export const momento = (dia: string, minutos: number) => diaNum(dia) * 1440 + minutos;

/** Agora em Orlando, como relógio de parede (mesma escala de momento()). */
export function agoraOrlando(agora = new Date()): number {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(agora);
  const h = Number(p.find((x) => x.type === "hour")?.value ?? 0);
  const m = Number(p.find((x) => x.type === "minute")?.value ?? 0);
  return momento(hojeOrlando(agora), h * 60 + m);
}

/** Valor de um campo customizado (pode vir texto, número ou lista). */
export function textoCampo(v: unknown): string | null {
  if (Array.isArray(v)) v = v[0];
  if (v == null) return null;
  const t = String(v).trim();
  return t === "" ? null : t;
}

/** Acha o campo pelo nome sem ligar para espaços, maiúsculas e acentos ("data e hora de entrega "). */
export function campo(cf: Record<string, unknown> | null | undefined, nome: string): string | null {
  if (!cf) return null;
  const alvo = sem(nome).replace(/\s+/g, " ").trim();
  for (const [k, v] of Object.entries(cf))
    if (sem(k).replace(/\s+/g, " ").trim() === alvo) return textoCampo(v);
  return null;
}

/**
 * Lê o dia de "data e hora de entrega/retorno".
 * - ISO ("2026-12-05T18:31:00.000Z"): UTC do que foi digitado em Brasília; vale o dia em Brasília.
 * - Texto ("21/12 MCO 09H", "27/10 12:00", "12 de dezembro às 20 hs"): sem ano, usa a primeira
 *   ocorrência a partir de `aPartirDe` (AAAA-MM-DD).
 * Devolve null quando não dá para ler.
 */
export function lerDia(raw: string | null, aPartirDe: string): string | null {
  if (!raw) return null;
  const t = sem(raw).trim();
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    // Com horário em UTC ("...T03:00:00.000Z"): o campo de data do ClickMassa converte o que a
    // equipe digitou no horário de Brasília (01/12 00:00 vira T03:00Z). Volta para Brasília
    // para ter o dia digitado (21h ou mais cairia no dia seguinte).
    if (/t\d{2}:\d{2}.*z$/.test(t) && !isNaN(Date.parse(raw)))
      return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
        new Date(raw),
      );
    return valido(+iso[1]!, +iso[2]!, +iso[3]!);
  }

  // Candidatos (dd/mm[/aa] e "dd de mês"); vale o primeiro no texto com dia e mês válidos.
  // O ano só conta se não for hora ("25/10 - 14h": 14 é a hora); "18.30" (hora) cai por mês inválido.
  type Cand = { pos: number; d: number; m: number; a: number | null };
  const cands: Cand[] = [];
  for (const x of t.matchAll(
    /(?<!\d)(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}|\d{2})(?!\d|\s*(?:h|:)))?(?!\d)/g,
  ))
    cands.push({
      pos: x.index ?? 0,
      d: +x[1]!,
      m: +x[2]!,
      a: x[3] ? (x[3].length === 2 ? 2000 + +x[3] : +x[3]) : null,
    });
  for (const x of t.matchAll(
    /(?<!\d)(\d{1,2})\s*(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*(?:\s+(?:de\s+)?(\d{4}))?/g,
  ))
    cands.push({ pos: x.index ?? 0, d: +x[1]!, m: MESES[x[2]!]!, a: x[3] ? +x[3] : null });
  const c = cands
    .filter((k) => valido(k.a ?? 2024, k.m, k.d)) // 2024: bissexto, aceita 29/02 sem ano
    .sort((p, q) => p.pos - q.pos)[0];
  if (!c) return null;
  const { d, m, a } = c;
  if (a != null) return valido(a, m, d);
  const base = +aPartirDe.slice(0, 4);
  const esteAno = valido(base, m, d);
  if (esteAno && diaNum(esteAno) >= diaNum(aPartirDe)) return esteAno;
  return valido(base + 1, m, d);
}

/** Sem horário no campo: meio-dia. */
export const HORA_PADRAO = 12 * 60;

/**
 * Horário (minutos do dia) de "data e hora de entrega/retorno"; null se não houver.
 * ISO: o horário digitado (em Brasília, ver lerDia). Texto: "09H", "12:00", "17h", "20 hs", "18.30".
 */
export function lerHora(raw: string | null): number | null {
  if (!raw) return null;
  const t = sem(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}/.test(t)) {
    if (!/z$/.test(t)) return +t.slice(11, 13) * 60 + +t.slice(14, 16);
    const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    }).formatToParts(new Date(raw));
    return (
      Number(p.find((x) => x.type === "hour")?.value ?? 0) * 60 +
      Number(p.find((x) => x.type === "minute")?.value ?? 0)
    );
  }
  // Tira as datas do texto antes de procurar a hora.
  const semData = t
    .replace(/(?<!\d)\d{1,2}\s*\/\s*\d{1,2}(?:\s*\/\s*\d{2,4})?(?!\d)/g, " ")
    .replace(
      /(?<!\d)\d{1,2}\s*(?:de\s+)?(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*(?:\s+(?:de\s+)?\d{4})?/g,
      " ",
    );
  const x =
    semData.match(/(?<!\d)(\d{1,2})\s*(?::|\.)\s*(\d{2})(?!\d)/) ??
    semData.match(/(?<!\d)(\d{1,2})\s*h(?:s|rs|oras)?\s*(\d{2})?(?!\d)/);
  if (!x) return null;
  const h = +x[1]!;
  const m = x[2] ? +x[2] : 0;
  return h < 24 && m < 60 ? h * 60 + m : null;
}

export type Config = {
  previaDiasAntes: number;
  /** Ganho: dias depois de entrar em Reserva concluída. */
  ganhoDiasAposConcluida: number;
};

/** Prazos fixos do fluxo do Sucesso do Cliente (desenho de 09/12/2026). */
export const PRAZOS = {
  chegadaDiasAntes: 2,
  andamentoDiasDepois: 1,
  saidaHorasAntes: 48,
  concluidaHorasDepois: 3,
  /** Pesquisa de satisfação (encerrar o atendimento): 1 dia depois de entrar em Concluída. */
  satisfacaoHorasDepoisConcluida: 24,
};

/**
 * Etapa em que o card deveria estar agora (momentos em relógio de parede de Orlando).
 *  Prévia: N dias antes da chegada · Chegada: 2 dias antes da chegada · Andamento: 1 dia depois
 *  da chegada · Saída: 48 h antes da devolução · Concluída: 3 h depois da devolução.
 * Locação curta: vale a etapa mais adiantada. Sem retorno, para em Andamento.
 */
export function etapaPelasDatas(
  agora: number,
  entrega: string,
  retorno: { dia: string; minutos: number } | null,
  cfg: Config,
): number {
  const hoje = Math.floor(agora / 1440);
  const e = diaNum(entrega);
  if (retorno) {
    const r = momento(retorno.dia, retorno.minutos);
    if (agora >= r + PRAZOS.concluidaHorasDepois * 60) return ETAPAS.concluida;
    if (agora >= r - PRAZOS.saidaHorasAntes * 60) return ETAPAS.saida;
  }
  if (hoje >= e + PRAZOS.andamentoDiasDepois) return ETAPAS.andamento;
  if (hoje >= e - PRAZOS.chegadaDiasAntes) return ETAPAS.chegada;
  if (hoje >= e - cfg.previaDiasAntes) return ETAPAS.previa;
  return ETAPAS.boasVindas;
}

export type Situacao =
  | "mover"
  | "em_dia"
  | "sem_data"
  | "ilegivel"
  | "suspeita"
  | "duplicado"
  | "antes_do_corte"
  | "fora";

export type Decisao = {
  situacao: Situacao;
  motivo: string | null;
  entrega: string | null;
  retorno: string | null;
  etapaAlvo: number | null;
  statusAlvo: "open" | "won" | null;
};

export type Card = {
  etapa: number;
  status: string;
  criadoEm: string; // ISO
  entregaRaw: string | null;
  retornoRaw: string | null;
  duplicado: boolean; // o contato tem outro card aberto no funil (as datas são do contato)
  teste: boolean; // card de teste: ignora o corte
  /** Quando entrou em Reserva concluída (momento, relógio de Orlando); null se não está lá. */
  entrouConcluidaEm: number | null;
};

/** O que fazer com um card agora. Só avança (nunca volta) e pula direto para a etapa certa. */
const DEVOLVIDOS_ATE = "2026-12-21";

export function decidir(card: Card, agora: number, corte: string, cfg: Config): Decisao {
  const base = { entrega: null, retorno: null, etapaAlvo: null, statusAlvo: null } as const;
  if (card.status !== "open") return { ...base, situacao: "fora", motivo: `status ${card.status}` };
  if (!ETAPAS_MOVIVEIS.includes(card.etapa))
    return { ...base, situacao: "fora", motivo: NOME_ETAPA[card.etapa] ?? `etapa ${card.etapa}` };
  if (card.duplicado)
    return {
      ...base,
      situacao: "duplicado",
      motivo: "o contato tem mais de um card aberto no funil; as datas são do contato",
    };
  if (!card.entregaRaw) return { ...base, situacao: "sem_data", motivo: "sem data de entrega" };

  // Sem ano no texto: a reserva é posterior à criação do card (folga de 7 dias).
  const criado = card.criadoEm.slice(0, 10);
  const entrega = lerDia(card.entregaRaw, numDia(diaNum(criado) - 7));
  if (!entrega)
    return { ...base, situacao: "ilegivel", motivo: `entrega ilegível: "${card.entregaRaw}"` };
  const retorno = card.retornoRaw ? lerDia(card.retornoRaw, entrega) : null;
  const comDatas = { ...base, entrega, retorno };
  if (card.retornoRaw && !retorno)
    return { ...comDatas, situacao: "ilegivel", motivo: `retorno ilegível: "${card.retornoRaw}"` };
  if (diaNum(entrega) < diaNum(criado) - 30)
    return {
      ...comDatas,
      situacao: "suspeita",
      motivo: "entrega mais de 30 dias antes da criação do card",
    };
  if (diaNum(entrega) > diaNum(criado) + 730)
    return {
      ...comDatas,
      situacao: "suspeita",
      motivo: "entrega mais de 2 anos depois da criação do card",
    };
  if (retorno && diaNum(retorno) < diaNum(entrega))
    return { ...comDatas, situacao: "suspeita", motivo: "retorno antes da entrega" };
  if (retorno && diaNum(retorno) - diaNum(entrega) > 120)
    return { ...comDatas, situacao: "suspeita", motivo: "locação de mais de 120 dias" };
  // Corte pela entrega retirado em 21/12: só fica de fora quem era do corte e já devolveu até 21/12
  // (o time mandou essas pesquisas à mão).
  if (
    !card.teste &&
    diaNum(entrega) < diaNum(corte) &&
    (!retorno || diaNum(retorno) <= diaNum(DEVOLVIDOS_ATE))
  )
    return {
      ...comDatas,
      situacao: "antes_do_corte",
      motivo: "entrega antes da automação e devolvido até 21/12 (pesquisa feita à mão)",
    };

  const ret = retorno ? { dia: retorno, minutos: lerHora(card.retornoRaw) ?? HORA_PADRAO } : null;
  const alvo = etapaPelasDatas(agora, entrega, ret, cfg);
  if (alvo > card.etapa)
    return {
      ...comDatas,
      situacao: "mover",
      motivo: retorno ? null : "sem retorno: vai até Andamento",
      etapaAlvo: alvo,
      statusAlvo: "open",
    };
  // Ganho: N dias depois de entrar em Concluída (a pesquisa de satisfação sai antes, com 1 dia).
  if (
    card.etapa === ETAPAS.concluida &&
    card.entrouConcluidaEm != null &&
    agora >= card.entrouConcluidaEm + cfg.ganhoDiasAposConcluida * 1440
  )
    return {
      ...comDatas,
      situacao: "mover",
      motivo: null,
      etapaAlvo: ETAPAS.concluida,
      statusAlvo: "won",
    };
  return {
    ...comDatas,
    situacao: "em_dia",
    motivo: retorno ? null : "sem data de retorno",
    etapaAlvo: null,
    statusAlvo: null,
  };
}

/** Mensagens da automação (pedido do CS em 22/12/2026). */
export const MSG_72H = "cs_72h_chegada"; // template: 72 h depois da entrega do carro
export const MSG_10D = "cs_10d_finalizar"; // template: 10 dias depois da devolução
export const MSG_NPS5 = "nps5"; // texto livre: 23 h depois de o cliente dar nota 5 (janela aberta)

export const TEXTO_NPS5 = (nome: string) =>
  `Oi, ${nome}! Aqui é o time de Customer Success da ORC. Esperamos que a sua viagem tenha sido incrível\n` +
  `Se você gostou da experiência, que tal indicar quem você gosta? No ORC Clube, cada amigo que fechar locação com a ORC rende prêmios para você usar nas próximas locações.\n` +
  `Veja como participar e se inscreva: https://orc-clube.pages.dev/\n\n` +
  `Obrigado por viajar com a ORC!`;

/** Primeiro nome do contato, para {{1}} e para o texto. */
export const primeiroNome = (nome: string | null | undefined) =>
  (nome ?? "").trim().split(/\s+/)[0] || "tudo bem";

/**
 * Templates que vencem agora para um card (momentos em relógio de Orlando). Cada um tem 24 h para
 * sair depois do prazo: passou disso, não manda atrasado.
 *  72h: entrega + 72 h, se o carro ainda não foi devolvido. 10D: devolução + 10 dias.
 */
export function templatesDevidos(agora: number, entrega: number, retorno: number | null): string[] {
  const devido = (t: number) => agora >= t && agora < t + 1440;
  const out: string[] = [];
  const t72 = entrega + 72 * 60;
  if (devido(t72) && (retorno == null || retorno > t72)) out.push(MSG_72H);
  if (retorno != null && devido(retorno + 10 * 1440)) out.push(MSG_10D);
  return out;
}

type Msg = { fromMe?: boolean; body?: string | null; createdAt?: string };

/**
 * Nota 5 na pesquisa de satisfação (fluxo 72, em português): só com 5 o fluxo responde "Ficamos muito
 * felizes…" pedindo a avaliação no Google (essa resposta é a decisão do fluxo; sai no mesmo segundo
 * da nota). Devolve quando saiu (ms) e a última mensagem do cliente (a janela de 24 h do WhatsApp
 * conta dela); null se não houver.
 */
export function notaCinco(msgs: Msg[]): { nota5Em: number; ultimaDoCliente: number } | null {
  const t = (m: Msg) => Date.parse(m.createdAt ?? "");
  const google = msgs
    .filter((m) => m.fromMe && /^ficamos muito felizes em saber/i.test((m.body ?? "").trim()))
    .map(t)
    .filter((x) => !isNaN(x));
  const cliente = msgs
    .filter((m) => !m.fromMe)
    .map(t)
    .filter((x) => !isNaN(x));
  if (!google.length || !cliente.length) return null;
  return { nota5Em: Math.max(...google), ultimaDoCliente: Math.max(...cliente) };
}

/** A mensagem da nota 5 sai 23 h depois da nota, só com a janela de 24 h ainda aberta (folga de 10 min). */
export const nps5Devida = (agoraMs: number, n: { nota5Em: number; ultimaDoCliente: number }) =>
  agoraMs >= n.nota5Em + 23 * 3_600_000 &&
  agoraMs < n.nota5Em + 24 * 3_600_000 && // nunca atrasada (nota antiga não dispara)
  agoraMs < n.ultimaDoCliente + 24 * 3_600_000 - 600_000;
