/**
 * Resultado das sugestões de preço: o que aconteceu com a ocupação depois que a Fila de decisões sugeriu Baixar, Subir ou
 * Revisar canais, separando as sugestões seguidas (o preço mudou na direção sugerida, ou o clique disse) das não seguidas.
 *
 * Não afirma causa: fechar o gap pode vir da demanda, não do preço. A comparação útil é seguidas × não seguidas.
 * Tudo é calculado no navegador a partir do relatório de ocupação (a mesma reconstrução da "data-base" da Gestão).
 */
import { grupoDe, type Acao } from "./decisao";

/** Dias depois da sugestão para avaliar (antes disso, "aguardando"); data de retirada já passada avalia na hora. */
export const AVALIAR_APOS_DIAS = 7;
/** Mudança mínima de preço (fração) para contar como "mexeu na direção sugerida". */
export const MOV_MIN = 0.02;
/** Baixar / Revisar canais: o gap melhorou pelo menos isto (p.p.) = "fechou o gap". */
export const FECHOU_PP = 3;
/** Subir: o gap caiu no máximo isto (p.p.) = "manteve o ritmo". */
export const PERDEU_PP = 3;
/** Leitura de tarifa do "antes" com mais dias que isto antes da sugestão não vale como ponto de partida. */
export const LEITURA_ANTES_MAX_DIAS = 2;

export type GrupoSugestao = "baixar" | "subir" | "acao-comercial";
export type Clique = "aceitou" | "ajustou" | "ignorou";

export type Sugestao = {
  /** Data-base em que a fila sugeriu (AAAA-MM-DD). */
  snapshotDate: string;
  pickupDate: string;
  category: string;
  grupo: GrupoSugestao;
  /** Nossa tarifa no dia da sugestão e a fonte dela (para comparar com leitura da mesma fonte). */
  tarifa: number | null;
  fonteTarifa: string | null;
  /** Quando a tarifa do dia da sugestão foi lida (null = desconhecido, ex.: sugestão vinda de clique). */
  tarifaEm: string | null;
  /** O que foi clicado na fila para esta data (null = nenhum clique). */
  clique: Clique | null;
  /** Do registro diário (para o padrão de aceite aprender sem clique): ação, janela, gap, mercado e sugestão. */
  acao?: string | null;
  janela?: string | null;
  gapPp?: number | null;
  mercadoPct?: number | null;
  sugMin?: number | null;
  sugMax?: number | null;
};

/** Linha do registro diário (pricing_suggestion_log). */
export type LinhaRegistro = {
  snapshot_date: string;
  pickup_date: string;
  category: string;
  action_group: GrupoSugestao;
  current_rate: number | null;
  rate_source: string | null;
  rate_collected_at: string | null;
  action?: string | null;
  capture_window?: string | null;
  gap_pp?: number | null;
  market_pct?: number | null;
  suggested_min?: number | null;
  suggested_max?: number | null;
};

/** Linha de decisão clicada (pricing_decisions): um bloco de datas. */
export type LinhaClique = {
  decided_at: string;
  pickup_date_start: string;
  pickup_date_end: string;
  category: string;
  recommended_action: string;
  decision: Clique;
  current_rate: number | null;
};

export type LeituraTarifa = {
  pickupDate: string;
  category: string;
  rate: number;
  source: string;
  collectedAt: string;
};

const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const entre = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

const GRUPOS_OK = new Set<string>(["baixar", "subir", "acao-comercial"]);

/**
 * Junta registro diário e cliques numa lista de sugestões. A mesma data × categoria aparece na fila vários dias seguidos: vale a
 * PRIMEIRA vez que a fila sugeriu aquela ação (contar todos os dias multiplicaria a mesma sugestão). Clique sem registro do dia
 * (registro ainda desligado) vira sugestão própria; com registro, é anexado à primeira sugestão da mesma ação.
 */
export function montarSugestoes(registro: LinhaRegistro[], cliques: LinhaClique[]): Sugestao[] {
  const porChave = new Map<string, Sugestao>();
  const chave = (d: string, c: string, g: string) => `${d}|${c}|${g}`;
  for (const r of [...registro].sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date))) {
    const k = chave(r.pickup_date, r.category, r.action_group);
    if (porChave.has(k)) continue;
    porChave.set(k, {
      snapshotDate: r.snapshot_date,
      pickupDate: r.pickup_date,
      category: r.category,
      grupo: r.action_group,
      tarifa: r.current_rate == null ? null : Number(r.current_rate),
      fonteTarifa: r.rate_source,
      tarifaEm: r.rate_collected_at,
      clique: null,
      acao: r.action ?? null,
      janela: r.capture_window ?? null,
      gapPp: r.gap_pp == null ? null : Number(r.gap_pp),
      mercadoPct: r.market_pct == null ? null : Number(r.market_pct),
      sugMin: r.suggested_min == null ? null : Number(r.suggested_min),
      sugMax: r.suggested_max == null ? null : Number(r.suggested_max),
    });
  }
  for (const c of [...cliques].sort((a, b) => a.decided_at.localeCompare(b.decided_at))) {
    const g = grupoDe(c.recommended_action as Acao);
    if (!GRUPOS_OK.has(g)) continue;
    const dia = c.decided_at.slice(0, 10);
    for (let d = c.pickup_date_start; d <= c.pickup_date_end; d = somaDias(d, 1)) {
      const k = chave(d, c.category, g);
      const s = porChave.get(k);
      if (s) s.clique = c.decision;
      else
        porChave.set(k, {
          snapshotDate: dia,
          pickupDate: d,
          category: c.category,
          grupo: g as GrupoSugestao,
          tarifa: c.current_rate == null ? null : Number(c.current_rate),
          fonteTarifa: null,
          tarifaEm: null,
          clique: c.decision,
        });
    }
  }
  return [...porChave.values()];
}

