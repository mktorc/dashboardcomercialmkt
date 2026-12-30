// Configuração editável da Gestão de Frota.
import type { Region } from "@/lib/frota";

// Hierarquia de upgrade, do menor para o maior. Cada nível lista os nomes EXATOS das categorias no HQ
// (campo class_label de fleet_vehicles). O upgrade sugerido é sempre para o nível imediatamente acima;
// sem carro livre nele, tenta o seguinte ("upgrade de 2 níveis") e assim por diante.
//
// Categorias no MESMO nível são intercambiáveis: trocar uma pela outra conta como troca, não upgrade.
// Fora da hierarquia (não dá nem recebe upgrade): "Van 12 Seats" (público de grupos).
export const CATEGORY_RANK: { label: string; hq: string[] }[] = [
  { label: "Sedan", hq: ["Midsize Sedan"] },
  { label: "SUV Médio", hq: ["Midsize Suv"] },
  { label: "Fullsize", hq: ["Fullsize Suv"] },
  { label: "Minivan", hq: ["Mini Van 8 Seats"] },
  { label: "SUV Executive", hq: ["SUV Executive 8 Seats", "SUV Executive 7 Seats"] },
  { label: "Luxury", hq: ["Luxury"] },
];

/** Posição da categoria na hierarquia (0 = menor) ou null se ela está fora. */
export function categoryRank(classLabel: string | null | undefined): number | null {
  if (!classLabel) return null;
  const k = classLabel.trim().toLowerCase();
  const i = CATEGORY_RANK.findIndex((lvl) => lvl.hq.some((n) => n.toLowerCase() === k));
  return i < 0 ? null : i;
}

/** Cor de cada cidade na linha do tempo e no saldo. */
export const REGION_COLOR: Record<Region, string> = {
  Orlando: "#8b5cf6", // violeta
  Miami: "#ec4899", // rosa
};

/** Sigla curta usada nas setas ("MIA → MCO"). */
export const REGION_SHORT: Record<Region, string> = {
  Orlando: "MCO",
  Miami: "MIA",
};

/** Regras do upgrade grátis, da volta da transferência e da alocação automática (editáveis na tela, tabela fleet_settings). */
export type FrotaRegras = {
  /** Reserva com esta quantidade de diárias ou mais não recebe upgrade. */
  maxDiariasUpgrade: number;
  /** Mínimo de carros livres da categoria de destino, na cidade da retirada, para sugerir upgrade. */
  minLivresUpgrade: number;
  /** Categorias (label de CATEGORY_RANK) que nunca recebem upgrade. */
  categoriasSemUpgrade: string[];
  /** Janela (h) em que uma transferência saindo da cidade permite trazer outro carro na volta. */
  janelaVoltaHoras: number;
  /** Custo estimado de uma transferência (US$): o upgrade que deixa de faturar mais que isso perde. */
  custoTransferenciaUsd: number;
  /** Rotina que coloca carro, sozinha, nas reservas sem carro no HQ. */
  alocacaoAutomatica: boolean;
};

export const REGRAS_PADRAO: FrotaRegras = {
  maxDiariasUpgrade: 7,
  minLivresUpgrade: 2,
  categoriasSemUpgrade: ["SUV Executive", "Luxury"],
  janelaVoltaHoras: 48,
  custoTransferenciaUsd: 150,
  alocacaoAutomatica: false,
};

/** Junta o que veio do banco com o padrão (campos faltando ou inválidos ficam no padrão). */
export function regrasDe(raw: unknown): FrotaRegras {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (k: keyof FrotaRegras, min: number) => {
    const v = Number(r[k]);
    return Number.isFinite(v) && v >= min ? v : (REGRAS_PADRAO[k] as number);
  };
  const cats = Array.isArray(r["categoriasSemUpgrade"])
    ? (r["categoriasSemUpgrade"] as unknown[]).filter((x): x is string => typeof x === "string")
    : REGRAS_PADRAO.categoriasSemUpgrade;
  return {
    maxDiariasUpgrade: num("maxDiariasUpgrade", 1),
    minLivresUpgrade: num("minLivresUpgrade", 1),
    categoriasSemUpgrade: cats,
    janelaVoltaHoras: num("janelaVoltaHoras", 0),
    custoTransferenciaUsd: num("custoTransferenciaUsd", 1),
    alocacaoAutomatica: r["alocacaoAutomatica"] === true,
  };
}

/**
 * Diária média por categoria (class_label em minúsculas), a partir das reservas:
 * valor total ÷ diárias. Ignora reserva sem valor ou sem diária.
 */
export function diariaPorCategoria(
  rows: { car_category: string | null; total_amount: number | null; rental_days: number | null }[],
): Map<string, number> {
  const acc = new Map<string, { s: number; n: number }>();
  for (const r of rows) {
    const cat = r.car_category?.trim().toLowerCase();
    const total = Number(r.total_amount);
    const days = Number(r.rental_days);
    if (!cat || !(total > 0) || !(days > 0)) continue;
    const a = acc.get(cat) ?? { s: 0, n: 0 };
    a.s += total / days;
    a.n += 1;
    acc.set(cat, a);
  }
  return new Map([...acc].map(([k, { s, n }]) => [k, s / n]));
}
