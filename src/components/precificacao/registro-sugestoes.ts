import { useEffect } from "react";
import type { PerfilPreco } from "@/lib/meta-faturamento";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { rateKey } from "@/lib/categoria";
import type { SnapshotRow } from "@/lib/competitive-data";
import type { OurRate } from "@/lib/competitiveness";
import type { PickupCategoria } from "@/lib/decisao";
import { sugestoesDoDia } from "@/lib/decisao-pipeline";
import { montarDecisorPadrao } from "@/lib/decisor-dados";
import type { MinimoLinha, Previsao } from "@/lib/dinheiro-mesa";
import { versaoRegras, type RegrasPrecificacao } from "@/lib/regras-precificacao";
import type { PaceModel } from "@/lib/occupancy-pace";

// pricing_suggestion_log ainda não está nos tipos gerados (sql-para-gravar/pricing_suggestion_log.sql).
const supabase = typedClient as unknown as SupabaseClient;
export const TABELA_REGISTRO = "pricing_suggestion_log";
export const CHAVE_REGISTRO = ["pricing-suggestion-log"] as const;
const LOTE = 500;
/** Hora (UTC) a partir da qual o navegador grava, como reserva do job diário (13:47 UTC). */
export const HORA_RESERVA_UTC = 15;

/** A tabela do registro existe e é legível? Sem ela (SQL ainda não rodado), nada é gravado e a aba Resultados avisa. */
export function useRegistroSugestoesLigado() {
  return useQuery({
    queryKey: ["pricing-suggestion-log-ligado"],
    queryFn: async () => {
      const { error } = await supabase
        .from(TABELA_REGISTRO)
        .select("id", { head: true, count: "exact" })
        .limit(1);
      return !error;
    },
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/**
 * Grava, uma vez por dia por navegador, as sugestões de "Decidir hoje" de todas as datas e categorias (configuração padrão, sem
 * filtros), para a aba Resultados comparar depois. Roda em segundo plano quando a tela fica ociosa; repetir no mesmo dia não
 * duplica (a chave do dia × data × categoria ignora o que já existe).
 */
export function useRegistrarSugestoes(o: {
  pronto: boolean;
  model: PaceModel;
  base: string;
  rates: OurRate[] | undefined;
  snaps: SnapshotRow[] | undefined;
  prevPorMes: Map<string, Previsao>;
  pickupPorCatMes: Map<string, PickupCategoria>;
  perfis?: Map<string, PerfilPreco>;
  regras?: RegrasPrecificacao | null | undefined;
  minimos?: MinimoLinha[] | undefined;
}) {
  const ligado = useRegistroSugestoesLigado();
  const qc = useQueryClient();
  const {
    pronto,
    model,
    base,
    rates,
    snaps,
    prevPorMes,
    pickupPorCatMes,
    perfis,
    regras,
    minimos,
  } = o;
  useEffect(() => {
    if (!pronto || ligado.data !== true || !rates || !snaps || typeof window === "undefined")
      return;
    const chave = `registro-sugestoes:${base}`;
    if (window.localStorage.getItem(chave)) return;
    // Quem grava primeiro no dia vence: o registro principal é o do GitHub Actions (registro-sugestoes.yml, 13:47 UTC), com os
    // dados da coleta da manhã. O navegador só grava depois disso, como reserva se o job falhar (uma aba aberta cedo, ou com o
    // painel antigo em cache, gravaria sugestões de antes da coleta).
    if (new Date().getUTCHours() < HORA_RESERVA_UTC) return;
    let cancelado = false;
    const rodar = async () => {
      if (cancelado) return;
      const { decide } = montarDecisorPadrao({
        payload: model.payload,
        model,
        rates,
        snaps,
        pickupPorCatMes,
        perfis,
        regras,
        prevPorMes,
        ...(minimos ? { minimos } : {}),
      });
      const fonte = new Map(
        rates.map((r) => [
          rateKey(r.pickupDate, r.category),
          { source: r.source ?? null, collectedAt: r.collectedAt ?? null },
        ]),
      );
      const linhas = sugestoesDoDia({
        model,
        base,
        decide,
        fonteTarifa: (d, c) => fonte.get(rateKey(d, c)) ?? null,
        versao: versaoRegras(regras),
      });
      for (let i = 0; i < linhas.length; i += LOTE) {
        if (cancelado) return;
        const { error } = await supabase.from(TABELA_REGISTRO).upsert(linhas.slice(i, i + LOTE), {
          onConflict: "snapshot_date,pickup_date,category",
          ignoreDuplicates: true,
        });
        // Sem permissão ou falha de rede: tenta de novo na próxima abertura (nada marcado como feito).
        if (error) return;
      }
      window.localStorage.setItem(chave, String(linhas.length));
      void qc.invalidateQueries({ queryKey: CHAVE_REGISTRO });
    };
    // Safari não tem requestIdleCallback.
    const temIdle = "requestIdleCallback" in window;
    const h = temIdle
      ? window.requestIdleCallback(() => void rodar(), { timeout: 10_000 })
      : window.setTimeout(() => void rodar(), 2000);
    return () => {
      cancelado = true;
      if (temIdle) window.cancelIdleCallback(h);
      else window.clearTimeout(h);
    };
  }, [
    pronto,
    ligado.data,
    model,
    base,
    rates,
    snaps,
    prevPorMes,
    pickupPorCatMes,
    perfis,
    regras,
    minimos,
    qc,
  ]);
}