/** Desde este dia a tarifa do painel é a diária do dia no HQ (antes, a cotação de 7 diárias do site). */
const PAINEL_NO_HQ = "2026-12-31";

/**
 * Leitura de tarifa DEPOIS da sugestão: a mais recente da mesma fonte, coletada depois da data da sugestão e até a retirada.
 * O HQ só grava quando muda: vale a partir do próprio dia da sugestão, e sem linha nova a tarifa continua a mesma.
 * Sem fonte conhecida (sugestão vinda de clique antes de 31/12/2026), prefere a cotação do site, como a tela (useOurRates); sem ela, o calendário do
 * HQ. Sem leitura nova, null (não se adivinha).
 */
export function precoDepois(
  hist: LeituraTarifa[],
  s: Pick<Sugestao, "pickupDate" | "category" | "fonteTarifa" | "snapshotDate" | "tarifa">,
  hoje: string,
): number | null {
  const ate = s.pickupDate < hoje ? s.pickupDate : hoje;
  const pref = (src: string) => (src === "site_cotacao" ? 1 : 0);
  const doHq = s.fonteTarifa ? s.fonteTarifa.startsWith("hq_") : s.snapshotDate >= PAINEL_NO_HQ;
  let best: LeituraTarifa | null = null;
  for (const h of hist) {
    if (h.pickupDate !== s.pickupDate || h.category !== s.category) continue;
    if (doHq ? !h.source.startsWith("hq_") : s.fonteTarifa && h.source !== s.fonteTarifa) continue;
    const dia = h.collectedAt.slice(0, 10);
    if ((doHq ? dia < s.snapshotDate : dia <= s.snapshotDate) || dia > ate) continue;
    if (
      !best ||
      (!doHq && !s.fonteTarifa && pref(h.source) !== pref(best.source)
        ? pref(h.source) > pref(best.source)
        : h.collectedAt > best.collectedAt)
    )
      best = h;
  }
  if (best) return best.rate;
  return doHq && hoje > s.snapshotDate ? s.tarifa : null;
}

export type Seguida = "sim" | "nao" | "sem-leitura";
export type Resultado = "fechou" | "nao-fechou" | "manteve" | "perdeu-ritmo";

export type Avaliacao = {
  s: Sugestao;
  status: "aguardando" | "avaliada" | "sem-ocupacao" | "referencia-mudou";
  /** Quando a sugestão pode ser avaliada (status aguardando). */
  liberaEm: string | null;
  seguida: Seguida;
  /** De onde se sabe se foi seguida: leitura da nossa tarifa ou clique na fila. */
  comoSabe: "preco" | "clique" | null;
  precoDepois: number | null;
  movPct: number | null;
  gapAntes: number | null;
  gapDepois: number | null;
  /** gapDepois − gapAntes (p.p.): positivo = a ocupação se aproximou da esperada (ou passou dela). */
  variacao: number | null;
  resultado: Resultado | null;
};

export type ContextoAvaliacao = {
  hoje: string;
  /** Gap (p.p.) de uma data × categoria lido na data-base `base`; null sem ocupação ou sem esperada. */
  gapEm: (date: string, category: string, base: string) => number | null;
  /** Ano de referência escolhido para a esperada na data-base `base` (a variação só vale se for o mesmo nas duas pontas). */
  refEm: (date: string, category: string, base: string) => string | null;
  historico: LeituraTarifa[];
};

function seguidaDe(
  s: Sugestao,
  depois: number | null,
): Pick<Avaliacao, "seguida" | "comoSabe" | "movPct"> {
  // Leitura do "antes" velha demais: uma mudança feita antes da sugestão pareceria seguida. Vale só o clique.
  const antesVelho =
    s.tarifaEm != null && entre(s.tarifaEm.slice(0, 10), s.snapshotDate) > LEITURA_ANTES_MAX_DIAS;
  const mov = s.tarifa && depois != null && !antesVelho ? depois / s.tarifa - 1 : null;
  if (s.grupo !== "acao-comercial" && mov != null) {
    const sim = s.grupo === "baixar" ? mov <= -MOV_MIN : mov >= MOV_MIN;
    return { seguida: sim ? "sim" : "nao", comoSabe: "preco", movPct: mov * 100 };
  }
  if (s.clique)
    return {
      seguida: s.clique === "ignorou" ? "nao" : "sim",
      comoSabe: "clique",
      movPct: mov == null ? null : mov * 100,
    };
  return { seguida: "sem-leitura", comoSabe: null, movPct: null };
}

