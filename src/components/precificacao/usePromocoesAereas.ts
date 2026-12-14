import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";

const supabase = typedClient as unknown as SupabaseClient;

export type DataPromo = {
  link: string;
  origem_nome: string | null;
  origem_code: string;
  destino: "ORL" | "MIA";
  ida: string;
  volta: string;
  estadia: number | null;
  preco: number | null;
  cia: string | null;
  provider: string | null;
};

/** Datas de passagem em promoção com ida no período (compartilhado com a Fila de decisões, mesmo cache). */
export function usePromocoesAereas(periodo: { from: string; to: string }) {
  return useQuery({
    queryKey: ["promocoes-aereas-datas", periodo.from, periodo.to],
    staleTime: 30 * 60_000,
    refetchInterval: 30 * 60_000,
    queryFn: async () => {
      // Paginado: o banco corta em 1.000 linhas por consulta e as datas mais distantes ficavam sem promoção.
      const { data, error } = await fetchAll((de, ate) =>
        supabase
          .from("promocoes_aereas_datas")
          .select("link,origem_nome,origem_code,destino,ida,volta,estadia,preco,cia,provider")
          .gte("ida", periodo.from)
          .lte("ida", periodo.to)
          .order("ida")
          .order("id")
          .range(de, ate),
      );
      if (error) throw error;
      return (data ?? []) as DataPromo[];
    },
  });
}
