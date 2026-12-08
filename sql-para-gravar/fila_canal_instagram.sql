-- Fila de Leads: rodízio separado para leads do Instagram.
-- Mesmos vendedores e mesmas regras de horário/cobertura; só a "vez" é outra
-- (ultimo_lead_instagram_at). Lead do Instagram não mexe na vez da fila normal e vice-versa.
-- p_canal = 'instagram' usa o rodízio do Instagram; qualquer outro valor (ou nulo) usa o normal.

ALTER TABLE public.vendedores ADD COLUMN IF NOT EXISTS ultimo_lead_instagram_at timestamptz;
ALTER TABLE public.historico_leads ADD COLUMN IF NOT EXISTS canal text;
ALTER TABLE public.fila_chamadas ADD COLUMN IF NOT EXISTS canal text;

DROP FUNCTION IF EXISTS public.fila_previa();
CREATE OR REPLACE FUNCTION public.fila_previa(p_canal text DEFAULT NULL)
 RETURNS TABLE(cm_user_id integer, nome text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH normal AS (
    SELECT v.cm_user_id, v.nome, v.ultimo_lead_at, v.ultimo_lead_instagram_at, v.id FROM public.vendedores v
    WHERE public.fila_recebendo(v.ativo, v.usar_horario, v.horarios, v.forcar_ativo, v.pausado_ate)
  ), cobertura AS (
    SELECT v.cm_user_id, v.nome, v.ultimo_lead_at, v.ultimo_lead_instagram_at, v.id FROM public.vendedores v
    WHERE v.id IN (SELECT public.fila_cobertura_ids())
      AND NOT EXISTS (SELECT 1 FROM normal)
  )
  SELECT cm_user_id, nome FROM (SELECT * FROM normal UNION ALL SELECT * FROM cobertura) t
  ORDER BY CASE WHEN p_canal = 'instagram' THEN ultimo_lead_instagram_at ELSE ultimo_lead_at END ASC NULLS FIRST, id ASC
  LIMIT 1;
$function$;

DROP FUNCTION IF EXISTS public.fila_proximo(text, text);
CREATE OR REPLACE FUNCTION public.fila_proximo(p_nome text DEFAULT NULL, p_telefone text DEFAULT NULL, p_canal text DEFAULT NULL)
 RETURNS TABLE(cm_user_id integer, nome text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v public.vendedores%ROWTYPE;
  v_status text := 'Distribuído';
  v_ig boolean := (p_canal = 'instagram');
BEGIN
  SELECT * INTO v FROM public.vendedores x
  WHERE public.fila_recebendo(x.ativo, x.usar_horario, x.horarios, x.forcar_ativo, x.pausado_ate)
  ORDER BY CASE WHEN v_ig THEN x.ultimo_lead_instagram_at ELSE x.ultimo_lead_at END ASC NULLS FIRST, x.id ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND AND NOT EXISTS (
    SELECT 1 FROM public.vendedores x
    WHERE public.fila_recebendo(x.ativo, x.usar_horario, x.horarios, x.forcar_ativo, x.pausado_ate)
  ) THEN
    SELECT * INTO v FROM public.vendedores x
    WHERE x.id IN (SELECT public.fila_cobertura_ids())
    ORDER BY CASE WHEN v_ig THEN x.ultimo_lead_instagram_at ELSE x.ultimo_lead_at END ASC NULLS FIRST, x.id ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
    v_status := 'Distribuído (fora do expediente)';
  END IF;
  IF v.id IS NULL THEN RETURN; END IF;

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
END;
$function$;

GRANT EXECUTE ON FUNCTION public.fila_previa(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fila_proximo(text, text, text) TO service_role;

-- Fila automática (varredura que transfere sozinha): mesma separação por canal.
DROP FUNCTION IF EXISTS public.fila_escolher();
CREATE OR REPLACE FUNCTION public.fila_escolher(p_canal text DEFAULT NULL)
 RETURNS TABLE(cm_user_id integer, nome text, motivo text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
    SELECT x.cm_user_id, x.nome, 'normal'::text FROM public.vendedores x
    WHERE public.fila_recebendo(x.ativo, x.usar_horario, x.horarios, x.forcar_ativo, x.pausado_ate)
    ORDER BY CASE WHEN p_canal = 'instagram' THEN x.ultimo_lead_instagram_at ELSE x.ultimo_lead_at END ASC NULLS FIRST, x.id ASC LIMIT 1;
  IF FOUND THEN RETURN; END IF;
  RETURN QUERY
    SELECT x.cm_user_id, x.nome, 'fora_expediente'::text FROM public.vendedores x
    WHERE x.id IN (SELECT public.fila_cobertura_ids())
    ORDER BY CASE WHEN p_canal = 'instagram' THEN x.ultimo_lead_instagram_at ELSE x.ultimo_lead_at END ASC NULLS FIRST, x.id ASC LIMIT 1;
END; $function$;

DROP FUNCTION IF EXISTS public.fila_atribuido(integer, integer, text, text, text);
CREATE OR REPLACE FUNCTION public.fila_atribuido(p_cm_user_id integer, p_cm_contact_id integer, p_nome text, p_telefone text, p_motivo text, p_canal text DEFAULT NULL)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v public.vendedores%ROWTYPE;
  r record;
  v_ig boolean := (p_canal = 'instagram');
BEGIN
  SELECT * INTO v FROM public.vendedores WHERE cm_user_id = p_cm_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'sem_vendedor'; END IF;

  IF p_cm_contact_id IS NOT NULL THEN
    FOR r IN
      DELETE FROM public.historico_leads
      WHERE origem = 'Autodistribuição' AND cm_contact_id = p_cm_contact_id
        AND created_at >= now() - interval '24 hours'
      RETURNING vendedor_cm_user_id, created_at
    LOOP
      UPDATE public.vendedores x
        SET ultimo_lead_at = (SELECT max(h.created_at) FROM public.historico_leads h
                              WHERE h.vendedor_cm_user_id = x.cm_user_id AND h.canal IS DISTINCT FROM 'instagram')
        WHERE x.cm_user_id = r.vendedor_cm_user_id AND x.ultimo_lead_at = r.created_at;
    END LOOP;
  END IF;

  INSERT INTO public.historico_leads
    (nome_lead, telefone, origem, vendedor_nome, vendedor_cm_user_id, status, cm_contact_id, canal)
  VALUES
    (p_nome, nullif(regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g'), ''), 'Fila automática',
     v.nome, v.cm_user_id,
     CASE WHEN p_motivo = 'fora_expediente' THEN 'Distribuído (fora do expediente)' ELSE 'Distribuído' END,
     p_cm_contact_id, CASE WHEN v_ig THEN 'instagram' END);
  IF v_ig THEN
    UPDATE public.vendedores SET ultimo_lead_instagram_at = now() WHERE id = v.id;
  ELSE
    UPDATE public.vendedores SET ultimo_lead_at = now() WHERE id = v.id;
  END IF;
  RETURN 'registrado';
END; $function$;

REVOKE ALL ON FUNCTION public.fila_previa(text), public.fila_proximo(text, text, text),
  public.fila_escolher(text), public.fila_atribuido(integer, integer, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fila_escolher(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fila_atribuido(integer, integer, text, text, text, text) TO service_role;
