import type { BlocoPilar } from "@/lib/decisao";

/** Pilar da decisão (os 4 blocos do card e do detalhe). */
export type PilarNome = BlocoPilar["nome"];

/** "Por quê?" de um pilar: a aba de apoio abre já filtrada na data × categoria da decisão. */
export type FocoDecisao = { date: string; category: string; pilar: PilarNome };

export type AbrirPorque = (pilar: PilarNome, d: { date: string; category: string }) => void;

/** Aba que sustenta cada pilar (chave da seção da Precificação e o nome que aparece no menu). */
export const ABA_DO_PILAR: Record<PilarNome, { secao: string; nome: string }> = {
  Ocupação: { secao: "gestao", nome: "Gestão de Ocupação" },
  Mercado: { secao: "competitividade", nome: "Competitividade" },
  "Nosso histórico": { secao: "faixa-preco", nome: "Faixa de preço" },
  Demanda: { secao: "demanda", nome: "Demanda & Preço" },
};

/** Primeiro e último dia do mês da data, sem datas antes de `hoje`. */
export function mesDaData(date: string, hoje: string): { from: string; to: string } {
  const [y, m] = date.split("-").map(Number) as [number, number];
  const ini = `${date.slice(0, 7)}-01`;
  const fim = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from: ini < hoje ? (hoje > fim ? ini : hoje) : ini, to: fim };
}
