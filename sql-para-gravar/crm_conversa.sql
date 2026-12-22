-- CRM próprio: conversa do WhatsApp na ficha do card (só leitura).
-- As conversas ficam em crm_conversas (webhook do ClickMassa + backup), fechadas para o navegador.
-- Esta função devolve só as mensagens do contato pedido, e só para quem tem o módulo CRM.
-- Liga conversa e contato pelo telefone: quase nenhuma linha traz o id do contato, mas todas trazem
-- ticket.contact.number. Celular BR vem com e sem o 9 extra, então compara DDI+DDD+últimos 8 dígitos.
-- Depende de crm_proprio.sql. Pode rodar mais de uma vez.

CREATE OR REPLACE FUNCTION public.crm_v2_tel_chave(t text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN d ~ '^55' AND length(d) IN (12, 13) THEN left(d, 4) || right(d, 8)
    WHEN d = '' THEN NULL
    ELSE d END
  FROM (SELECT regexp_replace(coalesce(t, ''), '\D', '', 'g') d) x;
$$;

CREATE INDEX IF NOT EXISTS crm_conversas_tel_chave
  ON public.crm_conversas (public.crm_v2_tel_chave(payload -> 'ticket' -> 'contact' ->> 'number'));

CREATE OR REPLACE FUNCTION public.crm_v2_conversa(p_contato uuid)
RETURNS TABLE (ticket_id text, vendedor text, em timestamptz, de_nos boolean, texto text,
  tipo text, midia_url text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE chave text;
BEGIN
  IF NOT public.pode_ver_crm() THEN RAISE EXCEPTION 'sem acesso ao CRM'; END IF;
  SELECT public.crm_v2_tel_chave(telefone) INTO chave FROM crm_v2_contatos WHERE id = p_contato;
  IF chave IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT DISTINCT ON (coalesce(m ->> 'id', m ->> 'createdAt' || coalesce(m ->> 'body', '')))
    c.ticket_id, c.vendedor, (m ->> 'createdAt')::timestamptz,
    coalesce((m ->> 'fromMe')::boolean, false), m ->> 'body', m ->> 'mediaType', m ->> 'mediaUrl'
  FROM crm_conversas c
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(c.payload -> 'ticket' -> 'messages', '[]')) m
  WHERE public.crm_v2_tel_chave(c.payload -> 'ticket' -> 'contact' ->> 'number') = chave
    AND coalesce((m ->> 'isDeleted')::boolean, false) = false
    AND coalesce((m ->> 'note')::boolean, false) = false
  ORDER BY coalesce(m ->> 'id', m ->> 'createdAt' || coalesce(m ->> 'body', '')), c.recebido_em DESC;
END $$;
REVOKE ALL ON FUNCTION public.crm_v2_conversa(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_v2_conversa(uuid) TO authenticated;
