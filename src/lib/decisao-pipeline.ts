/**
 * Monta a decisão de cada data × categoria a partir dos dados das abas (ocupação, histórico de preço, mercado, lição da Dinheiro
 * na mesa e pickup da categoria). Função pura: a tela Prioridades e o registro diário das sugestões usam a MESMA conta.
 */
import { normCategoria, rateKey } from "./categoria";
import { capturaDecisao, curvaCategoria, type Curva } from "./captura-categoria";
import {
  diffPct,
  extrasCost,
  latestExtrasByCompetitor,
  latestOffers,
  marketOf,
  preferDirect,
  priceLevel,
  withKnownExtras,
  type OurRate,
} from "./competitiveness";
import type { SnapshotRow } from "./competitive-data";
import { ageDays } from "./competitiveness-view";
import {
  NA_JANELA,
  EPOCA_LOTA_MIN,
  RULE_VERSION,
  decidir,
  descontoDoGrupo,
  mesmoGrupo,
  type DecisaoEntrada,
  faixaOtima,
  regrasDe,
  type DecisaoConfig,
  grupoDe,
  sinalOcc,
  type Decisao,
  type EpocaLota,
  type HistEscolha,
  type PickupCategoria,
  type SinalOcc,
  type VizDecisao,
} from "./decisao";
import { ocupacaoQuinzenal } from "./demanda-preco";
import { faixaLeadDe, padraoParaData, type MinimoLinha, type Previsao } from "./dinheiro-mesa";
import { addDays, dayPace, windowAnalysis, type PaceModel } from "./occupancy-pace";
import { metaFaturamento, type PerfilPreco } from "./meta-faturamento";
import {
  TOL_PADRAO,
  pontosEpoca,
  quadranteDia,
  sinalOcupacao,
  type PontoEpoca,
} from "./preco-analise";
import {
  DEFAULT_CRIT,
  NO_PRICE,
  priorityRows,
  type PriceCtx,
  type PriorityRow,
} from "./prioridades";

export type PrecoDe = (date: string, category: string) => PriceCtx;

/** Nossa tarifa por data × categoria; com extras, soma 1 motorista adicional e 1 bebê conforto lidos no nosso site. */
export function mapaNossas(rates: OurRate[], comExtras: boolean): Map<string, number> {
  return new Map(
    rates.map((r) => {
      const dias = r.extras?.dias ?? 7;
      const extra = comExtras && r.extras ? extrasCost(r.extras, dias) / dias : 0;
      return [rateKey(r.pickupDate, r.category), r.dailyRate + extra] as [string, number];
    }),
  );
}

/**
 * Coletas de concorrência por data de retirada × categoria (com extras, coleta sem leitura usa o último valor do mesmo concorrente).
 * Mesma limpeza da Competitividade: só a coleta mais recente de cada oferta e o site direto antes do comparador (preferDirect).
 */
export function agruparColetas(
  snaps: SnapshotRow[],
  comExtras: boolean,
): Map<string, SnapshotRow[]> {
  const limpas = preferDirect(latestOffers(snaps));
  const efetivas = comExtras ? withKnownExtras(limpas, latestExtrasByCompetitor(limpas)) : limpas;
  const g = new Map<string, SnapshotRow[]>();
  for (const r of efetivas) {
    if (!r.category) continue;
    const k = rateKey(r.pickupAt.slice(0, 10), r.category);
    const l = g.get(k);
    if (l) l.push(r);
    else g.set(k, [r]);
  }
  return g;
}

/** Posição de preço (nossa tarifa × mediana dos concorrentes) de cada data × categoria, com cache. */
/** Piso da data: o maior entre o piso da categoria (aba Regras) e o mínimo histórico da época (Dinheiro na mesa). */
export function pisoDe(
  cfg: DecisaoConfig,
  minimos: MinimoLinha[] | undefined,
  category: string,
  date: string,
  lead: number,
): { valor: number; fonte: string } | null {
  const doCat = cfg.pisos?.[category] ?? null;
  const linha = minimos?.find((t) => t.category === category && t.mes === Number(date.slice(5, 7)));
  const hist = linha ? (linha.minimo[faixaLeadDe(lead).key] ?? null) : null;
  if (doCat == null && hist == null) return null;
  return (hist ?? -1) > (doCat ?? -1)
    ? { valor: hist!, fonte: "mínimo histórico da época" }
    : { valor: doCat!, fonte: "piso da categoria" };
}

