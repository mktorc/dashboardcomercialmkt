/**
 * Aba Resultados: o que entrou de reserva depois de cada tarifa mudada pelo "Aplicar no HQ" (pricing_hq_log), contra o que o ano
 * mais parecido costuma vender nos mesmos dias ao preço antigo (metaFaturamento com `ate`), ajustado pelo ritmo da categoria nas
 * datas em que ninguém mexeu. Sem esse ajuste a previsão sai ~0,5 carro por data alta demais. Estimativa: a procura muda sozinha.
 * A contagem começa no dia seguinte ao da mudança (o ritmo só tem o dia da reserva, não a hora).
 */
import { unirCategoria } from "./categoria";
import { horaNY } from "./demanda-preco";
import { FATOR_PAGO_PADRAO, metaFaturamento } from "./meta-faturamento";
import {
  activeAt,
  addDays,
  daysBetween,
  leadOf,
  revenueRow,
  soldAt,
  type PaceModel,
} from "./occupancy-pace";
import {
  AVALIAR_APOS_DIAS,
  MOV_MIN,
  precoDepois,
  type Avaliacao,
  type LeituraTarifa,
  type LinhaClique,
  type Sugestao,
} from "./resultado-decisoes";

/**
 * Diferença contra o previsto (carros por data, na diária antiga) que ainda é acaso. Medido em 30/12/2026 com ~1.360 sugestões
 * nunca aplicadas: em 7 dias a previsão erra 0,6 carro por data em média (Baixar) e 1,0 (Subir).
 */
export const FOLGA_CARROS = 1;
/** Datas da categoria (dias a partir da mudança) que dão o ritmo do período. */
const RITMO_DE = 7;
const RITMO_ATE = 90;
/** Sugestão de baixar não aplicada conta como "continuou vendendo mal" a partir deste atraso (p.p.). */
export const ATRASO_MIN_PP = 5;

export type LinhaHq = {
  at: string;
  category: string;
  applied: { date: string; de: number; para: number }[];
  /** Mudado direto no HQ (ver mudancasDiretas). */
  direta?: boolean;
};

export type Mudanca = {
  date: string;
  category: string;
  /** Dia da mudança, no horário de Orlando. */
  dia: string;
  de: number;
  para: number;
  /** Dia em que o preço mudou de novo; null se ainda é o que vale. */
  trocadaEm: string | null;
  direta: boolean;
};

/** Uma linha por data × dia de mudança; duas mudanças no mesmo dia viram uma (primeiro preço → último). */
export function listarMudancas(linhas: LinhaHq[]): Mudanca[] {
  const porData = new Map<string, Mudanca[]>();
  for (const l of [...linhas].sort((a, b) => a.at.localeCompare(b.at))) {
    const category = unirCategoria(l.category);
    const dia = horaNY(l.at).slice(0, 10);
    for (const a of l.applied) {
      const k = `${a.date}|${category}`;
      const xs = porData.get(k) ?? [];
      const ultima = xs.at(-1);
      if (ultima?.dia === dia) ultima.para = a.para;
      else {
        if (ultima) ultima.trocadaEm = dia;
        xs.push({
          date: a.date,
          category,
          dia,
          de: a.de,
          para: a.para,
          trocadaEm: null,
          direta: !!l.direta,
        });
      }
      porData.set(k, xs);
    }
  }
  return [...porData.values()].flat().filter((m) => m.para !== m.de);
}

/**
 * Preços aceitos na fila e mudados direto no HQ: o clique não tem registro do "Aplicar no HQ" para a data, mas o preço lido no HQ
 * andou na direção pedida. Vale o preço do HQ, não o aceito. O dia da mudança é o do clique (o HQ não diz quando mudou).
 */
