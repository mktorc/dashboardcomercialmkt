-- Fila de Leads (28/12/2026): registro de quem liga/desliga a chave e aviso no celular quando
-- chega lead e não há ninguém recebendo. Só o servidor (service_role) lê e grava.
CREATE TABLE IF NOT EXISTS public.fila_pausas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criado_em timestamptz NOT NULL DEFAULT now(),
  vendedor_id integer NOT NULL,
  vendedor_nome text NOT NULL,
  acao text NOT NULL CHECK (acao IN ('ligou', 'desligou')),
  por_user_id uuid,
  por_email text,
  volta_em timestamptz,        -- até quando a pausa vale (null = sem pausa com hora marcada)
  recebendo_depois integer     -- quantos ficaram na fila depois da mudança (0 = ficou vazia)
);
CREATE INDEX IF NOT EXISTS fila_pausas_criado_idx ON public.fila_pausas (criado_em DESC);
ALTER TABLE public.fila_pausas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fila_pausas FROM anon, authenticated;
GRANT ALL ON public.fila_pausas TO service_role;

-- Aparelhos que recebem o aviso da fila (separado das notificações do Controle de Reservas).
CREATE TABLE IF NOT EXISTS public.fila_alerta_aparelhos (
  endpoint text PRIMARY KEY,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_id uuid NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.fila_alerta_aparelhos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fila_alerta_aparelhos FROM anon, authenticated;
GRANT ALL ON public.fila_alerta_aparelhos TO service_role;

-- Último aviso enviado (no máximo um a cada 30 min).
ALTER TABLE public.fila_atribuicao_config ADD COLUMN IF NOT EXISTS alerta_em timestamptz;
