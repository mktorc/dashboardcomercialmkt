// CRM próprio (tabelas crm_v2_*, sql-para-gravar/crm_proprio.sql): regras puras das telas.

export type StatusOport = "open" | "won" | "lost";
export type Prioridade = "baixa" | "media" | "alta";

export type Etapa = { id: number; funil_id: number; nome: string; ordem: number };
export type Funil = { id: number; nome: string; ordem: number };

export type Oportunidade = {
  id: string;
  titulo: string;
  etapa_id: number;
  valor: number;
  responsavel: string | null;
  previsao: string | null;
  descricao: string | null;
  status: StatusOport;
  etapa_desde: string;
  criado_em: string;
  clickmassa_id: string | null;
  contato_id: string | null;
  contato: { nome: string | null; telefone: string | null } | null;
};

export type Tarefa = {
  id: string;
  titulo: string;
  tipo: string | null;
  prioridade: Prioridade;
  priorizada: boolean;
  vence_em: string | null;
  concluida: boolean;
  responsavel: string | null;
  oportunidade_id: string | null;
  contato_id: string | null;
  oportunidade?: { titulo: string } | null;
};

const DIA = 86_400_000;

/** Dias inteiros desde `iso` (0 no mesmo dia). */
export const diasDesde = (iso: string, agora = new Date()) =>
  Math.max(0, Math.floor((agora.getTime() - new Date(iso).getTime()) / DIA));

export type GrupoTarefa = "priorizadas" | "atrasadas" | "hoje" | "proximas" | "sem_data";
export const GRUPOS: { id: GrupoTarefa; rotulo: string }[] = [
  { id: "priorizadas", rotulo: "Priorizadas" },
  { id: "atrasadas", rotulo: "Atrasadas" },
  { id: "hoje", rotulo: "Hoje" },
  { id: "proximas", rotulo: "Próximas" },
  { id: "sem_data", rotulo: "Sem data" },
];

/** Grupo da tarefa aberta na lista: priorizada vence tudo; depois prazo (dia local do navegador). */
export function grupoTarefa(t: Pick<Tarefa, "priorizada" | "vence_em">, agora = new Date()) {
  if (t.priorizada) return "priorizadas";
  if (!t.vence_em) return "sem_data";
  const v = new Date(t.vence_em);
  if (v < agora) return "atrasadas";
  return v.toDateString() === agora.toDateString() ? "hoje" : "proximas";
}

/** Agrupa e ordena por prazo (sem data por último). */
export function agruparTarefas<T extends Pick<Tarefa, "priorizada" | "vence_em">>(
  lista: T[],
  agora = new Date(),
) {
  const g: Record<GrupoTarefa, T[]> = {
    priorizadas: [],
    atrasadas: [],
    hoje: [],
    proximas: [],
    sem_data: [],
  };
  for (const t of lista) g[grupoTarefa(t, agora)].push(t);
  const k = (t: T) => (t.vence_em ? new Date(t.vence_em).getTime() : Infinity);
  for (const l of Object.values(g)) l.sort((a, b) => k(a) - k(b));
  return g;
}

/** Contagem de tarefas abertas por card: pendentes e atrasadas (badges do kanban). */
export function tarefasPorCard(
  lista: Pick<Tarefa, "oportunidade_id" | "vence_em">[],
  agora = new Date(),
) {
  const m = new Map<string, { pendentes: number; atrasadas: number }>();
  for (const t of lista) {
    if (!t.oportunidade_id) continue;
    const c = m.get(t.oportunidade_id) ?? { pendentes: 0, atrasadas: 0 };
    c.pendentes++;
    if (t.vence_em && new Date(t.vence_em) < agora) c.atrasadas++;
    m.set(t.oportunidade_id, c);
  }
  return m;
}

/** Cards abertos por etapa, com quantidade e soma (cabeçalho das colunas). Mais recentes primeiro. */
export function colunas<O extends Pick<Oportunidade, "etapa_id" | "valor" | "criado_em">>(
  etapas: Etapa[],
  cards: O[],
) {
  return [...etapas]
    .sort((a, b) => a.ordem - b.ordem)
    .map((e) => {
      const lista = cards
        .filter((c) => c.etapa_id === e.id)
        .sort((a, b) => b.criado_em.localeCompare(a.criado_em));
      return {
        etapa: e,
        cards: lista,
        total: lista.reduce((s, c) => s + (Number(c.valor) || 0), 0),
      };
    });
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const fmtValor = (v: number) => usd.format(v || 0);
export const fmtData = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

/** Texto de busca: sem acento e minúsculo. */
export const norm = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Tira da busca o que quebra o filtro .or() do PostgREST. */
export const limparBusca = (s: string) => s.replace(/[,()*%\\]/g, " ").trim();
