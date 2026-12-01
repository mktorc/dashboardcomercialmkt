-- Fila de Leads: registro de toda chamada a /api/fila/proximo (sucesso, erro, chave inválida, teste).
-- Motivo (01/12/2026): leads novos foram transferidos sem passar pela fila e não havia como saber
-- se a IA chamou e falhou (tempo esgotado, erro) ou se não chamou. Só o servidor grava (service role).
CREATE TABLE IF NOT EXISTS public.fila_chamadas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  teste boolean NOT NULL DEFAULT false,
  http_status integer NOT NULL,
  resultado text NOT NULL,          -- distribuido | sem_vendedor | chave_invalida | tempo_esgotado | erro | teste
  vendedor_nome text,
  vendedor_cm_user_id integer,
  nome_lead text,
  telefone text,
  duracao_ms integer,
  erro text,
  user_agent text
);
CREATE INDEX IF NOT EXISTS fila_chamadas_created_at_idx ON public.fila_chamadas (created_at DESC);
ALTER TABLE public.fila_chamadas ENABLE ROW LEVEL SECURITY;
