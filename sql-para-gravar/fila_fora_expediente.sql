-- Fila de Leads: "Recebe fora do expediente".
-- Regra do comercial: quando termina o último turno (Gessica/Thalita, 22:30), os leads da noite
-- (e de quando ninguém está no horário) vão em rodízio para quem cobre fora do expediente
-- (Mauro e Nathália), que atendem no turno seguinte. Ninguém precisa mexer em chave à mão.
--
-- Só entra em ação quando NINGUÉM está recebendo pela regra normal (fila_recebendo).
-- Pausa vigente também tira a pessoa da cobertura.
ALTER TABLE public.vendedores ADD COLUMN IF NOT EXISTS cobre_fora_expediente boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.fila_proximo(p_nome text DEFAULT NULL, p_telefone text DEFAULT NULL)
RETURNS TABLE (cm_user_id integer, nome text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    WHERE x.cobre_fora_expediente AND (x.pausado_ate IS NULL OR x.pausado_ate <= now())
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
$$;

CREATE OR REPLACE FUNCTION public.fila_previa()
RETURNS TABLE (cm_user_id integer, nome text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH normal AS (
    SELECT v.cm_user_id, v.nome, v.ultimo_lead_at, v.id FROM public.vendedores v
    WHERE public.fila_recebendo(v.ativo, v.usar_horario, v.horarios, v.forcar_ativo, v.pausado_ate)
  ), cobertura AS (
    SELECT v.cm_user_id, v.nome, v.ultimo_lead_at, v.id FROM public.vendedores v
    WHERE v.cobre_fora_expediente AND (v.pausado_ate IS NULL OR v.pausado_ate <= now())
      AND NOT EXISTS (SELECT 1 FROM normal)
  )
  SELECT cm_user_id, nome FROM (SELECT * FROM normal UNION ALL SELECT * FROM cobertura) t
  ORDER BY ultimo_lead_at ASC NULLS FIRST, id ASC
  LIMIT 1;
$$;

-- Mauro e Nathália cobrem fora do expediente (pedido do comercial, 30/11/2026).
UPDATE public.vendedores SET cobre_fora_expediente = true WHERE id IN (2, 3);
