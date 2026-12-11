// Regras editáveis da decisão de preço (tabela pricing_settings, uma linha id = 1, JSON).
// Campos ausentes usam o padrão do código (DECISAO_PADRAO). Sem a tabela, tudo no padrão.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { RULE_VERSION, type DecisaoConfig } from "@/lib/decisao";

export type RegrasPrecificacao = Partial<DecisaoConfig> & {
  /** Sugestões de ajuste ignoradas: chave → data em que foi ignorada (não volta por IGNORAR_DIAS). */
  _ignoradas?: Record<string, string>;
};

export type MudancaRegras = {
  changed_at: string;
  changed_by_email: string | null;
  antes: RegrasPrecificacao;
  depois: RegrasPrecificacao;
  motivo: string | null;
};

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
    insert: (row: object) => Promise<{ error: { message: string } | null }>;
  };
};
type SoltaLista = {
  from: (t: string) => {
    select: (c: string) => {
      order: (
        k: string,
        o: object,
      ) => { limit: (n: number) => Promise<{ data: MudancaRegras[] | null; error: unknown }> };
    };
  };
};
const db = supabase as unknown as Solta;

export const CHAVE_REGRAS = ["pricing-settings"];

/** Regras gravadas; enquanto carrega ou sem a tabela, {} (padrão do código). */
/** Regras gravadas (aba Regras); sem a tabela ou sem permissão, {} (vale o padrão do código). */
export async function carregarRegras(cliente?: unknown): Promise<RegrasPrecificacao> {
  const c = (cliente ?? db) as Solta;
  const { data, error } = await c
    .from("pricing_settings")
    .select("regras")
    .eq("id", 1)
    .maybeSingle();
  if (error) return {};
  return data?.regras ?? {};
}

export function useRegrasPrecificacao() {
  return useQuery({
    queryKey: CHAVE_REGRAS,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: () => carregarRegras(),
  });
}

export const CHAVE_HISTORICO = ["pricing-settings-log"];

/** Salva as regras e registra a mudança no histórico (antes, depois, motivo). */
export function useSalvarRegras() {
  const qc = useQueryClient();
  return async (
    regras: RegrasPrecificacao,
    antes: RegrasPrecificacao,
    motivo: string,
  ): Promise<string | null> => {
    const { error } = await db
      .from("pricing_settings")
      .upsert({ id: 1, regras, updated_at: new Date().toISOString() });
    if (error)
      return error.message.includes("pricing_settings")
        ? "A tabela de regras ainda não existe: rodar sql-para-gravar/precificacao_regras.sql no Supabase."
        : error.message;
    const { data } = await supabase.auth.getUser();
    // Histórico é complemento: sem a tabela, a regra já foi salva.
    await db.from("pricing_settings_log").insert({
      antes,
      depois: regras,
      motivo,
      changed_by_email: data.user?.email ?? null,
    });
    await qc.invalidateQueries({ queryKey: CHAVE_REGRAS });
    await qc.invalidateQueries({ queryKey: CHAVE_HISTORICO });
    return null;
  };
}

/** Últimas mudanças das regras (mais recente primeiro). */
export function useHistoricoRegras() {
  return useQuery({
    queryKey: CHAVE_HISTORICO,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<MudancaRegras[]> => {
      const { data, error } = await (supabase as unknown as SoltaLista)
        .from("pricing_settings_log")
        .select("changed_at,changed_by_email,antes,depois,motivo")
        .order("changed_at", { ascending: false })
        .limit(30);
      return error ? [] : (data ?? []);
    },
  });
}

/** O que mudou entre duas versões das regras, em texto (ignora as chaves internas "_"). */
export function diffRegras(a: RegrasPrecificacao, b: RegrasPrecificacao): string[] {
  const out: string[] = [];
  const ks = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => !k.startsWith("_")));
  for (const k of [...ks].sort()) {
    const va = JSON.stringify((a as Record<string, unknown>)[k] ?? "padrão");
    const vb = JSON.stringify((b as Record<string, unknown>)[k] ?? "padrão");
    if (va !== vb)
      out.push(`${ROTULO_CAMPO[k] ?? k}: ${va.replace(/"/g, "")} → ${vb.replace(/"/g, "")}`);
  }
  return out;
}

export const ROTULO_CAMPO: Record<string, string> = {
  passoMaxPct: "Passo normal (%)",
  baixarPoucoPct: "Baixar pouco (%)",
  baixarMedioPp: "Degrau médio (p.p.)",
  baixarMedioCarros: "Degrau médio (carros)",
  baixarMedioPct: "Degrau médio (%)",
  baixarFortePp: "Degrau forte (p.p.)",
  baixarForteCarros: "Degrau forte (carros)",
  baixarFortePct: "Degrau forte (%)",
  travaAtrasoPp: "Soltar travas (p.p.)",
  pickupMuitoAtras: "Pickup muito atrás",
  subirFortePp: "Subir forte (p.p.)",
  subirForteCarros: "Subir forte (carros)",
  subirFortePct: "Subir forte (%)",
  minMudancaPct: "Mudança mínima (%)",
  pisos: "Pisos por categoria",
};

/** Versão da regra gravada no registro: a do código, mais uma marca curta quando há regras editadas. */
export function versaoRegras(regras: RegrasPrecificacao | null | undefined): string {
  const r = regras ?? {};
  const chaves = Object.keys(r)
    .filter((k) => !k.startsWith("_"))
    .sort();
  if (!chaves.length) return RULE_VERSION;
  const txt = JSON.stringify(r, chaves);
  let h = 0;
  for (let i = 0; i < txt.length; i++) h = (h * 31 + txt.charCodeAt(i)) >>> 0;
  return `${RULE_VERSION}+r${h.toString(36).slice(0, 6)}`;
}