/** Leitura da nossa tarifa por data × categoria (quando foi lida e mudança recente). */
export function mapaMetaNossas(rates: OurRate[]): Map<string, OurRate> {
  return new Map(rates.map((r) => [rateKey(r.pickupDate, r.category), r]));
}

export function criarPrecoDe(o: {
  ours: Map<string, number>;
  meta?: Map<string, OurRate>;
  groups: Map<string, SnapshotRow[]>;
  now: string;
  moeda: string;
  comExtras: boolean;
}): PrecoDe {
  const cache = new Map<string, PriceCtx>();
  return (date, category) => {
    const k = rateKey(date, category);
    const hit = cache.get(k);
    if (hit) return hit;
    const mine = o.ours.get(k) ?? null;
    const mt = o.meta?.get(k);
    const lido = {
      ourCollectedAt: mt?.collectedAt ?? null,
      mudancaPct: mt?.mudancaPct ?? null,
      mudancaEm: mt?.mudancaEm ?? null,
    };
    const m = marketOf(o.groups.get(k) ?? [], o.now, o.moeda, o.comExtras);
    const pct = mine != null ? diffPct(mine, m.median) : null;
    const ctx: PriceCtx =
      mine == null || m.median == null
        ? { ...NO_PRICE, ourRate: mine, currency: o.moeda, n: m.n, ...lido }
        : {
            level: priceLevel(pct, m.n),
            pct,
            n: m.n,
            median: m.median,
            min: m.min,
            max: m.max,
            reliable: m.reliable,
            partial: m.partial,
            ourRate: mine,
            currency: o.moeda,
            lastCollectedAt: m.lastCollectedAt,
            ...lido,
          };
    cache.set(k, ctx);
    return ctx;
  };
}

/** Mínimo de datas futuras já vendidas para medir o fator da categoria; abaixo disso vale o fator geral. */
const FATOR_MIN_DATAS = 15;
const FATOR_LIMITES = [0.6, 1.1] as const;

/**
 * Diária PAGA ÷ tarifa do site, por categoria: mediana nas datas futuras que já têm reserva com preço (mesma data, mesma
 * categoria). O histórico de preço (faixa que mais rendeu) é de diária paga, que fica abaixo da tarifa (descontos, canais); sem
 * esse fator, a tarifa de hoje sai "acima do histórico" em quase todas as datas. null sem amostra suficiente em lugar nenhum.
 */
export function fatoresPago(
  payload: PaceModel["payload"],
  base: string,
  tarifaDe: (date: string, category: string) => number | null,
): { porCat: Map<string, number>; geral: number | null } {
  const razoes = new Map<string, number[]>();
  const todas: number[] = [];
  for (const r of payload.linhas) {
    if (r.d < base || !r.m) continue;
    const ms = r.m.filter((x) => x > 0);
    const t = ms.length ? tarifaDe(r.d, r.c) : null;
    if (!t || t <= 0) continue;
    const x = ms.reduce((a, b) => a + b, 0) / ms.length / t;
    if (!Number.isFinite(x)) continue;
    const l = razoes.get(r.c) ?? [];
    l.push(x);
    razoes.set(r.c, l);
    todas.push(x);
  }
  const mediana = (xs: number[]) => {
    const o = [...xs].sort((a, b) => a - b);
    const m = Math.floor(o.length / 2);
    return o.length % 2 ? o[m]! : (o[m - 1]! + o[m]!) / 2;
  };
  const lim = (x: number) => Math.min(FATOR_LIMITES[1], Math.max(FATOR_LIMITES[0], x));
  const porCat = new Map<string, number>();
  for (const [c, xs] of razoes) if (xs.length >= FATOR_MIN_DATAS) porCat.set(c, lim(mediana(xs)));
  return { porCat, geral: todas.length >= FATOR_MIN_DATAS ? lim(mediana(todas)) : null };
}

