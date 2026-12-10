/**
 * Histórico de preço dos concorrentes: como a diária de cada locadora para retiradas de um mês evoluiu ao longo das coletas.
 * A coleta cota cada data de retirada mais ou menos 1 vez por semana (o início desloca 1 dia por rodada), então cada dia de coleta cobre
 * datas de retirada diferentes: o ponto do dia é a MEDIANA das datas cotadas naquele dia. Por isso a série oscila com o dia da semana;
 * a variação usa a mediana da primeira e da última semana, não dois pontos soltos.
 */
import { AVERAGE_MODELS, dailyOf, type Snapshot } from "./competitiveness";

export type LeituraNossa = {
  pickupDate: string;
  collectedAt: string;
  rate: number;
  source: string;
};

export type SerieHistorico = {
  /** Dias de coleta (AAAA-MM-DD), em ordem. */
  dias: string[];
  /** Locadora → dia → diária mediana. "Nós" = nossa tarifa. */
  series: Map<string, Map<string, number>>;
  variacao: { nome: string; antes: number; depois: number; pct: number; diasEntre: number }[];
};

export const NOS = "Nós";
/** Janela de cada ponta da variação (dias): mediana da primeira e da última semana com coleta. */
const PONTA_DIAS = 7;

const mediana = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const usaMedia = (s: Snapshot) =>
  AVERAGE_MODELS.some(
    (a) => s.competitor.toLowerCase().includes(a.competitor) && s.category === a.category,
  );

/**
 * Preço de referência de uma locadora numa coleta e numa data de retirada: o modelo mais barato da categoria (ou a média dos modelos,
 * para quem está em AVERAGE_MODELS), como no mercado da Competitividade. Só ofertas comparáveis e na moeda pedida.
 */
function referencia(xs: Snapshot[]): number | null {
  const precos = xs.map((x) => dailyOf(x)).filter((v): v is number => v != null);
  if (!precos.length) return null;
  if (usaMedia(xs[0]!)) return precos.reduce((a, b) => a + b, 0) / precos.length;
  return Math.min(...precos);
}

export function serieHistorico(
  rows: Snapshot[],
  nossas: LeituraNossa[],
  o: { categoria: string; moeda: string },
): SerieHistorico {
  // locadora|dia|retirada → ofertas
  const grupos = new Map<string, Snapshot[]>();
  for (const r of rows) {
    if (r.category !== o.categoria) continue;
    if (r.equivalence === "nao_equivalente" || r.equivalence === "nao_avaliada") continue;
    if (r.currency.toUpperCase() !== o.moeda.toUpperCase() || dailyOf(r) == null) continue;
    const k = `${r.competitor}|${r.collectedAt.slice(0, 10)}|${r.pickupAt.slice(0, 10)}`;
    const g = grupos.get(k);
    if (g) g.push(r);
    else grupos.set(k, [r]);
  }
  const porDia = new Map<string, Map<string, number[]>>();
  const add = (nome: string, dia: string, v: number) => {
    let m = porDia.get(nome);
    if (!m) porDia.set(nome, (m = new Map()));
    const l = m.get(dia);
    if (l) l.push(v);
    else m.set(dia, [v]);
  };
  for (const [k, xs] of grupos) {
    const [nome, dia] = k.split("|") as [string, string];
    const v = referencia(xs);
    if (v != null) add(nome, dia, v);
  }
  // Nossa tarifa: a cotação do site quando existe (mesma base dos concorrentes); a mais recente de cada retirada no dia.
  const temSite = nossas.some((n) => n.source === "site_cotacao");
  const ultimaNoDia = new Map<string, LeituraNossa>();
  for (const n of nossas) {
    if (temSite && n.source !== "site_cotacao") continue;
    const k = `${n.collectedAt.slice(0, 10)}|${n.pickupDate}`;
    const cur = ultimaNoDia.get(k);
    if (!cur || n.collectedAt > cur.collectedAt) ultimaNoDia.set(k, n);
  }
  for (const [k, n] of ultimaNoDia) add(NOS, k.split("|")[0]!, n.rate);

  const series = new Map<string, Map<string, number>>();
  const dias = new Set<string>();
  for (const [nome, m] of porDia) {
    const s = new Map<string, number>();
    for (const [dia, vs] of m) {
      s.set(dia, mediana(vs)!);
      dias.add(dia);
    }
    series.set(nome, s);
  }

  const variacao: SerieHistorico["variacao"] = [];
  for (const [nome, s] of series) {
    const ds = [...s.keys()].sort();
    if (ds.length < 2) continue;
    const ini = ds[0]!;
    const fim = ds.at(-1)!;
    if (ini === fim) continue;
    const primeira = ds.filter((d) => d < somaDias(ini, PONTA_DIAS)).map((d) => s.get(d)!);
    const ultima = ds.filter((d) => d > somaDias(fim, -PONTA_DIAS)).map((d) => s.get(d)!);
    // Pontas que se sobrepõem (menos de 2 semanas de coleta) não dizem nada.
    if (somaDias(ini, PONTA_DIAS) > somaDias(fim, -PONTA_DIAS)) continue;
    const antes = mediana(primeira)!;
    const depois = mediana(ultima)!;
    variacao.push({
      nome,
      antes,
      depois,
      pct: (depois / antes - 1) * 100,
      diasEntre: Math.round((Date.parse(fim) - Date.parse(ini)) / 86400000),
    });
  }
  variacao.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  return { dias: [...dias].sort(), series, variacao };
}
