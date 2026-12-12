/** Período (retirada) compartilhado entre Prioridades e Gestão de Ocupação; a Competitividade tem o seu (uma locação). */
export type Range = { from: string; to: string };

export const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
export function monthEnd(iso: string) {
  const d = new Date(`${monthStart(iso)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
}
export const addMonths = (iso: string, n: number) => {
  const d = new Date(`${monthStart(iso)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n, 1);
  return d.toISOString().slice(0, 10);
};

const somaDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Janela de ação: retiradas em que o preço ainda muda o resultado. Antes de D-8 já entrou ~95% das reservas (curva de captura);
 * até D-60 estão as datas em "Agora" e "Última chance" da maioria das categorias.
 */
export const ACAO_DE = 8;
export const ACAO_ATE = 60;

/** Período padrão da Gestão de Ocupação: a janela de ação (D-8 a D-60). A Prioridades abre de hoje até o fim da base. */
export const defaultRange = (today: string): Range => ({
  from: somaDias(today, ACAO_DE),
  to: somaDias(today, ACAO_ATE),
});

/** Período padrão da Competitividade: uma locação de 7 diárias retirando hoje. */
export const semanaRange = (today: string): Range => ({ from: today, to: somaDias(today, 7) });

/** Data de hoje (AAAA-MM-DD) no fuso do navegador. */
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
