-- Precificação vira módulo marcável em Configurações ("precificacao" em user_access.modules).
-- Antes as RLS das tabelas pricing_* liam só o e-mail marketing@orlandorentcar.com; agora chamam
-- public.pode_ver_precificacao(): o e-mail do estudo OU quem tem o módulo marcado (o Admin não entra sozinho).

BEGIN;

ALTER TABLE public.user_access DROP CONSTRAINT user_access_modules_validos;
ALTER TABLE public.user_access ADD CONSTRAINT user_access_modules_validos CHECK (
  modules <@ ARRAY['dashboard','comercial','comercial-operacional','comissoes','fila-leads',
                   'frota','kb-comercial','kb-cs','precificacao']::text[]
);

CREATE OR REPLACE FUNCTION public.pode_ver_precificacao()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', '')) = 'marketing@orlandorentcar.com'
      OR EXISTS (
        SELECT 1 FROM public.user_access
        WHERE user_id = auth.uid() AND 'precificacao' = ANY (modules)
      );
$$;
REVOKE ALL ON FUNCTION public.pode_ver_precificacao() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.pode_ver_precificacao() TO authenticated;

ALTER POLICY "pricing study email read" ON public.pricing_study_report USING (public.pode_ver_precificacao());
ALTER POLICY "pricing forecast email read" ON public.pricing_occupancy_forecast USING (public.pode_ver_precificacao());
ALTER POLICY "pricing pace email read" ON public.pricing_occupancy_pace USING (public.pode_ver_precificacao());
ALTER POLICY "competitors email read" ON public.competitors USING (public.pode_ver_precificacao());
ALTER POLICY "competitor map email read" ON public.competitor_category_map USING (public.pode_ver_precificacao());
ALTER POLICY "competitor snapshots email read" ON public.competitor_price_snapshots USING (public.pode_ver_precificacao());
ALTER POLICY "our rate snapshots email read" ON public.our_rate_snapshots USING (public.pode_ver_precificacao());
ALTER POLICY "pricing decisions email read" ON public.pricing_decisions USING (public.pode_ver_precificacao());
ALTER POLICY "pricing decisions email insert" ON public.pricing_decisions WITH CHECK (
  public.pode_ver_precificacao()
  AND user_id = auth.uid()
  AND user_email = lower(auth.jwt() ->> 'email')
);
ALTER POLICY "pricing pattern email all" ON public.pricing_pattern_settings
  USING (public.pode_ver_precificacao()) WITH CHECK (public.pode_ver_precificacao());
ALTER POLICY "ntto chegadas pricing read" ON public.ntto_chegadas USING (public.pode_ver_precificacao());
ALTER POLICY "promocoes aereas pricing read" ON public.promocoes_aereas USING (public.pode_ver_precificacao());
ALTER POLICY "promocoes aereas datas pricing read" ON public.promocoes_aereas_datas USING (public.pode_ver_precificacao());

COMMIT;
