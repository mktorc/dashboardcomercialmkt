-- Fila de Leads: o registro da "Autodistribuição" contava de novo leads que a própria fila já tinha entregue.
-- Quando o vendedor abre de manhã um lead que a Fila automática mandou de madrugada, o ClickMassa avisa
-- que o contato entrou na carteira dele. A trava antiga só olhava o mesmo contato com origem
-- 'Autodistribuição' e o mesmo telefone em ±6 h, então com 7 a 8 h de diferença gravava em dobro
-- (e empurrava o vendedor para o fim do rodízio). Também não casava telefone com e sem o 55.
-- Agora: o mesmo contato (qualquer origem) nos últimos 7 dias, ou o mesmo telefone (últimos 10 dígitos)
-- nos últimos 7 dias, já conta como registrado.
CREATE OR REPLACE FUNCTION public.fila_autodistribuido(
  p_cm_user_id integer,
  p_cm_contact_id integer,
  p_nome text,
  p_telefone text,
  p_quando timestamptz
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v public.vendedores%ROWTYPE;
  v_tel text := nullif(regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g'), '');
  v_fim text := right(nullif(regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g'), ''), 10);
BEGIN
  SELECT * INTO v FROM public.vendedores WHERE cm_user_id = p_cm_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'sem_vendedor'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.historico_leads h
    WHERE (h.origem = 'Autodistribuição' AND h.cm_contact_id = p_cm_contact_id
           AND h.vendedor_cm_user_id = p_cm_user_id)
       OR (h.cm_contact_id = p_cm_contact_id
           AND h.created_at BETWEEN p_quando - interval '7 days' AND p_quando + interval '6 hours')
       OR (v_fim IS NOT NULL AND length(v_fim) >= 8
           AND right(regexp_replace(coalesce(h.telefone, ''), '\D', '', 'g'), 10) = v_fim
           AND h.created_at BETWEEN p_quando - interval '7 days' AND p_quando + interval '6 hours')
  ) THEN
    RETURN 'ja_existe';
  END IF;

  INSERT INTO public.historico_leads
    (created_at, nome_lead, telefone, origem, vendedor_nome, vendedor_cm_user_id, status, cm_contact_id)
  VALUES
    (p_quando, p_nome, v_tel, 'Autodistribuição', v.nome, v.cm_user_id,
     'Distribuído (autodistribuição ClickMassa)', p_cm_contact_id);
  UPDATE public.vendedores
    SET ultimo_lead_at = GREATEST(coalesce(ultimo_lead_at, p_quando), p_quando)
    WHERE id = v.id;
  RETURN 'registrado';
END;
$$;

REVOKE ALL ON FUNCTION public.fila_autodistribuido(integer, integer, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fila_autodistribuido(integer, integer, text, text, timestamptz)
  TO service_role;
