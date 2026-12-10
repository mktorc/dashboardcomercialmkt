import { useMemo } from "react";
import { normCategoria } from "@/lib/categoria";
import { useCompetitorSnapshots, useOurRates } from "@/lib/competitive-data";
import type { Decisao, PickupCategoria } from "@/lib/decisao";
import {
  agruparColetas,
  criarDecisor,
  criarPrecoDe,
  mapaNossas,
  type LinhaDecisao,
} from "@/lib/decisao-pipeline";
import { TODAS } from "@/lib/demanda-preco";
import { analisarMesa, previsoes, type Previsao } from "@/lib/dinheiro-mesa";
import {
  ESPERADA_ESTATISTICA,
  buildModel,
  type PaceModel,
  type PacePayload,
} from "@/lib/occupancy-pace";
import { useDemandaPreco } from "@/components/precificacao/useDemandaPreco";

/**
 * O mesmo decisor da fila das Prioridades, na configuração padrão (sem extras), para outras abas mostrarem a MESMA ação.
 * Mesmas entradas que Prioridades.tsx e registro-sugestoes.ts: ocupação, nossa tarifa, coletas, lição da Dinheiro na mesa e pickup.
 */
export function useDecisorPadrao(payload: PacePayload): DecisorPadrao;
/** Sem payload (ocupação ainda carregando): decide e model ficam null. */
export function useDecisorPadrao(payload: PacePayload | null): DecisorPadrao | DecisorSem;
export function useDecisorPadrao(payload: PacePayload | null): DecisorPadrao | DecisorSem {
  const snaps = useCompetitorSnapshots();
  const rates = useOurRates();
  const demanda = useDemandaPreco();
  const model = useMemo(
    () => (payload ? buildModel(payload, ESPERADA_ESTATISTICA) : null),
    [payload],
  );
  const prevPorMes = useMemo(() => {
    if (!payload) return new Map<string, Previsao>();
    const prev = previsoes(analisarMesa(payload), payload);
    return new Map(prev.map((x) => [`${x.licao.category}|${x.licao.mes}`, x]));
  }, [payload]);
  const pickupPorCatMes = useMemo(() => {
    const m = new Map<string, PickupCategoria>();
    for (const p of demanda.dados?.pk ?? [])
      if (p.categoria !== TODAS && p.razao != null && p.otbAnoAnterior != null)
        m.set(`${normCategoria(p.categoria)}|${p.mes}`, {
          razao: p.razao,
          otb: p.otb,
          otbAnoAnterior: p.otbAnoAnterior,
        });
    return m;
  }, [demanda.dados]);
  const pronto = snaps.isSuccess && rates.isSuccess && !demanda.isLoading;
  const decide = useMemo(() => {
    if (!pronto || !model || !payload) return null;
    const now = new Date().toISOString();
    const r = rates.data ?? [];
    const moeda = r[0]?.currency.toUpperCase() ?? "USD";
    const priceOf = criarPrecoDe({
      ours: mapaNossas(r, false),
      groups: agruparColetas(snaps.data ?? [], false),
      now,
      moeda,
      comExtras: false,
    });
    return criarDecisor({ model, base: payload.hoje, priceOf, now, prevPorMes, pickupPorCatMes });
  }, [pronto, rates.data, snaps.data, model, payload, prevPorMes, pickupPorCatMes]);
  const moeda = (rates.data ?? [])[0]?.currency.toUpperCase() ?? "USD";
  return { model, decide, moeda, carregando: !pronto || !payload } as DecisorPadrao | DecisorSem;
}

type DecisorPadrao = {
  model: PaceModel;
  decide: ((r: LinhaDecisao) => Decisao | null) | null;
  moeda: string;
  carregando: boolean;
};
type DecisorSem = {
  model: PaceModel | null;
  decide: ((r: LinhaDecisao) => Decisao | null) | null;
  moeda: string;
  carregando: boolean;
};