export function mudancasDiretas(
  cliques: LinhaClique[],
  sugestoes: Sugestao[],
  historico: LeituraTarifa[],
  log: LinhaHq[],
  hoje: string,
): LinhaHq[] {
  const registradas = listarMudancas(log);
  return cliques.flatMap((c) => {
    if (c.decision === "ignorou" || c.applied_price == null) return [];
    const dia = horaNY(c.decided_at).slice(0, 10);
    const baixar = c.recommended_action.startsWith("baixar");
    const applied: LinhaHq["applied"] = [];
    for (let d = c.pickup_date_start; d <= c.pickup_date_end; d = addDays(d, 1)) {
      const daData = registradas.filter((m) => m.date === d && m.category === c.category);
      if (daData.some((m) => m.dia === dia)) continue;
      const de =
        sugestoes.find(
          (s) =>
            s.pickupDate === d &&
            s.category === c.category &&
            s.clique != null &&
            s.grupo === (baixar ? "baixar" : "subir"),
        )?.tarifa ?? c.current_rate;
      if (!de) continue;
      const para =
        daData.find((m) => m.dia > dia)?.de ??
        precoDepois(
          historico,
          {
            pickupDate: d,
            category: c.category,
            fonteTarifa: "hq_rate_calendar",
            snapshotDate: dia,
            tarifa: null,
          },
          hoje,
        );
      if (para == null) continue;
      const mov = para / de - 1;
      if (baixar ? mov <= -MOV_MIN : mov >= MOV_MIN) applied.push({ date: d, de, para });
    }
    return applied.length
      ? [{ at: c.decided_at, category: c.category, applied, direta: true }]
      : [];
  });
}

export type Medida = {
  m: Mudanca;
  dias: number;
  /** 7 dias completos, ou a retirada chegou. */
  pronta: boolean;
  frota: number;
  vendidosAntes: number;
  vendidosDepois: number;
  /** Faturamento (US$) que entrou na data desde a mudança, já descontado o que cancelou. */
  dinheiro: number;
  /** Carros e US$ previstos no mesmo período ao preço antigo, no ritmo da categoria; null sem ano para comparar. */
  previsto: { carros: number; dinheiro: number } | null;
};

const fimDe = (m: Mudanca, hoje: string) => [hoje, m.date, m.trocadaEm ?? hoje].sort()[0]!;

/** Ritmo da categoria entre `dia` e `fim`: entrou ÷ previsto nas datas sem mudança de preço (1 = igual ao ano parecido). */
function ritmoCategoria(
  model: PaceModel,
  category: string,
  dia: string,
  fim: string,
  mudadas: Set<string>,
): number {
  let entrou = 0;
  let previsto = 0;
  for (let i = RITMO_DE; i <= RITMO_ATE; i++) {
    const k = `${addDays(dia, i)}|${category}`;
    const row = model.byKey.get(k);
    if (!row || mudadas.has(k)) continue;
    // A quantidade prevista não depende da tarifa: 1 só para a conta existir.
    const p = metaFaturamento(model, row, dia, 1, null, null, fim);
    if (!p) continue;
    previsto += (p.occPrevista - p.occAtual) * row.f;
    entrou += activeAt(row, leadOf(row.d, fim).lead) - activeAt(row, leadOf(row.d, dia).lead);
  }
  return previsto > 0 ? Math.max(0, entrou / previsto) : 1;
}

export function medirTodas(model: PaceModel, mudancas: Mudanca[], hoje: string): Medida[] {
  const mudadas = new Set(mudancas.map((m) => `${m.date}|${m.category}`));
  const ritmos = new Map<string, number>();
  return mudancas.flatMap((m) => {
    const fim = fimDe(m, hoje);
    const k = `${m.category}|${m.dia}|${fim}`;
    let r = ritmos.get(k);
    if (r === undefined)
      ritmos.set(k, (r = ritmoCategoria(model, m.category, m.dia, fim, mudadas)));
    return medir(model, m, hoje, r) ?? [];
  });
}

