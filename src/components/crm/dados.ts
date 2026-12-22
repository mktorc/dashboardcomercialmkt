import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";
import type { Etapa, Funil, Oportunidade, Tarefa } from "@/lib/crm";

// Tabelas crm_v2_* (sql-para-gravar/crm_proprio.sql) ainda não estão em types.ts.
export const db = typedClient as unknown as SupabaseClient;

export const CAMPOS_CARD =
  "id,titulo,etapa_id,valor,responsavel,previsao,descricao,status,etapa_desde,criado_em,clickmassa_id,contato_id,contato:crm_v2_contatos(nome,telefone)";
export const CAMPOS_TAREFA =
  "id,titulo,tipo,prioridade,priorizada,vence_em,concluida,responsavel,oportunidade_id,contato_id,oportunidade:crm_v2_oportunidades(titulo)";

export function ok<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw r.error instanceof Error ? r.error : new Error(JSON.stringify(r.error));
  return r.data as T;
}

export function useEstrutura() {
  return useQuery({
    queryKey: ["crm", "estrutura"],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const [f, e] = await Promise.all([
        db.from("crm_v2_funis").select("id,nome,ordem").order("ordem"),
        db.from("crm_v2_etapas").select("id,funil_id,nome,ordem").order("ordem"),
      ]);
      return { funis: ok(f) as Funil[], etapas: ok(e) as Etapa[] };
    },
  });
}

/** Tarefas abertas (≈3,4 mil): alimentam a aba Tarefas e os contadores dos cards. */
export function useTarefasAbertas() {
  return useQuery({
    queryKey: ["crm", "tarefas-abertas"],
    queryFn: async () => {
      const r = await fetchAll((a, b) =>
        db
          .from("crm_v2_tarefas")
          .select(CAMPOS_TAREFA)
          .eq("concluida", false)
          .order("id")
          .range(a, b),
      );
      if (r.error) throw r.error;
      return r.data as Tarefa[];
    },
  });
}

export function useCardsAbertos(etapaIds: number[]) {
  return useQuery({
    queryKey: ["crm", "cards", etapaIds],
    enabled: etapaIds.length > 0,
    queryFn: async () => {
      const r = await fetchAll((a, b) =>
        db
          .from("crm_v2_oportunidades")
          .select(CAMPOS_CARD)
          .in("etapa_id", etapaIds)
          .eq("status", "open")
          .order("id")
          .range(a, b),
      );
      if (r.error) throw r.error;
      return r.data as Oportunidade[];
    },
  });
}

export type Cadastro = {
  id: string;
  tipo: string;
  nome: string;
  texto: string | null;
  cor: string | null;
  ativo: boolean;
  ordem: number;
  extra: Record<string, unknown>;
  clickmassa_id: string | null;
};

export function useCadastros(tipo: string) {
  return useQuery({
    queryKey: ["crm", "cadastros", tipo],
    queryFn: async () =>
      ok(
        await db
          .from("crm_v2_cadastros")
          .select("id,tipo,nome,texto,cor,ativo,ordem,extra,clickmassa_id")
          .eq("tipo", tipo)
          .order("ordem")
          .order("nome")
          .limit(2000),
      ) as Cadastro[],
  });
}
