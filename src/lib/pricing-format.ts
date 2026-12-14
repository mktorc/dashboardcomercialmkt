import type { GapLevel } from "./occupancy-pace";

/** Formatação e cores compartilhadas pelas telas de precificação. */
export const pct = (v: number | null) => (v == null ? "—" : `${(v * 100).toFixed(0)}%`);
export const gapTxt = (g: number | null) =>
  g == null ? "—" : `${g > 0 ? "+" : ""}${g.toFixed(0)} p.p.`;
/** Valor em dólar (o HQ fatura em US$), sem centavos. */
export const usd = (v: number | null) =>
  v == null ? "—" : `US$ ${v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
/** Cor de uma variação contra o ano passado (0,12 = +12%); até ±2% fica neutra. */
export const tomVar = (v: number | null) =>
  v == null
    ? "text-muted-foreground"
    : v > 0.02
      ? "text-success"
      : v < -0.02
        ? "text-destructive"
        : "";
export const dataBR = (iso: string) => iso.split("-").reverse().join("/");

export const LEVEL: Record<GapLevel, { card: string; text: string; label: string }> = {
  "muito-abaixo": {
    card: "border-red-500/60 bg-red-500/20",
    text: "text-destructive",
    label: "Muito abaixo",
  },
  abaixo: {
    card: "border-orange-400/50 bg-orange-400/15",
    text: "text-warning",
    label: "Abaixo do esperado",
  },
  neutro: {
    card: "border-border bg-card",
    text: "text-muted-foreground",
    label: "Dentro do esperado",
  },
  acima: {
    card: "border-green-500/40 bg-green-500/10",
    text: "text-success",
    label: "Acima do esperado",
  },
  "muito-acima": {
    card: "border-green-600/60 bg-green-600/25",
    text: "text-success",
    label: "Muito acima",
  },
};
