-- Fila de Leads: feriado/data especial vale NO LUGAR da escala padrão, inclusive do expediente.
-- Antes, a data especial só era consultada quando ninguém estava no expediente: num feriado em dia
-- útil, os leads iam para o expediente normal e a escala do feriado era ignorada.
-- Regra, no momento do lead (função única fila_receptores):
--   1. Data especial cobrindo o momento: só quem está nela (e quem ligou a chave à mão).
--   2. Sem data especial (ou com todos dela pausados): expediente/chave.
--   3. Ninguém no expediente: sobreaviso semanal; sem ele, "Recebe fora do expediente".
-- Faixa que termina em minuto 59 vale até o fim desse minuto (12:59 emenda em 13:00; 23:59 em 00:00).
-- Pode rodar mais de uma vez. Rodar depois de fila_plantoes, fila_chave_plantao e fila_canal_instagram.

CREATE OR REPLACE FUNCTION public.fila_antes_do_fim(p_t time, p_fim time)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT p_t < p_fim OR (extract(minute FROM p_fim) = 59 AND date_trunc('minute', p_t) = p_fim::interval);
$$;

-- Quem está na data especial que cobre o momento (inclui pausados).
CREATE OR REPLACE FUNCTION public.fila_especial_ids(p_agora timestamptz DEFAULT now())
RETURNS SETOF integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT p.vendedor_id
  FROM public.fila_plantoes p,
    (SELECT l::date AS hoje, l::time AS t FROM (SELECT p_agora AT TIME ZONE 'America/Sao_Paulo' AS l) z) a
  WHERE (p.data = a.hoje AND a.t >= p.ini AND (p.ini > p.fim OR public.fila_antes_do_fim(a.t, p.fim)))
     OR (p.data = a.hoje - 1 AND p.ini > p.fim AND public.fila_antes_do_fim(a.t, p.fim));
$$;

-- Sobreaviso do momento, sem pausa vigente: data especial; sem ela, a escala semanal.
CREATE OR REPLACE FUNCTION public.fila_plantao_ids(p_agora timestamptz DEFAULT now())
RETURNS SETOF integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH a AS (
    SELECT l::date AS hoje, (l::date - 1) AS ontem, extract(dow FROM l)::int AS dow, l::time AS t
    FROM (SELECT p_agora AT TIME ZONE 'America/Sao_Paulo' AS l) z
  ), livres AS (
    SELECT v.id FROM public.vendedores v WHERE v.pausado_ate IS NULL OR v.pausado_ate <= p_agora
  ), especial AS (
    SELECT id FROM livres WHERE id IN (SELECT public.fila_especial_ids(p_agora))
  ), semanal AS (
    SELECT p.vendedor_id AS id
    FROM public.fila_plantoes p, a
    WHERE (p.dia = a.dow AND public.fila_plantao_ativo(p.alternar_ref, a.hoje)
           AND a.t >= p.ini AND (p.ini > p.fim OR public.fila_antes_do_fim(a.t, p.fim)))
       OR (p.dia = (a.dow + 6) % 7 AND public.fila_plantao_ativo(p.alternar_ref, a.ontem)
           AND p.ini > p.fim AND public.fila_antes_do_fim(a.t, p.fim))
  )
  SELECT id FROM especial
  UNION
  SELECT id FROM livres WHERE id IN (SELECT s.id FROM semanal s) AND NOT EXISTS (SELECT 1 FROM especial);
$$;

