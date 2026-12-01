-- Fila de Leads: SIMULAÇÃO de atribuição dos atendimentos pendentes (sem dono) do ClickMassa.
-- A rotina (scripts/sync/fila-atribuicao.ts) só LÊ o ClickMassa e grava aqui quem a fila escolheria
-- para cada atendimento pendente, e depois quem o ClickMassa realmente entregou (autodistribuição).
-- Serve para conferir a regra por 1-2 dias antes de desligar a autodistribuição (01/12/2026).
CREATE TABLE IF NOT EXISTS public.fila_simulacao (
  ticket_id bigint PRIMARY KEY,
  contact_id integer NOT NULL,
  nome text,
  telefone text,
  criado_em timestamptz NOT NULL,          -- quando o atendimento abriu no ClickMassa
  visto_em timestamptz NOT NULL DEFAULT now(),
  sugerido_cm_user_id integer,             -- quem a fila escolheria (null = ninguém disponível)
  sugerido_nome text,
  sugerido_motivo text,                    -- normal | fora_expediente | sem_vendedor
  dono_cm_user_id integer,                 -- quem o ClickMassa entregou de fato
  dono_nome text,
  dono_em timestamptz,                     -- quando a rotina viu o dono pela primeira vez
  espera_min integer,                      -- minutos entre abrir e ter dono
  sinais jsonb                             -- campos do bot para calibrar o filtro
);
CREATE INDEX IF NOT EXISTS fila_simulacao_visto_idx ON public.fila_simulacao (visto_em DESC);
ALTER TABLE public.fila_simulacao ENABLE ROW LEVEL SECURITY;
