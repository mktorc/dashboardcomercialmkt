// Regras editáveis da decisão de preço (tabela pricing_settings, uma linha id = 1, JSON).
// Campos ausentes usam o padrão do código (DECISAO_PADRAO). Sem a tabela, tudo no padrão.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { RULE_VERSION, type DecisaoConfig } from "@/lib/decisao";

export type RegrasPrecificacao = Partial<DecisaoConfig>;

/** Campos que a aba Regras edita (o resto da configuração fica no código). */
export const CAMPOS_EDITAVEIS = [
  "baixarPoucoPct",
  "passoMaxPct",
  "travaAtrasoPp",
  "baixarMedioPp",
  "baixarMedioPct",
  "baixarMedioCarros",
  "baixarFortePp",
  "baixarFortePct",
  "baixarForteCarros",
  "subirFortePp",
  "subirFortePct",
  "subirForteCarros",
  "pickupMuitoAtras",
  "minMudancaPct",
] as const satisfies readonly (keyof DecisaoConfig)[];

// pricing_settings ainda não está nos tipos gerados do Supabase.
type Solta = {
  from: (t: string) => {
    select: (c: string) => {
      eq: (
        k: string,
        v: number,
      ) => {
        maybeSingle: () => Promise<{
          data: { regras: RegrasPrecificacao } | null;
          error: { message: string } | null;
        }>;
      };
    };
    upsert: (row: object) => Promise<{ error: { message: string } | null }>;
  };
};
const db = supabase as unknown as Solta;

export const CHAVE_REGRAS = ["pricing-settings"];

/** Regras gravadas; enquanto carrega ou sem a tabela, {} (padrão do código). */
export function useRegrasPrecificacao() {
  return useQuery({
    queryKey: CHAVE_REGRAS,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<RegrasPrecificacao> => {
      const { data, error } = await db
        .from("pricing_settings")
        .select("regras")
        .eq("id", 1)
        .maybeSingle();
      if (error) return {};
      return data?.regras ?? {};
    },
  });
}

export function useSalvarRegras() {
  const qc = useQueryClient();
  return async (regras: RegrasPrecificacao): Promise<string | null> => {
    const { error } = await db
      .from("pricing_settings")
      .upsert({ id: 1, regras, updated_at: new Date().toISOString() });
    if (error)
      return error.message.includes("pricing_settings")
        ? "A tabela de regras ainda não existe: rodar sql-para-gravar/precificacao_regras.sql no Supabase."
        : error.message;
    await qc.invalidateQueries({ queryKey: CHAVE_REGRAS });
    return null;
  };
}

/** Versão da regra gravada no registro: a do código, mais uma marca curta quando há regras editadas. */
export function versaoRegras(regras: RegrasPrecificacao | null | undefined): string {
  const r = regras ?? {};
  const chaves = Object.keys(r).sort();
  if (!chaves.length) return RULE_VERSION;
  const txt = JSON.stringify(r, chaves);
  let h = 0;
  for (let i = 0; i < txt.length; i++) h = (h * 31 + txt.charCodeAt(i)) >>> 0;
  return `${RULE_VERSION}+r${h.toString(36).slice(0, 6)}`;
}
