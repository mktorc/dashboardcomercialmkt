-- Fila de Leads: escala de PLANTÃO fora do expediente.
-- Quando ninguém está recebendo pelo horário normal, o lead vai em rodízio para quem está de plantão
-- naquele momento (escala semanal ou data especial, ex.: feriado). Sem plantão cadastrado para o
-- momento, vale a regra antiga: quem tem "Recebe fora do expediente" marcado.
-- Faixa com fim <= início atravessa a meia-noite (ex.: 22:30 → 08:00). Fuso America/Sao_Paulo.
-- Data especial vale sozinha naquele dia: se alguma faixa da data cobre o momento, a semanal é ignorada.
-- Pode rodar mais de uma vez.

CREATE TABLE IF NOT EXISTS public.fila_plantoes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vendedor_id integer NOT NULL REFERENCES public.vendedores(id) ON DELETE CASCADE,
  dia smallint CHECK (dia BETWEEN 0 AND 6),   -- 0 = domingo … 6 = sábado (escala semanal)
  data date,                                   -- data especial (feriado, folga coletiva)
  ini time NOT NULL,
  fim time NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CHECK ((dia IS NULL) <> (data IS NULL)),
  CHECK (ini <> fim)
);
CREATE INDEX IF NOT EXISTS fila_plantoes_dia_idx ON public.fila_plantoes (dia);
CREATE INDEX IF NOT EXISTS fila_plantoes_data_idx ON public.fila_plantoes (data);
ALTER TABLE public.fila_plantoes ENABLE ROW LEVEL SECURITY;

-- Vendedores (id) de plantão no momento, sem pausa vigente.
CREATE OR REPLACE FUNCTION public.fila_plantao_ids(p_agora timestamptz DEFAULT now())
RETURNS SETOF integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH agora AS (
    SELECT (p_agora AT TIME ZONE 'America/Sao_Paulo') AS l
  ), a AS (
    SELECT l::date AS hoje, (l::date - 1) AS ontem, extract(dow FROM l)::int AS dow, l::time AS t FROM agora
  ), casam AS (
    SELECT p.vendedor_id, (p.data IS NOT NULL) AS especial
    FROM public.fila_plantoes p, a
    WHERE
      -- faixa dentro do mesmo dia
      (p.ini < p.fim AND a.t >= p.ini AND a.t < p.fim
        AND (p.dia = a.dow OR p.data = a.hoje))
      -- faixa que atravessa a meia-noite: parte da noite (começou hoje) …
      OR (p.ini > p.fim AND a.t >= p.ini AND (p.dia = a.dow OR p.data = a.hoje))
      -- … e parte da madrugada (começou ontem)
      OR (p.ini > p.fim AND a.t < p.fim AND (p.dia = (a.dow + 6) % 7 OR p.data = a.ontem))
  ), escolhidos AS (
    SELECT vendedor_id FROM casam
    WHERE especial OR NOT EXISTS (SELECT 1 FROM casam WHERE especial)
  )
  SELECT DISTINCT v.id FROM public.vendedores v JOIN escolhidos e ON e.vendedor_id = v.id
  WHERE v.pausado_ate IS NULL OR v.pausado_ate <= p_agora;
$$;

-- Quem cobre quando ninguém está no horário: plantão do momento; sem plantão, "Recebe fora do expediente".
CREATE OR REPLACE FUNCTION public.fila_cobertura_ids(p_agora timestamptz DEFAULT now())
RETURNS SETOF integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.fila_plantao_ids(p_agora) AS id
  UNION ALL
  SELECT v.id FROM public.vendedores v
  WHERE NOT EXISTS (SELECT 1 FROM public.fila_plantao_ids(p_agora))
    AND v.cobre_fora_expediente AND (v.pausado_ate IS NULL OR v.pausado_ate <= p_agora);
$$;