function medir(model: PaceModel, m: Mudanca, hoje: string, ritmo: number): Medida | null {
  const row = model.byKey.get(`${m.date}|${m.category}`);
  if (!row || !(row.f > 0)) return null;
  const fim = fimDe(m, hoje);
  const dias = Math.max(0, daysBetween(m.dia, fim));
  const L0 = leadOf(m.date, m.dia).lead;
  const L1 = leadOf(m.date, fim).lead;
  const antes = activeAt(row, L0);
  const depois = activeAt(row, L1);
  // O faturamento só tem as reservas de pé: o que cancelou no período sai pela diária paga ao preço antigo.
  const entraram = soldAt(row, L1) - soldAt(row, L0);
  const cancelaram = entraram - (depois - antes);
  const v0 = revenueRow(row, L0);
  const v1 = revenueRow(row, L1);
  const semPreco = entraram - ((v1?.p ?? 0) - (v0?.p ?? 0));
  const dinheiro =
    (v1?.v ?? 0) -
    (v0?.v ?? 0) +
    semPreco * m.para * FATOR_PAGO_PADRAO -
    cancelaram * m.de * FATOR_PAGO_PADRAO;
  const p = metaFaturamento(model, row, m.dia, m.de, null, null, fim);
  const carros = p ? (p.occPrevista - p.occAtual) * row.f * ritmo : 0;
  return {
    m,
    dias,
    pronta: dias >= AVALIAR_APOS_DIAS || m.date <= hoje,
    frota: row.f,
    vendidosAntes: antes,
    vendidosDepois: depois,
    dinheiro,
    previsto: p ? { carros, dinheiro: carros * p.diariaPaga } : null,
  };
}

export type Veredito =
  "funcionou" | "empate" | "nao-funcionou" | "cedo" | "sem-comparacao" | "trocada";

export type GrupoMudanca = {
  chave: string;
  category: string;
  de: string;
  ate: string;
  dia: string;
  direta: boolean;
  direcao: "baixar" | "subir";
  itens: Medida[];
  dias: number;
  veredito: Veredito;
  /** Quando sai o veredito (só em "cedo"). */
  sai: string | null;
  /** Médias por data do grupo. */
  entraram: number;
  previstos: number | null;
  /** Somas do grupo, em US$. */
  dinheiro: number;
  dinheiroPrevisto: number | null;
};

const media = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const soma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function fechar(itens: Medida[]): GrupoMudanca {
  const m = itens[0]!.m;
  const ate = itens.at(-1)!.m.date;
  const dias = Math.max(...itens.map((x) => x.dias));
  const entraram = media(itens.map((x) => x.vendidosDepois - x.vendidosAntes));
  const comPrevisto = itens.flatMap((x) => (x.previsto ? [x.previsto] : []));
  const temPrevisto = comPrevisto.length === itens.length;
  const previstos = temPrevisto ? media(comPrevisto.map((x) => x.carros)) : null;
  const dinheiro = soma(itens.map((x) => x.dinheiro));
  const dinheiroPrevisto = temPrevisto ? soma(comPrevisto.map((x) => x.dinheiro)) : null;
  const folga = soma(itens.map((x) => x.m.de * FATOR_PAGO_PADRAO * FOLGA_CARROS));
  const pronta = itens.every((x) => x.pronta);
  const veredito: Veredito =
    !pronta && m.trocadaEm
      ? "trocada"
      : !pronta
        ? "cedo"
        : previstos == null || dias === 0
          ? "sem-comparacao"
          : Math.abs(entraram - previstos) <= FOLGA_CARROS ||
              Math.abs(dinheiro - dinheiroPrevisto!) <= folga
            ? "empate"
            : dinheiro > dinheiroPrevisto!
              ? "funcionou"
              : "nao-funcionou";
  const prazo = addDays(m.dia, AVALIAR_APOS_DIAS);
  return {
    chave: `${m.category}|${m.date}|${m.dia}`,
    category: m.category,
    de: m.date,
    ate,
    dia: m.dia,
    direta: m.direta,
    direcao: m.para < m.de ? "baixar" : "subir",
    itens,
    dias,
    veredito,
    sai: veredito === "cedo" ? (ate < prazo ? ate : prazo) : null,
    entraram,
    previstos,
    dinheiro,
    dinheiroPrevisto,
  };
}

