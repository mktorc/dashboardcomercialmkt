/**
 * Leituras da decisão para as abas de apoio (Competitividade, Demanda & Preço): só agregam a Decisao da fila,
 * nunca decidem nada. Assim as abas mostram os mesmos números que a fila usou.
 */
import { CFG } from "./demanda-preco";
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

/**
 * Uma frase por mês no quadro da Demanda. Discorda = as reservas passam de ±10% do ano passado (a mesma régua do pickup na
 * fila) para um lado e a fila tem mais datas mandando para o outro.
 */
export function leituraDoMes(x: {
  varReservas: number | null;
  acoes: ContagemAcoes;
  /** Pico em que o nosso preço costuma subir menos que a procura. */
  precoAtrasDaProcura: boolean;
  /** Ocupação média do mês nos anos anteriores (0–1). */
  frota: number | null;
}): { texto: string; discorda: boolean } | null {
  const n = (g: GrupoAcao) => x.acoes.find((a) => a.g === g)?.n ?? 0;
  const lim = CFG.gatilhos.pickupAbaixo.tolerancia;
  if (x.varReservas != null && x.varReservas >= lim && n("baixar") > n("subir"))
    return { texto: "Reservas à frente, mas a fila baixa mais do que sobe", discorda: true };
  if (x.varReservas != null && x.varReservas <= -lim && n("subir") > n("baixar"))
    return { texto: "Reservas atrás, mas a fila sobe mais do que baixa", discorda: true };
  if (x.precoAtrasDaProcura)
    return { texto: "Pico em que costumamos cobrar pouco: há espaço no preço", discorda: false };
  if (x.frota != null && x.frota >= 0.9)
    return { texto: "A frota costuma encher: dá para subir", discorda: false };
  if (x.frota != null && x.frota < 0.7)
    return { texto: "Costuma sobrar carro: época de promoção", discorda: false };
  return null;
}
