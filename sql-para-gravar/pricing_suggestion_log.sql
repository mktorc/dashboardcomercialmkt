-- Registro diário das sugestões da Fila de decisões (aba Prioridades), para a aba Resultados medir o que aconteceu depois.
-- Gravado pelo navegador de quem abre a Prioridades, uma vez por dia: só as datas em "Decidir hoje" (Baixar, Subir ou
-- Revisar canais, na janela Agora/Última chance), com a configuração padrão. Nada aqui altera tarifa.
-- Imutável: sem UPDATE nem DELETE. Uma linha por dia × data de retirada × categoria (a primeira do dia vale).
CREATE TABLE IF NOT EXISTS public.pricing_suggestion_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  logged_at timestamptz NOT NULL DEFAULT now(),
  -- Data-base da análise (hoje no relatório de ocupação) em que a sugestão foi feita.
  snapshot_date date NOT NULL,
  pickup_date date NOT NULL,
  category text NOT NULL,
  lead_days integer NOT NULL,
  action text NOT NULL,
  action_group text NOT NULL CHECK (action_group IN ('baixar', 'subir', 'acao-comercial')),
  capture_window text CHECK (capture_window IN ('agora', 'ultima')),
  confidence text CHECK (confidence IN ('alta', 'media', 'baixa')),
  urgency text,
  gap_pp numeric,
  gap_cars integer,
  current_rate numeric,
  rate_source text,
  -- Quando a tarifa registrada foi lida: leitura velha não serve de "antes" (uma mudança anterior à sugestão pareceria seguida).
  rate_collected_at timestamptz,
  suggested_min numeric,
  suggested_max numeric,
  market_pct numeric,
  rule_version text NOT NULL,
  user_email text DEFAULT lower(auth.jwt() ->> 'email'),
  UNIQUE (snapshot_date, pickup_date, category)
);

CREATE INDEX IF NOT EXISTS pricing_suggestion_log_snapshot_idx
  ON public.pricing_suggestion_log (snapshot_date DESC);

ALTER TABLE public.pricing_suggestion_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pricing_suggestion_log FROM anon, authenticated;
GRANT SELECT, INSERT ON public.pricing_suggestion_log TO authenticated;
GRANT ALL ON public.pricing_suggestion_log TO service_role;

DROP POLICY IF EXISTS "pricing suggestion log read" ON public.pricing_suggestion_log;
CREATE POLICY "pricing suggestion log read" ON public.pricing_suggestion_log FOR SELECT TO authenticated
  USING (public.pode_ver_precificacao());

DROP POLICY IF EXISTS "pricing suggestion log insert" ON public.pricing_suggestion_log;
CREATE POLICY "pricing suggestion log insert" ON public.pricing_suggestion_log FOR INSERT TO authenticated
  WITH CHECK (
    public.pode_ver_precificacao()
    AND (user_email IS NULL OR user_email = lower(auth.jwt() ->> 'email'))
  );
