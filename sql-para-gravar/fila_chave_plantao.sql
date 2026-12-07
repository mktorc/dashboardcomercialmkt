-- Fila de Leads: a chave "Recebendo" também vale para o plantão da escala e para a cobertura
-- fora do expediente. Antes, quem estava de plantão pela escala (fila_plantao_ids) aparecia
-- "Parado" no painel e desligar a chave não fazia nada (só zerava forcar_ativo), então seguia
-- recebendo. Agora: se a pessoa está cobrindo fora do horário (escala ou "cobre fora do
-- expediente"), desligar pausa até o início do próximo turno dela (ou 7 dias, sem turno).
-- Pode rodar mais de uma vez.

-- Início do próximo turno (fuso America/Sao_Paulo) a partir de agora; null se não há turno.
CREATE OR REPLACE FUNCTION public.fila_proximo_turno(p_horarios jsonb, p_agora timestamptz DEFAULT now())
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT min(((l::date + n) + (p_horarios -> extract(dow FROM l::date + n)::int::text ->> 'ini')::time)
             AT TIME ZONE 'America/Sao_Paulo')
  FROM (SELECT p_agora AT TIME ZONE 'America/Sao_Paulo' AS l) z, generate_series(0, 7) n
  WHERE p_horarios -> extract(dow FROM l::date + n)::int::text ? 'ini'
    AND ((l::date + n) + (p_horarios -> extract(dow FROM l::date + n)::int::text ->> 'ini')::time) > l;
$$;

CREATE OR REPLACE FUNCTION public.fila_alternar(p_id integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v public.vendedores%ROWTYPE;
  no_horario boolean;
  cobrindo boolean;
BEGIN
  SELECT * INTO v FROM public.vendedores WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF NOT v.usar_horario THEN
    UPDATE public.vendedores SET ativo = NOT v.ativo WHERE id = p_id;
    RETURN NOT v.ativo;
  END IF;

  no_horario := public.fila_no_horario(true, v.horarios);
  -- Cobrindo agora: ninguém no horário e a pessoa está no plantão/cobertura do momento.
  cobrindo := NOT EXISTS (
      SELECT 1 FROM public.vendedores x
      WHERE public.fila_recebendo(x.ativo, x.usar_horario, x.horarios, x.forcar_ativo, x.pausado_ate))
    AND p_id IN (SELECT public.fila_cobertura_ids());

  IF public.fila_recebendo(v.ativo, v.usar_horario, v.horarios, v.forcar_ativo, v.pausado_ate) OR cobrindo THEN
    UPDATE public.vendedores
    SET forcar_ativo = false,
        pausado_ate = CASE
          WHEN no_horario THEN public.fila_fim_turno(v.horarios)
          WHEN cobrindo THEN coalesce(public.fila_proximo_turno(v.horarios), now() + interval '7 days')
          ELSE NULL END
    WHERE id = p_id;
    RETURN false;
  END IF;

  UPDATE public.vendedores
  SET pausado_ate = NULL, forcar_ativo = NOT no_horario, ativo = true
  WHERE id = p_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fila_proximo_turno(jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fila_alternar(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fila_proximo_turno(jsonb, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.fila_alternar(integer) TO service_role;
