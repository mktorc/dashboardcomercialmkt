import { useMemo } from "react";
import { perfisPreco } from "@/lib/meta-faturamento";
import { useCompetitorSnapshots, useOurRates } from "@/lib/competitive-data";
import type { Decisao } from "@/lib/decisao";
import type { LinhaDecisao } from "@/lib/decisao-pipeline";
import { licoesMesa, montarDecisorPadrao, pickupPorCategoriaMes } from "@/lib/decisor-dados";
import { useRegrasPrecificacao, type RegrasPrecificacao } from "@/lib/regras-precificacao";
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
export function useDecisorPadrao(
  payload: PacePayload,
  regrasTeste?: RegrasPrecificacao,
): DecisorPadrao;
/** Sem payload (ocupação ainda carregando): decide e model ficam null. */
export function useDecisorPadrao(
  payload: PacePayload | null,
  regrasTeste?: RegrasPrecificacao,
): DecisorPadrao | DecisorSem;
export function useDecisorPadrao(
  payload: PacePayload | null,
  /** Regras ainda não salvas (aba Regras), para ver o efeito delas; sem isto, valem as gravadas. */
  regrasTeste?: RegrasPrecificacao,
): DecisorPadrao | DecisorSem {
  const snaps = useCompetitorSnapshots();
  const rates = useOurRates();
  const demanda = useDemandaPreco();
  const model = useMemo(
    () => (payload ? buildModel(payload, ESPERADA_ESTATISTICA) : null),
    [payload],
  );
  const regras = useRegrasPrecificacao();
  const emVigor = regrasTeste ?? regras.data;
  const lic = useMemo(() => (payload ? licoesMesa(payload) : null), [payload]);
  const pickupPorCatMes = useMemo(() => pickupPorCategoriaMes(demanda.dados?.pk), [demanda.dados]);
  const perfis = useMemo(() => perfisPreco(demanda.dados?.rs ?? []), [demanda.dados]);
  const pronto = snaps.isSuccess && rates.isSuccess && !demanda.isLoading && !regras.isLoading;
  const decide = useMemo(() => {
    if (!pronto || !model || !payload || !lic) return null;
    return montarDecisorPadrao({
      payload,
      model,
      rates: rates.data ?? [],
      snaps: snaps.data ?? [],
      pickupPorCatMes,
      perfis,
      regras: emVigor,
      minimos: lic.minimos,
      prevPorMes: lic.prevPorMes,
    }).decide;
  }, [pronto, rates.data, snaps.data, model, payload, lic, pickupPorCatMes, perfis, emVigor]);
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
