-- Fila de Leads: uma chave só ("Recebendo leads"), que segue o horário programado sozinha.
--
-- Quem tem horário programado (usar_horario = true):
--   recebe se  plantão (forcar_ativo)  OU  (dentro do horário  E  sem pausa vigente).
--   O campo "ativo" deixa de valer para essas pessoas.
--   Desligar a chave dentro do horário = pausa até o fim do turno de hoje (pausado_ate).
--   Ligar a chave fora do horário = plantão, até desligar.
-- Quem não tem horário programado: vale só a chave manual (ativo), como antes.
ALTER TABLE public.vendedores ADD COLUMN IF NOT EXISTS pausado_ate timestamptz;

-- Fim do turno de hoje (fuso America/Sao_Paulo); null se hoje não há turno.
CREATE OR REPLACE FUNCTION public.fila_fim_turno(p_horarios jsonb, p_agora timestamptz DEFAULT now())
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT ((z.ts::date + (d->>'fim')::time) AT TIME ZONE 'America/Sao_Paulo')
  FROM (SELECT p_agora AT TIME ZONE 'America/Sao_Paulo' AS ts) z
  CROSS JOIN LATERAL (SELECT p_horarios -> extract(dow FROM z.ts)::int::text AS d) dd
  WHERE d ? 'fim';
$$;

CREATE OR REPLACE FUNCTION public.fila_recebendo(
  p_ativo boolean, p_usar boolean, p_horarios jsonb, p_forcar boolean, p_pausado_ate timestamptz,
  p_agora timestamptz DEFAULT now()
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN NOT p_usar THEN p_ativo
    ELSE p_forcar OR (
      public.fila_no_horario(true, p_horarios, p_agora)
      AND (p_pausado_ate IS NULL OR p_pausado_ate <= p_agora)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.fila_proximo(p_nome text DEFAULT NULL, p_telefone text DEFAULT NULL)
RETURNS TABLE (cm_user_id integer, nome text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v public.vendedores%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.vendedores x
  WHERE public.fila_recebendo(x.ativo, x.usar_horario, x.horarios, x.forcar_ativo, x.pausado_ate)
  ORDER BY x.ultimo_lead_at ASC NULLS FIRST, x.id ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE public.vendedores SET ultimo_lead_at = now() WHERE id = v.id;
  INSERT INTO public.historico_leads (nome_lead, telefone, origem, vendedor_nome, vendedor_cm_user_id, status)
  VALUES (p_nome, p_telefone, 'IA', v.nome, v.cm_user_id, 'Distribuído');

  cm_user_id := v.cm_user_id;
  nome := v.nome;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.fila_previa()
RETURNS TABLE (cm_user_id integer, nome text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT v.cm_user_id, v.nome FROM public.vendedores v
  WHERE public.fila_recebendo(v.ativo, v.usar_horario, v.horarios, v.forcar_ativo, v.pausado_ate)
  ORDER BY v.ultimo_lead_at ASC NULLS FIRST, v.id ASC
  LIMIT 1;
$$;

-- A chave do painel: inverte "recebendo agora" e devolve o novo estado.
CREATE OR REPLACE FUNCTION public.fila_alternar(p_id integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v public.vendedores%ROWTYPE;
  no_horario boolean;
BEGIN
  SELECT * INTO v FROM public.vendedores WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF NOT v.usar_horario THEN
    UPDATE public.vendedores SET ativo = NOT v.ativo WHERE id = p_id;
    RETURN NOT v.ativo;
  END IF;

  no_horario := public.fila_no_horario(true, v.horarios);
  IF public.fila_recebendo(v.ativo, v.usar_horario, v.horarios, v.forcar_ativo, v.pausado_ate) THEN
    -- Desligar: encerra plantão e, se está no turno, pausa até o fim do turno de hoje.
    UPDATE public.vendedores
    SET forcar_ativo = false,
        pausado_ate = CASE WHEN no_horario THEN public.fila_fim_turno(v.horarios) ELSE NULL END
    WHERE id = p_id;
    RETURN false;
  END IF;

  -- Ligar: no turno, só tira a pausa; fora do turno, entra de plantão.
  UPDATE public.vendedores
  SET pausado_ate = NULL, forcar_ativo = NOT no_horario, ativo = true
  WHERE id = p_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fila_fim_turno(jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fila_recebendo(boolean, boolean, jsonb, boolean, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fila_alternar(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fila_fim_turno(jsonb, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.fila_recebendo(boolean, boolean, jsonb, boolean, timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.fila_alternar(integer) TO service_role;
