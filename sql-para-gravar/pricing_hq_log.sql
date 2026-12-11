-- Registro do "Aplicar no HQ" da Precificação (Fila de decisões): quem mudou a tarifa, de qual categoria, em que datas,
-- de quanto para quanto e o que o HQ respondeu. Gravado pelo servidor (service role) depois de cada aplicação.
-- Sem esta tabela o botão funciona do mesmo jeito; só não fica o histórico.
BEGIN;

CREATE TABLE IF NOT EXISTS public.pricing_hq_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  user_id uuid,
  user_email text,
  category text NOT NULL,
  -- [{date, atual, novo}] pedidos no painel
  requested jsonb NOT NULL,
  -- [{date, de, para}] alterados no HQ
  applied jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- [{date, motivo}] que ficaram de fora
  failed jsonb NOT NULL DEFAULT '[]'::jsonb,
  ok boolean NOT NULL,
  message text NOT NULL
);
CREATE INDEX IF NOT EXISTS pricing_hq_log_at ON public.pricing_hq_log (at DESC);

ALTER TABLE public.pricing_hq_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pricing_hq_log FROM anon, authenticated;
GRANT SELECT ON public.pricing_hq_log TO authenticated;
GRANT ALL ON public.pricing_hq_log TO service_role;

-- Leitura: quem tem o módulo Precificação.
DROP POLICY IF EXISTS "precificacao le log hq" ON public.pricing_hq_log;
CREATE POLICY "precificacao le log hq" ON public.pricing_hq_log FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.user_access ua
    WHERE ua.user_id = (SELECT auth.uid()) AND 'precificacao' = ANY (ua.modules)
  ));

COMMIT;
