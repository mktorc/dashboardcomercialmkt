-- Gestão de Frota: regras editáveis do upgrade, diária média por categoria e registro do "Aplicar no HQ".
-- 1) fleet_settings: uma linha (id = 1) com as regras em JSON (lidas/gravadas pela tela).
-- 2) frota_diarias(): diária média por categoria das reservas confirmadas dos últimos 30 dias
--    (SECURITY DEFINER: quem tem só o módulo Frota não lê a tabela reservations inteira).
-- 3) fleet_hq_log: cada "Aplicar no HQ" (quem, quando, o que, o que o HQ respondeu).
-- Pode rodar mais de uma vez.

BEGIN;

-- 1) Regras ----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fleet_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  regras jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
INSERT INTO public.fleet_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

GRANT SELECT, UPDATE ON public.fleet_settings TO authenticated;
GRANT ALL ON public.fleet_settings TO service_role;
ALTER TABLE public.fleet_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "frota le regras" ON public.fleet_settings;
CREATE POLICY "frota le regras" ON public.fleet_settings FOR SELECT TO authenticated
  USING ((SELECT public.has_frota_access((SELECT auth.uid()))));
DROP POLICY IF EXISTS "frota edita regras" ON public.fleet_settings;
CREATE POLICY "frota edita regras" ON public.fleet_settings FOR UPDATE TO authenticated
  USING ((SELECT public.has_frota_access((SELECT auth.uid()))))
  WITH CHECK ((SELECT public.has_frota_access((SELECT auth.uid()))));

-- 2) Diária média por categoria --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.frota_diarias()
RETURNS TABLE (car_category text, diaria numeric, reservas integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.car_category,
         round(avg(r.total_amount / r.rental_days), 2) AS diaria,
         count(*)::integer AS reservas
  FROM public.reservations r
  WHERE public.has_frota_access(auth.uid())
    AND r.status = 'confirmed'
    AND r.car_category IS NOT NULL
    AND r.total_amount > 0
    AND r.rental_days > 0
    AND r.pick_up_at >= now() - interval '30 days'
    AND r.pick_up_at <= now()
  GROUP BY r.car_category
$$;
REVOKE ALL ON FUNCTION public.frota_diarias() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.frota_diarias() TO authenticated, service_role;

-- 3) Registro do "Aplicar no HQ" -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fleet_hq_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  user_id uuid DEFAULT auth.uid(),
  user_email text,
  reservation_id text NOT NULL,
  vehicle_id integer NOT NULL,
  upgrade_class_id integer,
  ok boolean NOT NULL,
  partial boolean NOT NULL DEFAULT false,
  message text NOT NULL,
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS fleet_hq_log_at ON public.fleet_hq_log (at DESC);
CREATE INDEX IF NOT EXISTS fleet_hq_log_partial ON public.fleet_hq_log (reservation_id)
  WHERE partial AND resolved_at IS NULL;

GRANT SELECT, INSERT ON public.fleet_hq_log TO authenticated;
GRANT UPDATE (resolved_at) ON public.fleet_hq_log TO authenticated;
GRANT ALL ON public.fleet_hq_log TO service_role;
ALTER TABLE public.fleet_hq_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "frota le log hq" ON public.fleet_hq_log;
CREATE POLICY "frota le log hq" ON public.fleet_hq_log FOR SELECT TO authenticated
  USING ((SELECT public.has_frota_access((SELECT auth.uid()))));
DROP POLICY IF EXISTS "frota grava log hq" ON public.fleet_hq_log;
CREATE POLICY "frota grava log hq" ON public.fleet_hq_log FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_frota_access((SELECT auth.uid()))) AND user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "frota resolve log hq" ON public.fleet_hq_log;
CREATE POLICY "frota resolve log hq" ON public.fleet_hq_log FOR UPDATE TO authenticated
  USING ((SELECT public.has_frota_access((SELECT auth.uid()))))
  WITH CHECK ((SELECT public.has_frota_access((SELECT auth.uid()))));

COMMIT;