export function avaliar(s: Sugestao, ctx: ContextoAvaliacao): Avaliacao {
  const depois = precoDepois(ctx.historico, s, ctx.hoje);
  const seg = seguidaDe(s, depois);
  const vazio = {
    s,
    ...seg,
    precoDepois: depois,
    gapAntes: null,
    gapDepois: null,
    variacao: null,
    resultado: null,
  };
  const pronta = entre(s.snapshotDate, ctx.hoje) >= AVALIAR_APOS_DIAS || s.pickupDate <= ctx.hoje;
  if (!pronta) {
    const libera = somaDias(s.snapshotDate, AVALIAR_APOS_DIAS);
    return {
      ...vazio,
      status: "aguardando",
      liberaEm: s.pickupDate < libera ? s.pickupDate : libera,
    };
  }
  const gapAntes = ctx.gapEm(s.pickupDate, s.category, s.snapshotDate);
  const gapDepois = ctx.gapEm(s.pickupDate, s.category, ctx.hoje);
  if (gapAntes == null || gapDepois == null)
    return { ...vazio, status: "sem-ocupacao", liberaEm: null, gapAntes, gapDepois };
  const refA = ctx.refEm(s.pickupDate, s.category, s.snapshotDate);
  const refD = ctx.refEm(s.pickupDate, s.category, ctx.hoje);
  if (refA !== refD)
    return { ...vazio, status: "referencia-mudou", liberaEm: null, gapAntes, gapDepois };
  const variacao = gapDepois - gapAntes;
  const resultado: Resultado =
    s.grupo === "subir"
      ? variacao >= -PERDEU_PP
        ? "manteve"
        : "perdeu-ritmo"
      : variacao >= FECHOU_PP
        ? "fechou"
        : "nao-fechou";
  return { ...vazio, status: "avaliada", liberaEm: null, gapAntes, gapDepois, variacao, resultado };
}

/** Sucesso do grupo: Baixar/Revisar canais = fechou o gap; Subir = manteve o ritmo. */
export const deuCerto = (a: Avaliacao) => a.resultado === "fechou" || a.resultado === "manteve";

export type Placar = { n: number; ok: number; variacaoMedia: number | null };
export type ResumoGrupo = {
  grupo: GrupoSugestao;
  seguidas: Placar;
  naoSeguidas: Placar;
  semLeitura: number;
  aguardando: number;
};

function placar(xs: Avaliacao[]): Placar {
  const v = xs.map((x) => x.variacao!).filter((x) => x != null);
  return {
    n: xs.length,
    ok: xs.filter(deuCerto).length,
    variacaoMedia: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null,
  };
}

export function resumir(avs: Avaliacao[]): ResumoGrupo[] {
  return (["baixar", "subir", "acao-comercial"] as GrupoSugestao[]).map((grupo) => {
    const g = avs.filter((a) => a.s.grupo === grupo);
    const av = g.filter((a) => a.status === "avaliada");
    return {
      grupo,
      seguidas: placar(av.filter((a) => a.seguida === "sim")),
      naoSeguidas: placar(av.filter((a) => a.seguida === "nao")),
      semLeitura: av.filter((a) => a.seguida === "sem-leitura").length,
      aguardando: g.filter((a) => a.status === "aguardando").length,
    };
  });
}

/** Faixas do tamanho da mudança aplicada (|%|), para calibrar os degraus da aba Regras. */
export const FAIXAS_PASSO = [
  { de: 0, ate: 7, rotulo: "até 7%" },
  { de: 7, ate: 12, rotulo: "8% a 12%" },
  { de: 12, ate: Infinity, rotulo: "13% ou mais" },
] as const;

export type LinhaCalibracao = {
  grupo: "baixar" | "subir";
  faixa: string;
  n: number;
  ok: number;
  /** Variação média da ocupação contra a esperada (p.p.) depois da mudança. */
  variacaoMedia: number | null;
};

/** Sugestões seguidas e avaliadas, por tamanho da mudança aplicada: quanto cada passo trouxe. */
export function calibrar(avs: Avaliacao[]): LinhaCalibracao[] {
  const out: LinhaCalibracao[] = [];
  for (const grupo of ["baixar", "subir"] as const)
    for (const f of FAIXAS_PASSO) {
      const xs = avs.filter(
        (a) =>
          a.status === "avaliada" &&
          a.seguida === "sim" &&
          a.s.grupo === grupo &&
          a.movPct != null &&
          Math.abs(a.movPct) > f.de &&
          Math.abs(a.movPct) <= f.ate,
      );
      const p = placar(xs);
      out.push({ grupo, faixa: f.rotulo, n: p.n, ok: p.ok, variacaoMedia: p.variacaoMedia });
    }
  return out;
}
