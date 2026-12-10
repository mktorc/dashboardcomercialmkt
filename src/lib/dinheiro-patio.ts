/**
 * "Dinheiro no pátio": o outro lado da Dinheiro na mesa. Datas passadas que fecharam com carro parado (ocupação final bem abaixo do
 * normal do mês) enquanto a nossa diária paga estava acima do normal do mês. Estimativa do que teria entrado vendendo ao preço normal.
 *
 * A conta é líquida: vender mais barato também reduz o que as diárias já vendidas renderam. Só entra a data em que, mesmo assim,
 * baixar para o preço normal teria rendido mais. Não prova causa (a data pode ter ficado vazia por demanda): é um sinal para revisar.
 */
import { histFleet, type PaceCal, type PaceRow } from "./occupancy-pace";

export type PatioConfig = {
  /** Ocupação final abaixo do normal do mês a partir de quantos p.p. conta como "ficou vazio". */
  ppVazio: number;
  /** Diária paga acima do normal do mês a partir de quanto (fração) conta como "preço alto". */
  precoAcima: number;
  /** Datas comparáveis mínimas (mesma categoria e mês) para ter um "normal". */
  minComparaveis: number;
  /** Frota mínima da data (frota pequena faz a ocupação pular). */
  frotaMin: number;
  /** Fração dos carros vagos que o preço normal teria vendido: conservador e otimista. */
  recuperaMin: number;
  recuperaMax: number;
  desde: string;
};
export const PATIO_PADRAO: PatioConfig = {
  ppVazio: 15,
  precoAcima: 0.05,
  minComparaveis: 8,
  frotaMin: 3,
  recuperaMin: 0.5,
  recuperaMax: 1,
  desde: "2024-01-01",
};

export type DataPatio = {
  date: string;
  category: string;
  frota: number;
  vendidas: number;
  occ: number;
  occNormal: number;
  diaria: number;
  diariaNormal: number;
  /** Carros-dia vagos abaixo do normal. */
  vagos: number;
  perda: { min: number; max: number };
};

const mediana = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Diária média paga da data (só diárias com preço); null sem preço. */
export function diariaMedia(r: PaceRow): number | null {
  const ps = (r.m ?? []).filter((v) => v > 0);
  return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null;
}

type Ponto = { r: PaceRow; frota: number; occ: number; diaria: number };

export function analisarPatio(
  payload: { linhas: PaceRow[]; cal: PaceCal; hoje: string },
  cfg: PatioConfig = PATIO_PADRAO,
): DataPatio[] {
  const porCatMes = new Map<string, Ponto[]>();
  for (const r of payload.linhas) {
    if (r.d < cfg.desde || r.d >= payload.hoje) continue;
    if (payload.cal[r.d]?.[1]) continue; // eventos móveis têm outra dinâmica
    const frota = histFleet(r);
    const diaria = diariaMedia(r);
    if (frota < cfg.frotaMin || diaria == null) continue;
    const k = `${r.c}|${r.d.slice(5, 7)}`;
    const p: Ponto = { r, frota, occ: Math.min(1, r.a.length / frota), diaria };
    const l = porCatMes.get(k);
    if (l) l.push(p);
    else porCatMes.set(k, [p]);
  }
  const out: DataPatio[] = [];
  for (const pts of porCatMes.values()) {
    if (pts.length < cfg.minComparaveis + 1) continue;
    for (const p of pts) {
      const outros = pts.filter((x) => x !== p);
      const occNormal = mediana(outros.map((x) => x.occ));
      const diariaNormal = mediana(outros.map((x) => x.diaria));
      if (p.occ > occNormal - cfg.ppVazio / 100) continue;
      if (p.diaria < diariaNormal * (1 + cfg.precoAcima)) continue;
      const vendidas = p.r.a.length;
      const vagos = (occNormal - p.occ) * p.frota;
      const ganho = (frac: number) =>
        (vendidas + vagos * frac) * diariaNormal - vendidas * p.diaria;
      const max = ganho(cfg.recuperaMax);
      if (max <= 0) continue;
      out.push({
        date: p.r.d,
        category: p.r.c,
        frota: p.frota,
        vendidas,
        occ: p.occ,
        occNormal,
        diaria: p.diaria,
        diariaNormal,
        vagos,
        perda: { min: Math.max(0, ganho(cfg.recuperaMin)), max },
      });
    }
  }
  return out.sort((a, b) => b.perda.max - a.perda.max);
}

export type PadraoPatio = {
  category: string;
  mes: number;
  anos: string[];
  datas: number;
  perda: { min: number; max: number };
  diariaNormal: number;
};

/** Categoria × mês que ficou com carro parado e preço alto em vários anos. */
export function padroesPatio(ds: DataPatio[], minAnos = 2): PadraoPatio[] {
  const g = new Map<string, DataPatio[]>();
  for (const d of ds) {
    const k = `${d.category}|${Number(d.date.slice(5, 7))}`;
    const l = g.get(k);
    if (l) l.push(d);
    else g.set(k, [d]);
  }
  const out: PadraoPatio[] = [];
  for (const [k, xs] of g) {
    const anos = [...new Set(xs.map((x) => x.date.slice(0, 4)))].sort();
    if (anos.length < minAnos) continue;
    const [category, mes] = k.split("|") as [string, string];
    out.push({
      category,
      mes: Number(mes),
      anos,
      datas: xs.length,
      perda: {
        min: xs.reduce((a, x) => a + x.perda.min, 0),
        max: xs.reduce((a, x) => a + x.perda.max, 0),
      },
      diariaNormal: mediana(xs.map((x) => x.diariaNormal)),
    });
  }
  return out.sort((a, b) => b.perda.max - a.perda.max);
}

export function totalPatio(ds: DataPatio[]) {
  return {
    datas: ds.length,
    min: ds.reduce((a, x) => a + x.perda.min, 0),
    max: ds.reduce((a, x) => a + x.perda.max, 0),
  };
}
