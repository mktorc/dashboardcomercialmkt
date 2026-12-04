-- Fila de Leads: contato posto à mão numa carteira não é atendimento novo (pedido da Thayanne, 04/12).
-- Desde 03/12 (8h) o ClickMassa não autodistribui; o que entra na carteira sem passar pela fila é ajuste
-- manual: continuidade de um atendimento ("segue com o Matheus"), troca de nome do contato etc.
-- Agora isso não grava no histórico nem tira a vez do vendedor no rodízio.
-- Caso: Ana Carolina #7983 (já era da Gessica, só mudou o nome) jogou a Gessica para o fim da fila.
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
  IF p_quando >= timestamptz '2026-12-03 11:00:00+00' THEN
    RETURN 'manual_ignorado';
  END IF;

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

-- Limpa os registros manuais já gravados desde 03/12 e devolve a vez de quem foi empurrado.
WITH apagados AS (
  DELETE FROM public.historico_leads
  WHERE origem = 'Autodistribuição' AND created_at >= timestamptz '2026-12-03 11:00:00+00'
  RETURNING vendedor_cm_user_id
)
UPDATE public.vendedores x
  SET ultimo_lead_at = (SELECT max(h.created_at) FROM public.historico_leads h
                        WHERE h.vendedor_cm_user_id = x.cm_user_id
                          -- o UPDATE ainda enxerga as linhas apagadas no mesmo comando
                          AND NOT (h.origem = 'Autodistribuição'
                                   AND h.created_at >= timestamptz '2026-12-03 11:00:00+00'))
  WHERE x.cm_user_id IN (SELECT vendedor_cm_user_id FROM apagados);