-- Quem está na fila agora. Única fonte da regra: a fila, a prévia, a chave e o painel usam esta função.
CREATE OR REPLACE FUNCTION public.fila_receptores(p_agora timestamptz DEFAULT now())
RETURNS TABLE(id integer, motivo text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH especial AS (
    SELECT v.id FROM public.vendedores v
    WHERE v.id IN (SELECT public.fila_especial_ids(p_agora))
      AND (v.pausado_ate IS NULL OR v.pausado_ate <= p_agora)
  ), normal AS (
    SELECT v.id, (v.usar_horario AND v.forcar_ativo) AS manual FROM public.vendedores v
    WHERE public.fila_recebendo(v.ativo, v.usar_horario, v.horarios, v.forcar_ativo, v.pausado_ate, p_agora)
  )
  SELECT e.id, 'data_especial'::text FROM especial e
  UNION ALL
  SELECT n.id, 'normal'::text FROM normal n
  WHERE NOT EXISTS (SELECT 1 FROM especial)
     OR (n.manual AND n.id NOT IN (SELECT e.id FROM especial e))
  UNION ALL
  SELECT c, 'fora_expediente'::text FROM public.fila_cobertura_ids(p_agora) c
  WHERE NOT EXISTS (SELECT 1 FROM especial) AND NOT EXISTS (SELECT 1 FROM normal);
$$;

CREATE OR REPLACE FUNCTION public.fila_previa(p_canal text DEFAULT NULL)
RETURNS TABLE(cm_user_id integer, nome text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.cm_user_id, v.nome FROM public.vendedores v
  WHERE v.id IN (SELECT r.id FROM public.fila_receptores() r)
  ORDER BY CASE WHEN p_canal = 'instagram' THEN v.ultimo_lead_instagram_at ELSE v.ultimo_lead_at END ASC NULLS FIRST, v.id ASC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.fila_escolher(p_canal text DEFAULT NULL)
RETURNS TABLE(cm_user_id integer, nome text, motivo text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
    SELECT x.cm_user_id, x.nome, r.motivo
    FROM public.vendedores x JOIN public.fila_receptores() r ON r.id = x.id
    ORDER BY CASE WHEN p_canal = 'instagram' THEN x.ultimo_lead_instagram_at ELSE x.ultimo_lead_at END ASC NULLS FIRST, x.id ASC
    LIMIT 1;
END; $$;

CREATE OR REPLACE FUNCTION public.fila_proximo(p_nome text DEFAULT NULL, p_telefone text DEFAULT NULL, p_canal text DEFAULT NULL)
RETURNS TABLE(cm_user_id integer, nome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v public.vendedores%ROWTYPE;
  v_status text := 'Distribuído';
  v_ig boolean := (p_canal = 'instagram');
BEGIN
  SELECT * INTO v FROM public.vendedores x
  WHERE x.id IN (SELECT r.id FROM public.fila_receptores() r)
  ORDER BY CASE WHEN v_ig THEN x.ultimo_lead_instagram_at ELSE x.ultimo_lead_at END ASC NULLS FIRST, x.id ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;
  IF v.id IS NULL THEN RETURN; END IF;

  IF EXISTS (SELECT 1 FROM public.fila_receptores() r WHERE r.id = v.id AND r.motivo = 'fora_expediente') THEN
    v_status := 'Distribuído (fora do expediente)';
  END IF;

  IF v_ig THEN
    UPDATE public.vendedores SET ultimo_lead_instagram_at = now() WHERE id = v.id;
  ELSE
    UPDATE public.vendedores SET ultimo_lead_at = now() WHERE id = v.id;
  END IF;
  INSERT INTO public.historico_leads (nome_lead, telefone, origem, vendedor_nome, vendedor_cm_user_id, status, canal)
  VALUES (p_nome, p_telefone, 'IA', v.nome, v.cm_user_id, v_status, CASE WHEN v_ig THEN 'instagram' END);

  cm_user_id := v.cm_user_id;
  nome := v.nome;
  RETURN NEXT;
END; $$;

-- Chave "Recebendo": liga/desliga conforme quem está de fato na fila agora.
CREATE OR REPLACE FUNCTION public.fila_alternar(p_id integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v public.vendedores%ROWTYPE;
  no_horario boolean;
  na_especial boolean;   -- a pessoa está na data especial deste momento
  especial_vale boolean; -- a data especial está mandando na fila agora
BEGIN
  SELECT * INTO v FROM public.vendedores WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF NOT v.usar_horario THEN
    UPDATE public.vendedores SET ativo = NOT v.ativo WHERE id = p_id;
    RETURN NOT v.ativo;
  END IF;

  no_horario := public.fila_no_horario(true, v.horarios);
  na_especial := p_id IN (SELECT public.fila_especial_ids());
  especial_vale := EXISTS (SELECT 1 FROM public.fila_receptores() r WHERE r.motivo = 'data_especial');

  IF p_id IN (SELECT r.id FROM public.fila_receptores() r) THEN
    UPDATE public.vendedores
    SET forcar_ativo = false,
        pausado_ate = CASE
          -- Ligado à mão durante a data especial de outros: basta desligar, sem pausar o próximo turno.
          WHEN especial_vale AND NOT na_especial THEN NULL
          WHEN no_horario THEN public.fila_fim_turno(v.horarios)
          WHEN na_especial OR p_id IN (SELECT public.fila_cobertura_ids())
            THEN coalesce(public.fila_proximo_turno(v.horarios), now() + interval '7 days')
          ELSE NULL END
    WHERE id = p_id;
    RETURN false;
  END IF;

  UPDATE public.vendedores
  SET pausado_ate = NULL, ativo = true,
      forcar_ativo = NOT na_especial AND (especial_vale OR NOT no_horario)
  WHERE id = p_id;
  RETURN true;
END; $$;

REVOKE ALL ON FUNCTION public.fila_antes_do_fim(time, time), public.fila_especial_ids(timestamptz),
  public.fila_receptores(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fila_antes_do_fim(time, time), public.fila_especial_ids(timestamptz),
  public.fila_receptores(timestamptz) TO service_role;
