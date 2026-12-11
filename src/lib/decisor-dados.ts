/**
 * O decisor da fila na configuração padrão (sem extras), montado direto dos dados. Função pura: as abas de apoio
 * (useDecisorPadrao), o registro diário do navegador e o registro diário do GitHub Actions usam a MESMA montagem.
 */
import { normCategoria } from "./categoria";
import type { SnapshotRow } from "./competitive-data";
import type { PerfilPreco } from "./meta-faturamento";
import type { OurRate } from "./competitiveness";
import type { Decisao, DecisaoConfig, PickupCategoria } from "./decisao";
import {
  agruparColetas,
  criarDecisor,
  criarPrecoDe,
  mapaMetaNossas,
  mapaNossas,
  type LinhaDecisao,
} from "./decisao-pipeline";
import { TODAS, type LinhaPickup } from "./demanda-preco";
import {
  analisarMesa,
  precoMinimo,
  previsoes,
  type MinimoLinha,
  type Previsao,
} from "./dinheiro-mesa";
import {
  ESPERADA_ESTATISTICA,
  buildModel,
  type PaceModel,
  type PacePayload,
} from "./occupancy-pace";

/** Pickup da categoria no mês (aba Demanda & Preço) por `categoria normalizada|AAAA-MM`. */
export function pickupPorCategoriaMes(pk: LinhaPickup[] | null | undefined) {
  const m = new Map<string, PickupCategoria>();
  for (const p of pk ?? [])
    if (p.categoria !== TODAS && p.razao != null && p.otbAnoAnterior != null)
      m.set(`${normCategoria(p.categoria)}|${p.mes}`, {
        razao: p.razao,
        otb: p.otb,
        otbAnoAnterior: p.otbAnoAnterior,
      });
  return m;
}

/** Lição da Dinheiro na mesa e mínimos históricos (piso do Baixar), a partir do ritmo de reservas. */
export function licoesMesa(payload: PacePayload) {
  const mesa = analisarMesa(payload);
  const minimos: MinimoLinha[] = precoMinimo(mesa, payload);
  const prevPorMes = new Map<string, Previsao>(
    previsoes(mesa, payload).map((x) => [`${x.licao.category}|${x.licao.mes}`, x]),
  );
  return { mesa, minimos, prevPorMes };
}

export type DecisorMontado = {
  model: PaceModel;
  decide: (r: LinhaDecisao) => Decisao | null;
  moeda: string;
};

export function montarDecisorPadrao(o: {
  payload: PacePayload;
  rates: OurRate[];
  snaps: SnapshotRow[];
  pickupPorCatMes: Map<string, PickupCategoria>;
  /** Sensibilidade a preço e teto por categoria (perfisPreco das reservas). */
  perfis?: Map<string, PerfilPreco> | undefined;
  regras?: Partial<DecisaoConfig> | null | undefined;
  /** Já calculados (a tela reaproveita); senão, calculados aqui. */
  model?: PaceModel;
  minimos?: MinimoLinha[];
  prevPorMes?: Map<string, Previsao>;
  now?: string;
}): DecisorMontado {
  const model = o.model ?? buildModel(o.payload, ESPERADA_ESTATISTICA);
  const lic = o.minimos && o.prevPorMes ? null : licoesMesa(o.payload);
  const now = o.now ?? new Date().toISOString();
  const moeda = o.rates[0]?.currency.toUpperCase() ?? "USD";
  const priceOf = criarPrecoDe({
    ours: mapaNossas(o.rates, false),
    meta: mapaMetaNossas(o.rates),
    groups: agruparColetas(o.snaps, false),
    now,
    moeda,
    comExtras: false,
  });
  const decide = criarDecisor({
    model,
    base: o.payload.hoje,
    priceOf,
    now,
    prevPorMes: o.prevPorMes ?? lic!.prevPorMes,
    pickupPorCatMes: o.pickupPorCatMes,
    perfis: o.perfis,
    regras: o.regras,
    minimos: o.minimos ?? lic!.minimos,
  });
  return { model, decide, moeda };
}
