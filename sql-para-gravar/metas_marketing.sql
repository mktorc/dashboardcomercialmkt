-- Metas mensais do Marketing (Meta + Google, só mídia): retorno por US$ 1 e custo por reserva.
CREATE TABLE IF NOT EXISTS public.marketing_goals (
  month text PRIMARY KEY CHECK (month ~ '^\d{4}-\d{2}$'),
  roas numeric CHECK (roas > 0),
  cac numeric CHECK (cac > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.marketing_goals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketing_goals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_goals TO authenticated;
GRANT ALL ON public.marketing_goals TO service_role;

-- Mesmas regras de marketing_team_costs: lê quem vê o dashboard, grava só o superadmin.
DROP POLICY IF EXISTS "role read marketing goals" ON public.marketing_goals;
CREATE POLICY "role read marketing goals" ON public.marketing_goals FOR SELECT TO authenticated
  USING ((SELECT public.has_any_role((SELECT auth.uid()), ARRAY['superadmin','comercial','marketing']::public.app_role[])));
DROP POLICY IF EXISTS "superadmin write marketing goals" ON public.marketing_goals;
CREATE POLICY "superadmin write marketing goals" ON public.marketing_goals FOR ALL TO authenticated
  USING ((SELECT public.has_any_role((SELECT auth.uid()), ARRAY['superadmin']::public.app_role[])))
  WITH CHECK ((SELECT public.has_any_role((SELECT auth.uid()), ARRAY['superadmin']::public.app_role[])));
NOTIFY pgrst, 'reload schema';
