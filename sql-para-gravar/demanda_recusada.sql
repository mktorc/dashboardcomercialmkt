-- Demanda recusada (Planejamento de frota): cotações em que faltou carro, com a categoria e a retirada pedidas.
-- O analisador das conversas (scripts/analisar-conversas.ts) preenche carro_pedido e retirada_pedida.
ALTER TABLE public.crm_objecoes ADD COLUMN IF NOT EXISTS carro_pedido text;
ALTER TABLE public.crm_objecoes ADD COLUMN IF NOT EXISTS retirada_pedida date;

-- Só números agregados: quem vê o Planejamento não precisa do módulo Comercial.
CREATE OR REPLACE FUNCTION public.demanda_recusada(de timestamptz, ate timestamptz)
RETURNS TABLE (carro_pedido text, mes_retirada date, cotacoes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(o.carro_pedido, 'Não identificada'),
         date_trunc('month', o.retirada_pedida)::date,
         count(DISTINCT o.ticket_id)
  FROM crm_objecoes o
  WHERE o.categoria = 'sem_disponibilidade' AND o.finalizado_em >= de AND o.finalizado_em < ate
  GROUP BY 1, 2
$$;
REVOKE ALL ON FUNCTION public.demanda_recusada(timestamptz, timestamptz) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.demanda_recusada(timestamptz, timestamptz) TO authenticated;
