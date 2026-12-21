-- Respostas da pesquisa ao cliente (o n8n manda para /api/public/webhooks/pesquisa-resposta).
-- Cruza com o Comercial pelo telefone (phone8) e pelo atendimento/oportunidade do ClickMassa.
CREATE TABLE IF NOT EXISTS public.pesquisa_respostas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recebido_em timestamptz NOT NULL DEFAULT now(),
  tipo text,                 -- comercial | sucesso_cliente | outro (o n8n diz qual pesquisa)
  nota int CHECK (nota BETWEEN 0 AND 10),
  comentario text,
  phone8 text,
  ticket_id text,
  opportunity_id text,
  vendedor text,
  payload jsonb
);
CREATE INDEX IF NOT EXISTS pesquisa_respostas_phone8 ON public.pesquisa_respostas (phone8);
CREATE INDEX IF NOT EXISTS pesquisa_respostas_data ON public.pesquisa_respostas (recebido_em DESC);
ALTER TABLE public.pesquisa_respostas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pesquisa_respostas FROM anon, authenticated;
GRANT SELECT ON public.pesquisa_respostas TO authenticated;
GRANT ALL ON public.pesquisa_respostas TO service_role;
DROP POLICY IF EXISTS "pesquisa le" ON public.pesquisa_respostas;
CREATE POLICY "pesquisa le" ON public.pesquisa_respostas FOR SELECT TO authenticated
  USING (public.pode_ver_comercial());
