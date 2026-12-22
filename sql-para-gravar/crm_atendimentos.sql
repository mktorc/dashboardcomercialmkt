-- CRM próprio: Atendimento e Consulta de Atendimentos (só leitura sobre crm_conversas).
-- crm_conversas segue fechada para o navegador; estas funções devolvem só o que a tela mostra,
-- e só para quem tem o módulo CRM. 97% das linhas são do backup (só telefone, data e mensagens):
-- agente, canal, departamento e motivo existem só nos atendimentos que chegaram pelo webhook.
-- Depende de crm_proprio.sql, crm_conversa.sql e crm_cadastros.sql. Pode rodar mais de uma vez.

CREATE INDEX IF NOT EXISTS crm_conversas_fechado
  ON public.crm_conversas (((payload -> 'ticket' ->> 'closedAt')::bigint) DESC);
CREATE INDEX IF NOT EXISTS crm_v2_contatos_tel_chave
  ON public.crm_v2_contatos (public.crm_v2_tel_chave(telefone));

-- Lista de atendimentos finalizados (mais recentes primeiro), com filtros e total para paginar.
CREATE OR REPLACE FUNCTION public.crm_v2_atendimentos(
  p_de date DEFAULT NULL, p_ate date DEFAULT NULL, p_busca text DEFAULT NULL,
  p_agente text DEFAULT NULL, p_canal text DEFAULT NULL,
  p_limite int DEFAULT 50, p_offset int DEFAULT 0)
