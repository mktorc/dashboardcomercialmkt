-- Fila de Leads: lead novo posto à mão numa carteira, sem ninguém assumir a conversa, passa pela fila
-- (pedido do usuário em 04/12/2026). Quando a fila transfere um desses, o registro "Autodistribuição"
-- (mostrado como "Fora da fila (manual)") do mesmo contato nas últimas 24 h sai do histórico, para o
-- lead contar uma vez só, e o ultimo_lead_at de quem tinha recebido à mão volta ao último lead real.
CREATE OR REPLACE FUNCTION public.fila_atribuido(
  p_cm_user_id integer, p_cm_contact_id integer, p_nome text, p_telefone text, p_motivo text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v public.vendedores%ROWTYPE;
  r record;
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
                              WHERE h.vendedor_cm_user_id = x.cm_user_id)
        WHERE x.cm_user_id = r.vendedor_cm_user_id AND x.ultimo_lead_at = r.created_at;
    END LOOP;
  END IF;

  INSERT INTO public.historico_leads
    (nome_lead, telefone, origem, vendedor_nome, vendedor_cm_user_id, status, cm_contact_id)
  VALUES
    (p_nome, nullif(regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g'), ''), 'Fila automática',
     v.nome, v.cm_user_id,
     CASE WHEN p_motivo = 'fora_expediente' THEN 'Distribuído (fora do expediente)' ELSE 'Distribuído' END,
     p_cm_contact_id);
  UPDATE public.vendedores SET ultimo_lead_at = now() WHERE id = v.id;
  RETURN 'registrado';
END; $$;

REVOKE ALL ON FUNCTION public.fila_atribuido(integer, integer, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fila_atribuido(integer, integer, text, text, text) TO service_role;
