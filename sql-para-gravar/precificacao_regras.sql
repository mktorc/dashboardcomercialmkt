-- Precificação: regras editáveis da decisão (degraus, mínimos, pisos por categoria).
-- Uma linha (id = 1) com as regras em JSON, lidas por todas as abas e pelo registro diário,
-- e o histórico de cada mudança (pricing_settings_log).
-- Campos ausentes usam o padrão do código. Pode rodar mais de uma vez.

BEGIN;

CREATE TABLE IF NOT EXISTS public.pricing_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  regras jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
INSERT INTO public.pricing_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON public.pricing_settings TO authenticated;
GRANT ALL ON public.pricing_settings TO service_role;
ALTER TABLE public.pricing_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "precificacao le regras" ON public.pricing_settings;
CREATE POLICY "precificacao le regras" ON public.pricing_settings FOR SELECT TO authenticated
  USING ((SELECT public.pode_ver_precificacao()));
DROP POLICY IF EXISTS "precificacao edita regras" ON public.pricing_settings;
CREATE POLICY "precificacao edita regras" ON public.pricing_settings FOR UPDATE TO authenticated
  USING ((SELECT public.pode_ver_precificacao()))
  WITH CHECK ((SELECT public.pode_ver_precificacao()));
DROP POLICY IF EXISTS "precificacao cria regras" ON public.pricing_settings;
CREATE POLICY "precificacao cria regras" ON public.pricing_settings FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.pode_ver_precificacao()));

-- Histórico: cada vez que as regras são salvas (antes, depois, motivo e quem).
CREATE TABLE IF NOT EXISTS public.pricing_settings_log (
  id bigserial PRIMARY KEY,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid DEFAULT auth.uid(),
  changed_by_email text,
  antes jsonb NOT NULL DEFAULT '{}'::jsonb,
  depois jsonb NOT NULL DEFAULT '{}'::jsonb,
  motivo text
);
GRANT SELECT, INSERT ON public.pricing_settings_log TO authenticated;
GRANT USAGE ON SEQUENCE public.pricing_settings_log_id_seq TO authenticated;
GRANT ALL ON public.pricing_settings_log TO service_role;
ALTER TABLE public.pricing_settings_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "precificacao le historico" ON public.pricing_settings_log;
CREATE POLICY "precificacao le historico" ON public.pricing_settings_log FOR SELECT TO authenticated
  USING ((SELECT public.pode_ver_precificacao()));
DROP POLICY IF EXISTS "precificacao grava historico" ON public.pricing_settings_log;
CREATE POLICY "precificacao grava historico" ON public.pricing_settings_log FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.pode_ver_precificacao()));

COMMIT;