RETURNS TABLE (ticket_id text, fechado_em timestamptz, telefone text, contato_id uuid, nome text,
  agente text, canal text, departamento text, motivo text, mensagens int, ultima text,
  ultima_de_nos boolean, backup boolean, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- Dia em Orlando, como o resto do painel.
  ini bigint := CASE WHEN p_de IS NULL THEN NULL
    ELSE (extract(epoch FROM (p_de::timestamp AT TIME ZONE 'America/New_York')) * 1000)::bigint END;
  fim bigint := CASE WHEN p_ate IS NULL THEN NULL
    ELSE (extract(epoch FROM ((p_ate + 1)::timestamp AT TIME ZONE 'America/New_York')) * 1000)::bigint END;
  dig text := nullif(regexp_replace(coalesce(p_busca, ''), '\D', '', 'g'), '');
  txt text := nullif(trim(coalesce(p_busca, '')), '');
BEGIN
  IF NOT public.pode_ver_crm() THEN RAISE EXCEPTION 'sem acesso ao CRM'; END IF;
  RETURN QUERY
  WITH base AS (
    SELECT c.ticket_id, c.payload -> 'ticket' AS t, c.payload ? 'fonte' AS bk,
      (c.payload -> 'ticket' ->> 'closedAt')::bigint AS ms,
      c.payload -> 'ticket' -> 'contact' ->> 'number' AS num
    FROM crm_conversas c
    WHERE (ini IS NULL OR (c.payload -> 'ticket' ->> 'closedAt')::bigint >= ini)
      AND (fim IS NULL OR (c.payload -> 'ticket' ->> 'closedAt')::bigint < fim)
  ), comp AS (
    SELECT b.*, ct.id AS cid, coalesce(ct.nome, b.t -> 'contact' ->> 'name') AS cnome,
      coalesce(b.t -> 'user' ->> 'name', NULL) AS ag, b.t -> 'whatsapp' ->> 'name' AS cn
    FROM base b
    LEFT JOIN LATERAL (
      SELECT x.id, x.nome FROM crm_v2_contatos x
      WHERE public.crm_v2_tel_chave(x.telefone) = public.crm_v2_tel_chave(b.num) LIMIT 1
    ) ct ON true
  )
  SELECT comp.ticket_id, to_timestamp(comp.ms / 1000.0), comp.num, comp.cid, comp.cnome,
    comp.ag, comp.cn, comp.t -> 'queue' ->> 'queue',
    (SELECT m.nome FROM crm_v2_cadastros m WHERE m.tipo = 'motivos'
       AND m.clickmassa_id = comp.t ->> 'closingReasonId'),
    jsonb_array_length(coalesce(comp.t -> 'messages', '[]'))::int,
    comp.t -> 'messages' -> -1 ->> 'body',
    coalesce((comp.t -> 'messages' -> -1 ->> 'fromMe')::boolean, false),
    comp.bk, count(*) OVER ()
  FROM comp
  WHERE (txt IS NULL OR comp.cnome ILIKE '%' || txt || '%' OR comp.ticket_id = txt
         OR (dig IS NOT NULL AND length(dig) >= 4 AND comp.num LIKE '%' || dig || '%'))
    AND (p_agente IS NULL OR comp.ag = p_agente)
    AND (p_canal IS NULL OR comp.cn = p_canal)
  ORDER BY comp.ms DESC
  LIMIT least(greatest(p_limite, 1), 200) OFFSET greatest(p_offset, 0);
END $$;
REVOKE ALL ON FUNCTION public.crm_v2_atendimentos(date, date, text, text, text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_v2_atendimentos(date, date, text, text, text, int, int) TO authenticated;

-- Conversa por telefone (Atendimento abre conversa de quem ainda não é contato do CRM).
CREATE OR REPLACE FUNCTION public.crm_v2_conversa_tel(p_telefone text)
RETURNS TABLE (ticket_id text, vendedor text, em timestamptz, de_nos boolean, texto text,
  tipo text, midia_url text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE chave text := public.crm_v2_tel_chave(p_telefone);
BEGIN
  IF NOT public.pode_ver_crm() THEN RAISE EXCEPTION 'sem acesso ao CRM'; END IF;
  IF chave IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT DISTINCT ON (coalesce(m ->> 'id', m ->> 'createdAt' || coalesce(m ->> 'body', '')))
    c.ticket_id, coalesce(c.vendedor, c.payload -> 'ticket' -> 'user' ->> 'name'),
    (m ->> 'createdAt')::timestamptz,
    coalesce((m ->> 'fromMe')::boolean, false), m ->> 'body', m ->> 'mediaType', m ->> 'mediaUrl'
  FROM crm_conversas c
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(c.payload -> 'ticket' -> 'messages', '[]')) m
  WHERE public.crm_v2_tel_chave(c.payload -> 'ticket' -> 'contact' ->> 'number') = chave
    AND coalesce((m ->> 'isDeleted')::boolean, false) = false
    AND coalesce((m ->> 'note')::boolean, false) = false
  ORDER BY coalesce(m ->> 'id', m ->> 'createdAt' || coalesce(m ->> 'body', '')), c.recebido_em DESC;
END $$;
REVOKE ALL ON FUNCTION public.crm_v2_conversa_tel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_v2_conversa_tel(text) TO authenticated;

-- Filtros da Consulta: agentes e canais que aparecem nos atendimentos.
CREATE OR REPLACE FUNCTION public.crm_v2_atendimentos_filtros()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.pode_ver_crm() THEN RAISE EXCEPTION 'sem acesso ao CRM'; END IF;
  RETURN jsonb_build_object(
    'agentes', (SELECT coalesce(jsonb_agg(DISTINCT payload -> 'ticket' -> 'user' ->> 'name'), '[]')
      FROM crm_conversas WHERE payload -> 'ticket' -> 'user' ->> 'name' IS NOT NULL),
    'canais', (SELECT coalesce(jsonb_agg(DISTINCT payload -> 'ticket' -> 'whatsapp' ->> 'name'), '[]')
      FROM crm_conversas WHERE payload -> 'ticket' -> 'whatsapp' ->> 'name' IS NOT NULL));
END $$;
REVOKE ALL ON FUNCTION public.crm_v2_atendimentos_filtros() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_v2_atendimentos_filtros() TO authenticated;
