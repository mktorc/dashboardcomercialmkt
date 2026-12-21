-- Aba Objeções: cotações analisadas que viraram reserva de verdade no HQ (não só "fechou" na leitura da IA).
-- Pareia o telefone do contato do ClickMassa com reservations.phone8; reserva criada de 7 dias antes a 21 dias
-- depois do fim do atendimento. Devolve só ids e status, sem expor a conversa.
CREATE OR REPLACE FUNCTION public.objecoes_reservas(de timestamptz, ate timestamptz)
RETURNS TABLE (ticket_id text, vendedor text, reservation_id text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH c AS (
    SELECT c.ticket_id, coalesce(c.vendedor, 'Sem vendedor') AS vendedor,
           right(regexp_replace(coalesce(c.payload #>> '{ticket,contact,number}', ''), '\D', '', 'g'), 8) AS p8,
           to_timestamp(nullif(c.payload #>> '{ticket,closedAt}', '')::bigint / 1000.0) AS fim
    FROM crm_conversas c
    WHERE public.pode_ver_comercial() AND c.analisado_em IS NOT NULL
      AND c.analise ->> 'interesse' = 'cotacao'
  )
  SELECT DISTINCT ON (c.ticket_id) c.ticket_id, c.vendedor, r.reservation_id, r.status
  FROM c JOIN reservations r
    ON length(c.p8) = 8 AND r.phone8 = c.p8
   AND r.created_at BETWEEN c.fim - interval '7 days' AND c.fim + interval '21 days'
  WHERE c.fim >= de AND c.fim < ate
  ORDER BY c.ticket_id, r.created_at
$$;
REVOKE ALL ON FUNCTION public.objecoes_reservas(timestamptz, timestamptz) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.objecoes_reservas(timestamptz, timestamptz) TO authenticated;
