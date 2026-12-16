-- Custos da frota por categoria e orçamento do Planejamento de Frota (aba Decisão). Uma linha só (id = 1), editada pela tela.
-- dados = { orcamento: number|null, custos: { [categoria]: { preco, custoMes, revendaPct, anosUso, desvalUsadoPct } } }
CREATE TABLE IF NOT EXISTS public.planejamento_frota_premissas (
  id int PRIMARY KEY CHECK (id = 1),
  dados jsonb NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por text DEFAULT lower(auth.jwt() ->> 'email')
);
ALTER TABLE public.planejamento_frota_premissas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planejamento_frota_premissas FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.planejamento_frota_premissas TO authenticated;
GRANT ALL ON public.planejamento_frota_premissas TO service_role;
DROP POLICY IF EXISTS "planejamento premissas le" ON public.planejamento_frota_premissas;
CREATE POLICY "planejamento premissas le" ON public.planejamento_frota_premissas FOR SELECT TO authenticated
  USING (public.pode_ver_precificacao());
DROP POLICY IF EXISTS "planejamento premissas grava" ON public.planejamento_frota_premissas;
CREATE POLICY "planejamento premissas grava" ON public.planejamento_frota_premissas FOR INSERT TO authenticated
  WITH CHECK (public.pode_ver_precificacao());
DROP POLICY IF EXISTS "planejamento premissas altera" ON public.planejamento_frota_premissas;
CREATE POLICY "planejamento premissas altera" ON public.planejamento_frota_premissas FOR UPDATE TO authenticated
  USING (public.pode_ver_precificacao()) WITH CHECK (public.pode_ver_precificacao());
