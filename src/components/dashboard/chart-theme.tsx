/** Aparência comum dos gráficos dos dashboards: só tokens de styles.css. */
export const axis = { stroke: "var(--muted-foreground)", fontSize: 12 };
export const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 12,
  color: "var(--popover-foreground)",
};
// Duas séries: principal (atual/receita) e secundária (anterior/meta/investimento).
export const CHART_PRIMARY = "var(--brand-vivid)";
export const CHART_SECONDARY = "var(--chart-2)";

/** Legenda com texto neutro: a cor fica só na amostra, que é o que precisa dela. */
export const legendProps = {
  wrapperStyle: { fontSize: 12 },
  formatter: (value: string) => <span className="text-muted-foreground">{value}</span>,
};

/** Dólar curto para eixos: $800, $1,5k, $12k. */
export const usdAxis = (value: number) =>
  Math.abs(value) >= 1000
    ? `$${(value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k`
    : `$${Math.round(value)}`;

/** Cor fixa por nome, para a mesma pessoa ter a mesma cor em todos os gráficos. */
export function colorByName(names: string[]) {
  const order = [...new Set(names)].sort((a, b) => a.localeCompare(b, "pt-BR"));
  return (name: string) => `var(--cat-${(Math.max(0, order.indexOf(name)) % 16) + 1})`;
}
