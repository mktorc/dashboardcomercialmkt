-- Histórico de conversas do ClickMassa (webhook "atendimento finalizado" com histórico da conversa).
-- Uma linha por ticket; payload guarda o JSON inteiro (formato ainda não documentado pelo ClickMassa).
-- Só o servidor (service_role) lê e grava: conversa de cliente é dado pessoal.
CREATE TABLE IF NOT EXISTS public.crm_conversas (
  ticket_id text PRIMARY KEY,
  contact_id text,
  vendedor text,
  payload jsonb NOT NULL,
  recebido_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.crm_conversas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_conversas FROM anon, authenticated;
GRANT ALL ON public.crm_conversas TO service_role;
