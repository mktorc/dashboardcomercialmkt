-- Fila de Leads (28/12/2026): não deixa desligar o último vendedor que está recebendo.
-- A troca é feita e conferida na mesma transação: se a fila ficar sem ninguém (já contando plantão e
-- cobertura fora do expediente), tudo é desfeito. Publicar o painel antes de rodar.
CREATE OR REPLACE FUNCTION public.fila_alternar(p_id integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v public.vendedores%ROWTYPE;
  no_horario boolean;
  na_especial boolean;   -- a pessoa está na data especial deste momento
  especial_vale boolean; -- a data especial está mandando na fila agora
  recebia boolean;
BEGIN
  -- Uma troca por vez: dois desligando juntos não passam os dois pela conferência.
  PERFORM pg_advisory_xact_lock(hashtext('fila_alternar'));
  SELECT * INTO v FROM public.vendedores WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  recebia := p_id IN (SELECT r.id FROM public.fila_receptores() r);

  IF NOT v.usar_horario THEN
    UPDATE public.vendedores SET ativo = NOT v.ativo WHERE id = p_id;
    IF recebia AND v.ativo AND NOT EXISTS (SELECT 1 FROM public.fila_receptores()) THEN
      RAISE EXCEPTION 'FILA_VAZIA';
    END IF;
    RETURN NOT v.ativo;
  END IF;

  no_horario := public.fila_no_horario(true, v.horarios);
  na_especial := p_id IN (SELECT public.fila_especial_ids());
  especial_vale := EXISTS (SELECT 1 FROM public.fila_receptores() r WHERE r.motivo = 'data_especial');

  IF recebia THEN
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
    IF NOT EXISTS (SELECT 1 FROM public.fila_receptores()) THEN
      RAISE EXCEPTION 'FILA_VAZIA';
    END IF;
    RETURN false;
  END IF;

  UPDATE public.vendedores
  SET pausado_ate = NULL, ativo = true,
      forcar_ativo = NOT na_especial AND (especial_vale OR NOT no_horario)
  WHERE id = p_id;
  RETURN true;
END; $function$;
