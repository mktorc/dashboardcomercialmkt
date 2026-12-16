import {
  Hourglass,
  Minus,
  ShoppingCart,
  Tag,
  TrendingUp,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type {
  Cenario,
  Custos,
  Veredito,
  Historico,
  Modo,
  Premissas,
  Referencia,
} from "@/lib/planejamento-frota";

export const MESES = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];
export const MESES_LONGOS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
export const NOMES: Record<Cenario, string> = {
  pior: "Pior ano",
  ultimo: "Último ano",
  melhor: "Melhor ano",
};

export const usd = (v: number | null) =>
  v == null ? "—" : `US$ ${Math.round(v).toLocaleString("pt-BR")}`;
/** US$ 1,88 mi / US$ 245 mil: para frases e totais. */
export const usdCurto = (v: number) =>
  Math.abs(v) >= 1e6
    ? `US$ ${(v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`
    : Math.abs(v) >= 1000
      ? `US$ ${Math.round(v / 1000).toLocaleString("pt-BR")} mil`
      : `US$ ${Math.round(v).toLocaleString("pt-BR")}`;
export const sinal = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
/** +US$ 6 mil / −US$ 2 mil */
export const usdSinal = (v: number) => `${sinal(Math.round(v))}${usdCurto(Math.abs(v))}`;
export const num = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const listaMeses = (ms: number[]) =>
  ms
    .map((m) => MESES[m]!.toLowerCase())
    .join(", ")
    .replace(/, ([^,]*)$/, " e $1");

/** Custos da frota como estão salvos (planejamento_frota_premissas). custoMes ausente = ainda não preenchido. */
export type CustoCategoria = Partial<Omit<Custos, "custoMes">> & { custoMes?: number | null };
export type PremissasFrota = { orcamento: number | null; custos: Record<string, CustoCategoria> };
export const PADRAO_CUSTO = { revendaPct: 55, anosUso: 3, desvalUsadoPct: 10 };

/** Tudo o que o Simulador guarda (e o cenário salvo). */
export type Simulacao = {
  extra: Record<string, number>;
  entrada: Record<string, number>;
  linear: boolean;
  precoPct: number;
  elasticidade: number;
};
export const SIM_PADRAO: Simulacao = {
  extra: {},
  entrada: {},
  linear: false,
  precoPct: 0,
  elasticidade: -0.4,
};
export const premissasDe = (s: Simulacao): Premissas => ({
  linear: s.linear,
  precoPct: s.precoPct,
  elasticidade: s.elasticidade,
});

/** O que as três abas recebem já calculado. */
export type Calculo = {
  h: Historico;
  frota: Map<string, number>;
  cats: string[];
  refs: Map<string, Referencia>;
  real: number[];
  alertas: { cat: string; mes: string; ocupacao: number; faltam: number }[];
  modo: Modo;
};

export const VEREDITO: Record<
  Veredito,
  { rotulo: string; icone: LucideIcon; cor: string; fundo: string }
> = {
  comprar: {
    rotulo: "Comprar",
    icone: ShoppingCart,
    cor: "text-success",
    fundo: "bg-success/15",
  },
  "comprar-risco": {
    rotulo: "Comprar com risco",
    icone: TrendingUp,
    cor: "text-warning",
    fundo: "bg-warning/15",
  },
  vender: { rotulo: "Vender", icone: Tag, cor: "text-destructive", fundo: "bg-destructive/15" },
  preco: {
    rotulo: "Resolver com preço",
    icone: TriangleAlert,
    cor: "text-warning",
    fundo: "bg-warning/15",
  },
  manter: {
    rotulo: "Manter",
    icone: Minus,
    cor: "text-muted-foreground",
    fundo: "bg-muted",
  },
  novo: {
    rotulo: "Pouco histórico",
    icone: Hourglass,
    cor: "text-muted-foreground",
    fundo: "bg-muted",
  },
};
export const ORDEM: Veredito[] = ["comprar", "comprar-risco", "vender", "preco", "manter", "novo"];

/** Custos de uma categoria como a decisão usa: o salvo, senão o preço médio da frota e os padrões. custoMes vazio = 0. */
export const custosDe =
  (p: PremissasFrota, precoMedio: Map<string, number>) =>
  (cat: string): Custos => {
    const c = p.custos[cat] ?? {};
    return {
      preco: c.preco ?? precoMedio.get(cat) ?? 0,
      custoMes: c.custoMes ?? 0,
      revendaPct: c.revendaPct ?? PADRAO_CUSTO.revendaPct,
      anosUso: c.anosUso ?? PADRAO_CUSTO.anosUso,
      desvalUsadoPct: c.desvalUsadoPct ?? PADRAO_CUSTO.desvalUsadoPct,
    };
  };

/** Um verde só, do fundo ao vivo: magnitude e sequências (anos, cenários do pior ao melhor). Nunca vermelho para "pior". */
export const tom = (p: number) =>
  `color-mix(in oklch, var(--brand-vivid) ${Math.round(p)}%, var(--background))`;
/** Dias esgotados no mês (0–31) na escala de verde. Texto por cima: var(--background) acima de ~19 dias. */
export const corDias = (d: number) => tom(6 + Math.min(1, d / 31) * 84);
export const COR_CENARIO: Record<Cenario, string> = {
  pior: tom(42),
  ultimo: tom(70),
  melhor: "var(--brand-vivid)",
};
