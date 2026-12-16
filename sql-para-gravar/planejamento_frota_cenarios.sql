-- Cenários salvos da tela Planejamento de Frota (/planejamento-frota). Mesmo acesso que a Precificação.
-- `dados` guarda a simulação inteira (carros a mais e mês de entrada por categoria, premissas de custo e preço) como a tela monta.
CREATE TABLE IF NOT EXISTS public.planejamento_frota_cenarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (length(trim(nome)) > 0),
  dados jsonb NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  user_email text DEFAULT lower(auth.jwt() ->> 'email')
);

ALTER TABLE public.planejamento_frota_cenarios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planejamento_frota_cenarios FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.planejamento_frota_cenarios TO authenticated;
GRANT ALL ON public.planejamento_frota_cenarios TO service_role;

DROP POLICY IF EXISTS "planejamento frota le" ON public.planejamento_frota_cenarios;
CREATE POLICY "planejamento frota le" ON public.planejamento_frota_cenarios FOR SELECT TO authenticated
  USING (public.pode_ver_precificacao());
DROP POLICY IF EXISTS "planejamento frota grava" ON public.planejamento_frota_cenarios;
CREATE POLICY "planejamento frota grava" ON public.planejamento_frota_cenarios FOR INSERT TO authenticated
  WITH CHECK (public.pode_ver_precificacao() AND (user_email IS NULL OR user_email = lower(auth.jwt() ->> 'email')));
DROP POLICY IF EXISTS "planejamento frota apaga" ON public.planejamento_frota_cenarios;
CREATE POLICY "planejamento frota apaga" ON public.planejamento_frota_cenarios FOR DELETE TO authenticated
  USING (public.pode_ver_precificacao());
