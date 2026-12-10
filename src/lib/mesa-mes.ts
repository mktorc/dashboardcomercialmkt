/**
 * Mês de uma categoria, data a data, para decidir na aba Dinheiro na mesa:
 *  - onde estou vendendo barato: cada data na sua antecedência de hoje contra a esperada da Gestão da ocupação
 *    (mesmas datas dos anos anteriores), acima = vendendo rápido;
 *  - quanto estou deixando na mesa: o potencial que a fila calcula quando manda Subir (carros acima do esperado × aumento
 *    sugerido); com Manter/Baixar não há nada na mesa;
 *  - o que fazer: a decisão da fila das Prioridades (mesma função), nunca uma regra própria.
 */
import { agruparBlocos, grupoDe, type Bloco, type Decisao } from "./decisao";
import type { PriorityRow } from "./prioridades";

export type Ritmo = "rapido" | "normal" | "devagar";

export type DiaMes = {
  date: string;
  lead: number;
  atual: number | null;
  esperada: number | null;
  /** p.p. contra a esperada (positivo = vendido além do esperado nesta antecedência). */
  gap: number | null;
  ritmo: Ritmo | null;
  capacidade: number;
  vagos: number;
  tarifa: number | null;
  /** O que fica na mesa se o preço não subir: só quando a fila manda Subir (o potencial da própria decisão). */
  mesa: number | null;
  decisao: Decisao | null;
};

export type MesDecisao = {
  dias: DiaMes[];
  blocos: (Bloco & { mesa: number; ritmo: Ritmo | null })[];
  mesaTotal: number;
  rapidos: number;
  /** Mês inteiro hoje, ponderado pela frota: vendido e esperado (null sem referência). */
  atual: number | null;
  esperada: number | null;
};

/** p.p. acima/abaixo da esperada que marcam vendendo rápido / devagar (o mesmo "gap que entra no radar" das Prioridades). */
export const RITMO_PP = 5;

export const ritmoDe = (gap: number | null, pp = RITMO_PP): Ritmo | null =>
  gap == null ? null : gap > pp ? "rapido" : gap < -pp ? "devagar" : "normal";

/** Ritmo pelo sinal de ocupação da própria fila (mesma régua da decisão); sem decisão, pelo gap contra a esperada. */
const ritmoDaFila = (d: Decisao | null, gap: number | null): Ritmo | null =>
  !d || d.occ == null
    ? ritmoDe(gap)
    : d.occ === "acima"
      ? "rapido"
      : d.occ === "abaixo"
        ? "devagar"
        : "normal";

export function mesDecisao(o: {
  /** Linhas da categoria no mês, as mesmas da fila das Prioridades (priorityRows), cada uma na antecedência de hoje. */
  linhas: PriorityRow[];
  decide: ((r: PriorityRow) => Decisao | null) | null;
}): MesDecisao {
  const { linhas, decide } = o;
  const dias: DiaMes[] = [...linhas]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((r) => {
      const decisao = decide ? decide(r) : null;
      const ritmo = ritmoDaFila(decisao, r.gap);
      const vagos = r.vacant;
      const tarifa = decisao?.tarifa ?? null;
      const mesa =
        decisao && grupoDe(decisao.acao) === "subir" && decisao.receitaPotencial > 0
          ? decisao.receitaPotencial
          : null;
      return {
        date: r.date,
        lead: r.lead,
        atual: r.atual,
        esperada: r.esperada,
        gap: r.gap,
        ritmo,
        capacidade: r.capacity,
        vagos,
        tarifa,
        mesa,
        decisao,
      };
    });
  const porData = new Map(dias.map((d) => [d.date, d]));
  // Mesmos blocos da fila (mesma ação seguida), separados também quando o ritmo muda, para casar com o calendário.
  const blocos = agruparBlocos(
    dias.map((d) => d.decisao).filter((d): d is Decisao => d != null),
    (d) => porData.get(d.date)?.ritmo ?? "",
  ).map((b) => ({
    ...b,
    mesa: b.itens.reduce((s, x) => s + (porData.get(x.date)?.mesa ?? 0), 0),
    ritmo: porData.get(b.de)?.ritmo ?? null,
  }));
  return {
    dias,
    blocos,
    mesaTotal: dias.reduce((s, d) => s + (d.mesa ?? 0), 0),
    rapidos: dias.filter((d) => d.ritmo === "rapido").length,
    ...mediaMes(dias),
  };
}

/** Média do mês ponderada pela frota, só com as datas que têm atual e esperada (as mesmas nos dois números). */
function mediaMes(dias: DiaMes[]): { atual: number | null; esperada: number | null } {
  const ok = dias.filter((d) => d.atual != null && d.esperada != null && d.capacidade > 0);
  const f = ok.reduce((s, d) => s + d.capacidade, 0);
  if (!f) return { atual: null, esperada: null };
  return {
    atual: ok.reduce((s, d) => s + d.atual! * d.capacidade, 0) / f,
    esperada: ok.reduce((s, d) => s + d.esperada! * d.capacidade, 0) / f,
  };
}