/** Datas seguidas da mesma categoria, mudadas no mesmo dia e na mesma direção, viram um grupo. */
export function agruparMudancas(medidas: Medida[]): GrupoMudanca[] {
  const lado = (x: Medida) => x.m.para < x.m.de;
  const ord = [...medidas].sort(
    (a, b) =>
      b.m.dia.localeCompare(a.m.dia) ||
      a.m.category.localeCompare(b.m.category) ||
      a.m.date.localeCompare(b.m.date),
  );
  const grupos: Medida[][] = [];
  for (const x of ord) {
    const g = grupos.at(-1);
    const u = g?.at(-1);
    if (
      g &&
      u &&
      u.m.dia === x.m.dia &&
      u.m.category === x.m.category &&
      u.m.trocadaEm === x.m.trocadaEm &&
      u.m.direta === x.m.direta &&
      lado(u) === lado(x) &&
      addDays(u.m.date, 1) === x.m.date
    )
      g.push(x);
    else grupos.push([x]);
  }
  return grupos.map(fechar);
}

export type Deixada = {
  tipo: "vendeu-mal" | "lotou-barato";
  category: string;
  de: string;
  ate: string;
  /** Dia da primeira sugestão. */
  desde: string;
  datas: number;
  /** Vendeu mal: carros livres por data. Lotou barato: carros vendidos por data depois da sugestão. */
  carros: number;
  /** Lotou barato: US$ a mais se esses carros tivessem saído pelo preço sugerido. */
  valor: number;
};

/** Sugestões não aplicadas em que a data continuou vendendo mal (baixar) ou lotou no preço antigo (subir). */
export function deixadasPassar(
  model: PaceModel,
  avs: Avaliacao[],
  mudancas: Mudanca[],
  hoje: string,
): Deixada[] {
  const mudou = new Set(mudancas.map((m) => `${m.date}|${m.category}`));
  const itens: Deixada[] = [];
  for (const a of avs) {
    const { s } = a;
    const k = `${s.pickupDate}|${s.category}`;
    const row = model.byKey.get(k);
    if (!row || a.status !== "avaliada" || a.seguida !== "nao" || mudou.has(k)) continue;
    const L = leadOf(s.pickupDate, hoje).lead;
    const vendidos = soldAt(row, L);
    const vagos = row.f - vendidos;
    const base = {
      category: s.category,
      de: s.pickupDate,
      ate: s.pickupDate,
      desde: s.snapshotDate,
      datas: 1,
    };
    if (
      s.grupo === "baixar" &&
      vagos > 0 &&
      a.resultado === "nao-fechou" &&
      a.gapDepois! <= -ATRASO_MIN_PP
    )
      itens.push({ ...base, tipo: "vendeu-mal", carros: vagos, valor: 0 });
    if (s.grupo === "subir" && vagos <= 0 && s.sugMin && s.tarifa) {
      const carros = vendidos - soldAt(row, leadOf(s.pickupDate, s.snapshotDate).lead);
      const valor = carros * (s.sugMin - s.tarifa) * FATOR_PAGO_PADRAO;
      if (valor > 0) itens.push({ ...base, tipo: "lotou-barato", carros, valor });
    }
  }
  itens.sort(
    (a, b) =>
      a.tipo.localeCompare(b.tipo) ||
      a.category.localeCompare(b.category) ||
      a.de.localeCompare(b.de),
  );
  const out: Deixada[] = [];
  for (const x of itens) {
    const u = out.at(-1);
    // Não junta data passada com futura: só na futura ainda dá para agir.
    if (
      u &&
      u.tipo === x.tipo &&
      u.category === x.category &&
      addDays(u.ate, 1) === x.de &&
      u.ate < hoje === x.de < hoje
    ) {
      u.carros = (u.carros * u.datas + x.carros) / (u.datas + 1);
      u.datas++;
      u.valor += x.valor;
      u.ate = x.ate;
      if (x.desde < u.desde) u.desde = x.desde;
    } else out.push({ ...x });
  }
  return out;
}
