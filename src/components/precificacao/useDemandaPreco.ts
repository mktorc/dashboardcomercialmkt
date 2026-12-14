import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";
import { CHAVE_DEMANDA_BASE } from "@/lib/live-updates";
import {
  alertas,
  desdeQuando,
  horaNY,
  juntarMudancas,
  pickup,
  prepararReservas,
  resumoProximos,
  sazonalidade,
  type NttoRow,
  type ReservaRow,
} from "@/lib/demanda-preco";

// ntto_chegadas e reservations.pick_up_location_id ainda não estão em types.ts (gerado).
const supabase = typedClient as unknown as SupabaseClient;

const COLUNAS =
  "reservation_id,created_at,pick_up_at,status,car_category,rental_days,total_amount,rack_rate,discount_amount,pick_up_location_id,webhook_at";

/** Reservas + NTTO (também usado fora do navegador, pelo registro diário no GitHub Actions). */
export async function carregarDemanda(db: SupabaseClient = supabase) {
  const res = await fetchAll(
    (a, b) => db.from("reservations").select(COLUNAS).order("id").range(a, b),
    14,
  );
  if (res.error) throw res.error;
  const ntto = await db.from("ntto_chegadas").select("mes,orlando,florida,preliminar").order("mes");
  if (ntto.error) throw ntto.error;
  return { reservas: res.data as ReservaRow[], ntto: (ntto.data ?? []) as NttoRow[] };
}

/** Reservas que o HQ avisou que mudaram (webhook) desde `desde`. */
async function carregarMudadas(desde: string) {
  const { data, error } = await fetchAll((a, b) =>
    supabase.from("reservations").select(COLUNAS).gte("webhook_at", desde).order("id").range(a, b),
  );
  if (error) throw error;
  return data as ReservaRow[];
}

/** Reservas + NTTO e as análises de Orlando, compartilhadas pelas abas Demanda & Preço e Prioridades. */
export function useDemandaPreco() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["demanda-preco"],
    queryFn: async () => {
      // A base completa se renova a cada 30 min: pega também o que muda sem aviso do HQ (sincronização, reserva apagada).
      const base = await qc.fetchQuery({
        queryKey: [CHAVE_DEMANDA_BASE],
        queryFn: () => carregarDemanda(),
        staleTime: 30 * 60_000,
        gcTime: 60 * 60_000,
      });
      const mudadas = await carregarMudadas(desdeQuando(base.reservas));
      return { ...base, reservas: juntarMudancas(base.reservas, mudadas) };
    },
    staleTime: 5 * 60 * 1000,
  });
  const hoje = horaNY(new Date()).slice(0, 10);
  const dados = useMemo(() => {
    if (!q.data) return null;
    const rs = prepararReservas(q.data.reservas);
    const saz = sazonalidade(rs, q.data.ntto, hoje);
    const pk = pickup(rs, hoje);
    return {
      rs,
      saz,
      pk,
      al: alertas(rs, q.data.ntto, hoje, saz, pk),
      categorias: [...new Set(rs.map((r) => r.categoria))].sort(),
      resumo: resumoProximos(rs, hoje, 3),
      ultimoNtto: q.data.ntto.filter((n) => n.orlando != null).at(-1),
    };
  }, [q.data, hoje]);
  return { ...q, hoje, dados };
}
