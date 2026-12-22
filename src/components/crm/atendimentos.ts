import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { db, ok } from "./dados";

export type Atendimento = {
  ticket_id: string;
  fechado_em: string;
  telefone: string | null;
  contato_id: string | null;
  nome: string | null;
  agente: string | null;
  canal: string | null;
  departamento: string | null;
  motivo: string | null;
  mensagens: number;
  ultima: string | null;
  ultima_de_nos: boolean;
  backup: boolean;
  total: number;
};

export type FiltroAtend = {
  de?: string | null;
  ate?: string | null;
  busca?: string;
  agente?: string | null;
  canal?: string | null;
  limite: number;
  offset: number;
};

/** Atendimentos finalizados (RPC crm_v2_atendimentos, sql-para-gravar/crm_atendimentos.sql). */
export function useAtendimentos(f: FiltroAtend) {
  return useQuery({
    queryKey: ["crm", "atendimentos", f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const l = ok(
        await db.rpc("crm_v2_atendimentos", {
          p_de: f.de || null,
          p_ate: f.ate || null,
          p_busca: f.busca?.trim() || null,
          p_agente: f.agente || null,
          p_canal: f.canal || null,
          p_limite: f.limite,
          p_offset: f.offset,
        }),
      ) as Atendimento[];
      return { linhas: l, total: Number(l[0]?.total ?? 0) };
    },
  });
}

export function useFiltrosAtend() {
  return useQuery({
    queryKey: ["crm", "atendimentos-filtros"],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const r = ok(await db.rpc("crm_v2_atendimentos_filtros")) as {
        agentes: string[];
        canais: string[];
      };
      return { agentes: [...r.agentes].sort(), canais: [...r.canais].sort() };
    },
  });
}

/** AAAA-MM-DD do dia local, `dias` atrás. */
export const diaIso = (dias = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const quando = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
};