CREATE OR REPLACE FUNCTION public.fila_proximo(p_nome text DEFAULT NULL, p_telefone text DEFAULT NULL)
RETURNS TABLE(cm_user_id integer, nome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v public.vendedores%ROWTYPE;
  v_status text := 'Distribuído';
BEGIN
  SELECT * INTO v FROM public.vendedores x
  WHERE public.fila_recebendo(x.ativo, x.usar_horario, x.horarios, x.forcar_ativo, x.pausado_ate)
  ORDER BY x.ultimo_lead_at ASC NULLS FIRST, x.id ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND AND NOT EXISTS (
    SELECT 1 FROM public.vendedores x
    WHERE public.fila_recebendo(x.ativo, x.usar_horario, x.horarios, x.forcar_ativo, x.pausado_ate)
  ) THEN
    SELECT * INTO v FROM public.vendedores x
    WHERE x.id IN (SELECT public.fila_cobertura_ids())
    ORDER BY x.ultimo_lead_at ASC NULLS FIRST, x.id ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
    v_status := 'Distribuído (fora do expediente)';
  END IF;
  IF v.id IS NULL THEN RETURN; END IF;

  UPDATE public.vendedores SET ultimo_lead_at = now() WHERE id = v.id;
  INSERT INTO public.historico_leads (nome_lead, telefone, origem, vendedor_nome, vendedor_cm_user_id, status)
  VALUES (p_nome, p_telefone, 'IA', v.nome, v.cm_user_id, v_status);

  cm_user_id := v.cm_user_id;
  nome := v.nome;
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fila_previa()
RETURNS TABLE(cm_user_id integer, nome text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  WITH normal AS (
    SELECT v.cm_user_id, v.nome, v.ultimo_lead_at, v.id FROM public.vendedores v
    WHERE public.fila_recebendo(v.ativo, v.usar_horario, v.horarios, v.forcar_ativo, v.pausado_ate)
  ), cobertura AS (
    SELECT v.cm_user_id, v.nome, v.ultimo_lead_at, v.id FROM public.vendedores v
    WHERE v.id IN (SELECT public.fila_cobertura_ids())
      AND NOT EXISTS (SELECT 1 FROM normal)
  )
  SELECT cm_user_id, nome FROM (SELECT * FROM normal UNION ALL SELECT * FROM cobertura) t
  ORDER BY ultimo_lead_at ASC NULLS FIRST, id ASC
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.fila_escolher()
RETURNS TABLE(cm_user_id integer, nome text, motivo text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
    SELECT x.cm_user_id, x.nome, 'normal'::text FROM public.vendedores x
    WHERE public.fila_recebendo(x.ativo, x.usar_horario, x.horarios, x.forcar_ativo, x.pausado_ate)
    ORDER BY x.ultimo_lead_at ASC NULLS FIRST, x.id ASC LIMIT 1;
  IF FOUND THEN RETURN; END IF;
  RETURN QUERY
    SELECT x.cm_user_id, x.nome, 'fora_expediente'::text FROM public.vendedores x
    WHERE x.id IN (SELECT public.fila_cobertura_ids())
    ORDER BY x.ultimo_lead_at ASC NULLS FIRST, x.id ASC LIMIT 1;
END; $$;

REVOKE ALL ON FUNCTION public.fila_plantao_ids(timestamptz), public.fila_cobertura_ids(timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fila_plantao_ids(timestamptz), public.fila_cobertura_ids(timestamptz)
  TO service_role;

-- Semana sim, semana não (ex.: fins de semana alternados entre duas pessoas).
-- alternar_ref = uma data da semana em que a faixa vale; vale de novo a cada 2 semanas (semana começa na segunda).
ALTER TABLE public.fila_plantoes ADD COLUMN IF NOT EXISTS alternar_ref date;

CREATE OR REPLACE FUNCTION public.fila_plantao_ativo(p_ref date, p_inicio date)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p_ref IS NULL
      OR abs((date_trunc('week', p_inicio)::date - date_trunc('week', p_ref)::date) / 7) % 2 = 0;
$$;

CREATE OR REPLACE FUNCTION public.fila_plantao_ids(p_agora timestamptz DEFAULT now())
RETURNS SETOF integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH agora AS (
    SELECT (p_agora AT TIME ZONE 'America/Sao_Paulo') AS l
  ), a AS (
    SELECT l::date AS hoje, (l::date - 1) AS ontem, extract(dow FROM l)::int AS dow, l::time AS t FROM agora
  ), casam AS (
    SELECT p.vendedor_id, (p.data IS NOT NULL) AS especial
    FROM public.fila_plantoes p, a
    WHERE
      (p.ini < p.fim AND a.t >= p.ini AND a.t < p.fim
        AND ((p.dia = a.dow AND public.fila_plantao_ativo(p.alternar_ref, a.hoje)) OR p.data = a.hoje))
      OR (p.ini > p.fim AND a.t >= p.ini
        AND ((p.dia = a.dow AND public.fila_plantao_ativo(p.alternar_ref, a.hoje)) OR p.data = a.hoje))
      OR (p.ini > p.fim AND a.t < p.fim
        AND ((p.dia = (a.dow + 6) % 7 AND public.fila_plantao_ativo(p.alternar_ref, a.ontem)) OR p.data = a.ontem))
  ), escolhidos AS (
    SELECT vendedor_id FROM casam
    WHERE especial OR NOT EXISTS (SELECT 1 FROM casam WHERE especial)
  )
  SELECT DISTINCT v.id FROM public.vendedores v JOIN escolhidos e ON e.vendedor_id = v.id
  WHERE v.pausado_ate IS NULL OR v.pausado_ate <= p_agora;
$$;
