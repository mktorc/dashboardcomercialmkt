-- Tempo de primeira resposta de cada atendimento (ticket) do ClickMassa: da 1ª mensagem do cliente
-- até a 1ª mensagem de um vendedor depois dela. Gravado de hora em hora pelo GitHub Actions
-- (scripts/sync/clickmassa.ts primeira-resposta), lendo as mensagens dos tickets das últimas 48 h.
-- Usado no Comercial Gerencial (coluna "1ª resposta" e aviso acima de 15 min). Pode rodar mais de uma vez.
CREATE TABLE IF NOT EXISTS public.crm_primeira_resposta (
  ticket_id bigint PRIMARY KEY,
  contact_id bigint,
  -- Vendedor que respondeu (null enquanto ninguém respondeu).
  user_id integer,
  seller_name text,
  ticket_created_at timestamptz,
  cliente_at timestamptz NOT NULL,
  resposta_at timestamptz,
  segundos integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_primeira_resposta_cliente_idx ON public.crm_primeira_resposta (cliente_at);

ALTER TABLE public.crm_primeira_resposta ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "leitura autenticada" ON public.crm_primeira_resposta;
CREATE POLICY "leitura autenticada" ON public.crm_primeira_resposta
  FOR SELECT TO authenticated USING (true);