/** Faixa histórica (diária paga) levada para a base da tarifa do site. */
export function histNaTarifa(h: HistEscolha, fator: number | null): HistEscolha {
  if (!h.faixa || fator == null || fator <= 0) return h;
  const f = h.faixa;
  return {
    ...h,
    fator,
    faixaPaga: f,
    faixa: { ...f, de: Math.round(f.de / fator), ate: Math.round(f.ate / fator) },
  };
}

/** Linha da Prioridades (data × categoria, ver priorityRows): é o que a decisão lê. */
export type LinhaDecisao = PriorityRow;

/** Decisor com cache: ocupação da Gestão, faixa ótima da Faixa de preço, mercado da Competitividade, lição da Dinheiro na mesa. */
/** Mínimo de dias da quinzena nos anos anteriores para a época contar (categoria com pouca história não trava). */
const EPOCA_MIN_DIAS = 10;

export function criarDecisor(ctx: {
  model: PaceModel;
  base: string;
  priceOf: PrecoDe;
  now: string;
  /** Lição da Dinheiro na mesa por `categoria|mês`. */
  prevPorMes: Map<string, Previsao>;
  /** Pickup da categoria no mês por `categoria normalizada|AAAA-MM`. */
  pickupPorCatMes: Map<string, PickupCategoria>;
  /** Vizinhança: dias para cada lado e fração das vizinhas abaixo que torna a janela ruim (padrão: DEFAULT_CRIT). */
  viz?: { raio: number; frac: number };
  /** Regras gravadas (aba Regras); sem elas, o padrão do código. */
  regras?: Partial<DecisaoConfig> | null | undefined;
  /** Mínimo histórico por categoria × mês × antecedência (Dinheiro na mesa): piso do Baixar. */
  minimos?: MinimoLinha[] | undefined;
  /** Sensibilidade a preço e teto de diária paga por categoria (perfisPreco das reservas); sem eles, o padrão. */
  perfis?: Map<string, PerfilPreco> | undefined;
}): (r: LinhaDecisao) => Decisao | null {
  const cfg = regrasDe(ctx.regras);
  const { model, base, priceOf, now, prevPorMes, pickupPorCatMes } = ctx;
  const vizCfg = ctx.viz ?? { raio: DEFAULT_CRIT.vizRaio, frac: DEFAULT_CRIT.vizFrac };
  const payload = model.payload;
  // Sinal de ocupação de qualquer data × categoria futura, com a mesma régua da ação (±5 p.p. ou ±1 carro), sem filtro de tela.
  const occCache = new Map<string, { occ: SinalOcc; gapPp: number } | null>();
  const occDe = (date: string, category: string) => {
    const k = `${date}|${category}`;
    if (occCache.has(k)) return occCache.get(k)!;
    let v: { occ: SinalOcc; gapPp: number } | null = null;
    const pr = date >= base ? model.byKey.get(k) : undefined;
    if (pr) {
      const d = dayPace(model, [pr], date, base);
      if (d.gap != null && d.esperada != null)
        v = {
          occ: sinalOcc(sinalOcupacao(d.gap, (d.cobertura ?? 0) * d.capacity, TOL_PADRAO)),
          gapPp: d.gap,
        };
    }
    occCache.set(k, v);
    return v;
  };
  const vizDe = (date: string, category: string): VizDecisao | null => {
    const datas: VizDecisao["datas"] = [];
    for (let i = -vizCfg.raio; i <= vizCfg.raio; i++) {
      if (i === 0) continue;
      const dt = addDays(date, i);
      const o = occDe(dt, category);
      datas.push({ date: dt, occ: o?.occ ?? null, gapPp: o?.gapPp ?? null });
    }
    const com = datas.filter((x) => x.occ != null);
    if (com.length < 2) return null;
    const abaixo = com.filter((x) => x.occ === "abaixo").length;
    return {
      raio: vizCfg.raio,
      n: com.length,
      abaixo,
      ruim: abaixo / com.length >= vizCfg.frac,
      datas,
    };
  };
  // Quinzenas em que a CATEGORIA costuma lotar (anos anteriores, até hoje): a frota inteira lotar não trava uma categoria que sobra.
  const quinzenasCat = new Map<string, ReturnType<typeof ocupacaoQuinzenal>>();
  const epocaDe = (date: string, category: string): EpocaLota | null => {
    let qs = quinzenasCat.get(category);
    if (!qs) {
      qs = ocupacaoQuinzenal(
        payload.linhas.filter((l) => l.c === category),
        now.slice(0, 10),
      );
      quinzenasCat.set(category, qs);
    }
    const x = qs[(Number(date.slice(5, 7)) - 1) * 2 + (Number(date.slice(8, 10)) > 15 ? 1 : 0)];
    return x && x.ocupacao != null && x.dias >= EPOCA_MIN_DIAS && x.ocupacao >= EPOCA_LOTA_MIN
      ? { rotulo: x.rotulo, ocupacao: x.ocupacao, diasLotados: x.diasLotados, dias: x.dias }
      : null;
  };
  // Fator pago ÷ tarifa (calculado uma vez, na primeira decisão).
  let fatores: ReturnType<typeof fatoresPago> | null = null;
  const fatorDe = (category: string) => {
    fatores ??= fatoresPago(payload, base, (d, c) => priceOf(d, c).ourRate);
    return fatores.porCat.get(category) ?? fatores.geral;
  };
  // Sensibilidade a preço e teto de diária paga por categoria (calculados uma vez, na primeira decisão).
  // O ritmo publicado traz preço pago (payload v6+)? Sem isso em lugar nenhum, faturamento nulo não quer dizer "sem histórico".
  let precos: boolean | null = null;
  const temPrecos = () => (precos ??= payload.linhas.some((l) => !!l.m?.some((x) => x > 0)));
  const perfisNorm = new Map([...(ctx.perfis ?? [])].map(([c, p]) => [normCategoria(c), p]));
  const perfilDe = (category: string) => perfisNorm.get(normCategoria(category)) ?? null;
  const cache = new Map<string, Decisao | null>();
  // Entrada de cada data e a decisão antes do limite do desconto: as vizinhas do grupo são lidas daqui.
  const entradas = new Map<string, DecisaoEntrada | null>();
  const cruas = new Map<string, Decisao | null>();
  const linhas = new Map<string, LinhaDecisao | null>();
  const hist = new Map<string, HistEscolha>();
  const pts = new Map<string, PontoEpoca[]>();
  const curvas = new Map<string, Curva | null>();
  const pontos = (k: string, f: Parameters<typeof pontosEpoca>[1]) => {
    let v = pts.get(k);
    if (!v) pts.set(k, (v = pontosEpoca(payload, f)));
    return v;
  };
  const entradaDe = (r: LinhaDecisao): DecisaoEntrada | null => {
    const k = `${r.date}|${r.category}`;
    if (entradas.has(k)) return entradas.get(k)!;
    let out: DecisaoEntrada | null = null;
    const pr = model.byKey.get(k);
    if (pr && r.gap != null) {
      const p = priceOf(r.date, r.category);
      const jan = windowAnalysis(model, [pr], r.date, base).janela;
      const q = quadranteDia(r, [pr], jan, payload.de, TOL_PADRAO, p.ourRate);
      if (q) {
        const mes = Number(r.date.slice(5, 7));
        const saz = payload.cal[r.date]?.[0] ?? null;
        const hk = `${r.category}|${mes}|${saz}`;
        let h = hist.get(hk);
        if (!h) {
          h = faixaOtima(
            pontos(`${r.category}|m${mes}`, { categoria: r.category, mes, sazonalidade: null }),
            saz
              ? pontos(`${r.category}|s${saz}`, {
                  categoria: r.category,
                  mes: null,
                  sazonalidade: saz,
                })
              : [],
          );
          h = histNaTarifa(h, fatorDe(r.category));
          h = {
            ...h,
            rotulo:
              h.fonte === "mes"
                ? new Date(2000, mes - 1, 1).toLocaleDateString("pt-BR", { month: "long" })
                : h.fonte === "sazonalidade" && saz
                  ? `sazonalidade ${saz}`
                  : undefined,
          };
          hist.set(hk, h);
        }
        let cv = curvas.get(hk);
        if (cv === undefined) {
          cv = curvaCategoria(payload.linhas, base, payload.de, payload.cal, r.category, mes, saz);
          curvas.set(hk, cv);
        }
        const meta = metaFaturamento(
          model,
          pr,
          base,
          p.ourRate,
          fatorDe(r.category),
          perfilDe(r.category),
        );
        out = {
          date: r.date,
          category: r.category,
          lead: r.lead,
          frota: r.capacity,
          vagos: r.vacant,
          tarifa: p.ourRate,
          occ: sinalOcc(q.ocupacao),
          gapPp: r.gap,
          gapCarros: q.gapCarros,
          ritmo: q.ritmo,
          ritmoAtual: q.ritmoAtual,
          ritmoRef: q.ritmoRef,
          ritmoAno: q.ano,
          // QUANDO entra (a janela): média das datas encerradas. QUANTO entra vem sempre do previsto (meta.entra).
          captura: cv ? capturaDecisao(cv, r.lead, base) : null,
          padrao: padraoParaData(prevPorMes.get(`${r.category}|${mes}`), r.date),
          pickupCat:
            pickupPorCatMes.get(`${normCategoria(r.category)}|${r.date.slice(0, 7)}`) ?? null,
          hist: h,
          epoca: epocaDe(r.date, r.category),
          viz: vizDe(r.date, r.category),
          mudancaRecente:
            p.mudancaPct != null ? { pct: p.mudancaPct, em: p.mudancaEm ?? null } : null,
          tarifaIdadeDias: p.ourCollectedAt ? ageDays(p.ourCollectedAt, now) : null,
          pisoPreco: pisoDe(cfg, ctx.minimos, r.category, r.date, r.lead),
          meta,
          frotaPequena: jan.frotaPequena,
          semHistorico:
            !!jan.escolhido &&
            (jan.escolhido.revMedio === 0 ||
              jan.escolhido.occFinalMedia === 0 ||
              (jan.escolhido.revMedio == null && temPrecos())),
          evento: !!payload.cal[r.date]?.[1],
          mercado: {
            n: p.n,
            pct: p.pct,
            mediana: p.median,
            idadeDias: p.lastCollectedAt ? ageDays(p.lastCollectedAt, now) : null,
          },
        };
      }
    }
    entradas.set(k, out);
    return out;
  };
  const linhaDe = (date: string, category: string) => {
    const k = `${date}|${category}`;
    if (!linhas.has(k))
      linhas.set(
        k,
        date < base
          ? null
          : (priorityRows(model, base, {
              from: date,
              to: date,
              category,
              minLead: 0,
              maxLead: 400,
            })[0] ?? null),
      );
    return linhas.get(k)!;
  };
  const cruaDe = (r: LinhaDecisao) => {
    const k = `${r.date}|${r.category}`;
    if (cruas.has(k)) return cruas.get(k)!;
    const e = entradaDe(r);
    const d = e ? decidir({ ...e, semLimite: true }, cfg) : null;
    cruas.set(k, d);
    return d;
  };
  return (r) => {
    const k = `${r.date}|${r.category}`;
    if (cache.has(k)) return cache.get(k)!;
    const e = entradaDe(r);
    const crua = cruaDe(r);
    if (!e || !crua || !mesmoGrupo(crua, crua)) {
      const out = e ? decidir(e, cfg) : null;
      cache.set(k, out);
      return out;
    }
    // Dias seguidos que pedem baixar: junta para os dois lados enquanto nenhum for diferente, e decide todos com um desconto só.
    const ds = [crua];
    for (const passo of [-1, 1])
      for (;;) {
        const ponta = passo < 0 ? ds[0]! : ds[ds.length - 1]!;
        const l = linhaDe(addDays(ponta.date, passo), r.category);
        const v = l && cruaDe(l);
        if (!v || !mesmoGrupo(ponta, v)) break;
        if (passo < 0) ds.unshift(v);
        else ds.push(v);
      }
    const grupo = ds.length > 1 ? descontoDoGrupo(ds, cfg) : null;
    for (const d of ds) {
      const kd = `${d.date}|${d.category}`;
      cache.set(kd, decidir({ ...entradas.get(kd)!, grupo }, cfg));
    }
    return cache.get(k)!;
  };
}

