/**
 * Leituras da decisão para as abas de apoio (Competitividade, Demanda & Preço): só agregam a Decisao da fila,
 * nunca decidem nada. Assim o "% do mercado" e o "efeito do pickup" são os mesmos números que a fila usou.
 */
import { normCategoria } from "./categoria";
import {
  GRUPOS,
  grupoDe,
  matrizOcupacaoMercado,
  type CelulaMatriz,
  type Decisao,
  type GrupoAcao,
} from "./decisao";

export type ContagemAcoes = { g: GrupoAcao; n: number }[];

/** Quantas decisões em cada grupo de ação (só os grupos presentes, na ordem da fila). */
export function contarAcoes(ds: Decisao[]): ContagemAcoes {
  return GRUPOS.map((g) => ({ g, n: ds.filter((d) => grupoDe(d.acao) === g).length })).filter(
    (x) => x.n > 0,
  );
}

export type MercadoFila = {
  category: string;
  /** Média do % da decisão (nossa tarifa × mediana) nas datas com mercado; null sem nenhuma. */
  pctMedio: number | null;
  datasComMercado: number;
  datas: number;
  acoes: ContagemAcoes;
};

/** Por categoria: o % de mercado que a decisão usou (média das datas) e as ações da fila. */
export function mercadoNaFila(ds: Decisao[]): MercadoFila[] {
  const por = new Map<string, Decisao[]>();
  for (const d of ds) por.set(d.category, [...(por.get(d.category) ?? []), d]);
  return [...por]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, l]) => {
      const com = l.filter((d) => d.sinalMerc !== "sem-mercado" && d.mercado.pct != null);
      return {
        category,
        pctMedio: com.length ? com.reduce((a, d) => a + d.mercado.pct!, 0) / com.length : null,
        datasComMercado: com.length,
        datas: l.length,
        acoes: contarAcoes(l),
      };
    });
}

/** Matriz ocupação × mercado com os sinais da PRÓPRIA decisão (mesmas réguas e mesmo mercado da fila). */
export function matrizDaFila(ds: Decisao[]): {
  cells: CelulaMatriz[];
  semBenchmark: number;
} {
  return matrizOcupacaoMercado(ds.map((d) => ({ occ: d.occ, merc: d.sinalMerc })));
}

/** Decisões de uma célula da matriz. */
export function decisoesDaCelula(ds: Decisao[], c: Pick<CelulaMatriz, "occ" | "market">) {
  return ds.filter(
    (d) =>
      d.occ != null &&
      (d.occ === "dentro" ? "neutro" : d.occ) === c.occ &&
      (d.sinalMerc === "sem-mercado" ? "sem-dados" : d.sinalMerc) === c.market,
  );
}

export type EfeitoPickup = {
  /** Datas da categoria no mês com decisão. */
  datas: number;
  /** O pickup deixou a decisão mais confiante (sustenta a ação) / menos confiante (contradiz). */
  favor: number;
  contra: number;
  sinal: Decisao["sinalPickup"];
};

/** Efeito do pickup da categoria no mês (aba Demanda & Preço) sobre a fila, por `categoria normalizada|AAAA-MM`. */
export function efeitoPickupPorMes(ds: Decisao[]): Map<string, EfeitoPickup> {
  const m = new Map<string, EfeitoPickup>();
  for (const d of ds) {
    const k = `${normCategoria(d.category)}|${d.date.slice(0, 7)}`;
    const e = m.get(k) ?? { datas: 0, favor: 0, contra: 0, sinal: d.sinalPickup };
    e.datas++;
    if (d.evPickup === "favor") e.favor++;
    else if (d.evPickup === "contra") e.contra++;
    m.set(k, e);
  }
  return m;
}

/** Frase do efeito do pickup na fila (balão do mapa de calor). */
export function efeitoPickupTxt(e: EfeitoPickup | undefined): string {
  if (!e || !e.datas) return "Na fila: nenhuma data deste mês com decisão.";
  if (e.sinal == null)
    return "Na fila: base do ano anterior pequena; o pickup não entra na confiança.";
  if (e.sinal === "dentro")
    return `Na fila: igual ao ano anterior (±10%), não muda a confiança das ${e.datas} datas.`;
  const partes = [
    e.favor ? `mais confiante em ${e.favor}` : "",
    e.contra ? `menos confiante em ${e.contra}` : "",
  ].filter(Boolean);
  return partes.length
    ? `Na fila: deixou a decisão ${partes.join(" e ")} de ${e.datas} datas (não muda a ação).`
    : `Na fila: não pesou em nenhuma das ${e.datas} datas (todas em Manter ou Verificar).`;
}