/** Até quantos dias à frente o registro diário olha (além disso a fila não tem "Agora" nem "Última chance"). */
export const HORIZONTE_REGISTRO = 180;

/** Linha nova de pricing_suggestion_log. */
export type RegistroSugestao = {
  snapshot_date: string;
  pickup_date: string;
  category: string;
  lead_days: number;
  action: string;
  action_group: "baixar" | "subir" | "acao-comercial";
  capture_window: "agora" | "ultima";
  confidence: string;
  urgency: string;
  gap_pp: number | null;
  gap_cars: number | null;
  current_rate: number | null;
  rate_source: string | null;
  /** Quando a tarifa registrada foi lida (a mais recente no dia da sugestão pode ser de dias antes). */
  rate_collected_at: string | null;
  suggested_min: number | null;
  suggested_max: number | null;
  market_pct: number | null;
  rule_version: string;
};

/**
 * Sugestões de "Decidir hoje" (Baixar, Subir ou Revisar canais, na janela Agora/Última chance) de todas as categorias e datas
 * até HORIZONTE_REGISTRO, com a configuração padrão e sem filtros: o que fica gravado não depende de quem abriu a tela.
 */
export function sugestoesDoDia(o: {
  model: PaceModel;
  base: string;
  decide: (r: LinhaDecisao) => Decisao | null;
  fonteTarifa: (
    date: string,
    category: string,
  ) => { source: string | null; collectedAt: string | null } | null;
  /** Versão da regra gravada (a do código + marca das regras editadas). */
  versao?: string;
}): RegistroSugestao[] {
  const rows = priorityRows(
    o.model,
    o.base,
    {
      from: o.base,
      to: addDays(o.base, HORIZONTE_REGISTRO),
      category: null,
      minLead: 0,
      maxLead: HORIZONTE_REGISTRO,
    },
    DEFAULT_CRIT,
  );
  const out: RegistroSugestao[] = [];
  for (const r of rows) {
    const d = o.decide(r);
    if (!d) continue;
    const g = grupoDe(d.acao);
    const janela = d.captura?.janela ?? null;
    if ((g !== "baixar" && g !== "subir" && g !== "acao-comercial") || !NA_JANELA(janela)) continue;
    out.push({
      snapshot_date: o.base,
      pickup_date: d.date,
      category: d.category,
      lead_days: d.lead,
      action: d.acao,
      action_group: g,
      capture_window: janela as "agora" | "ultima",
      confidence: d.confianca.nivel,
      urgency: d.urgencia,
      gap_pp: d.gapPp,
      gap_cars: d.gapCarros,
      current_rate: d.tarifa,
      rate_source: d.tarifa != null ? (o.fonteTarifa(d.date, d.category)?.source ?? null) : null,
      rate_collected_at:
        d.tarifa != null ? (o.fonteTarifa(d.date, d.category)?.collectedAt ?? null) : null,
      suggested_min: d.sugerido?.min ?? null,
      suggested_max: d.sugerido?.max ?? null,
      market_pct: d.mercado.pct,
      rule_version: o.versao ?? RULE_VERSION,
    });
  }
  return out;
}

/** Gap (p.p.) de uma data × categoria lido na data-base `base` (mesma conta da Prioridades). */
export function gapNaBase(model: PaceModel, date: string, category: string, base: string) {
  const r = model.byKey.get(`${date}|${category}`);
  return r ? dayPace(model, [r], date, base).gap : null;
}

/** Ano de referência escolhido para a esperada na data-base `base`. */
export function referenciaNaBase(model: PaceModel, date: string, category: string, base: string) {
  const r = model.byKey.get(`${date}|${category}`);
  return r ? (windowAnalysis(model, [r], date, base).janela.escolhido?.key ?? null) : null;
}
