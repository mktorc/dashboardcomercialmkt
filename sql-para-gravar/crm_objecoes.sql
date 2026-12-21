-- Análise das conversas do ClickMassa (scripts/analisar-conversas.ts, GitHub Actions).
-- crm_conversas ganha o resumo da análise; crm_objecoes tem uma linha por objeção encontrada.
-- crm_objecoes guarda só o trecho da objeção e a resposta do vendedor (não a conversa inteira) e é lida por quem vê o Comercial.
ALTER TABLE public.crm_conversas ADD COLUMN IF NOT EXISTS analise jsonb;
ALTER TABLE public.crm_conversas ADD COLUMN IF NOT EXISTS analisado_em timestamptz;

CREATE TABLE IF NOT EXISTS public.crm_objecoes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id text NOT NULL REFERENCES public.crm_conversas(ticket_id) ON DELETE CASCADE,
  vendedor text,
  canal text,
  finalizado_em timestamptz,
  categoria text NOT NULL,
  fala_cliente text,
  resposta_vendedor text,
  contornou text,            -- sim | parcial | nao | sem_resposta
  resultado text,            -- fechou | negociando | perdeu | sem_retorno | outro
  sugestao text              -- o que a Base de Conhecimento deveria ensinar
);
CREATE INDEX IF NOT EXISTS crm_objecoes_data ON public.crm_objecoes (finalizado_em DESC);
CREATE INDEX IF NOT EXISTS crm_objecoes_ticket ON public.crm_objecoes (ticket_id);

ALTER TABLE public.crm_objecoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_objecoes FROM anon, authenticated;
GRANT SELECT ON public.crm_objecoes TO authenticated;
GRANT ALL ON public.crm_objecoes TO service_role;

CREATE OR REPLACE FUNCTION public.pode_ver_comercial()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_access a
    WHERE a.user_id = (SELECT auth.uid()) AND (a.is_admin OR 'comercial' = ANY (a.modules))
  )
$$;
DROP POLICY IF EXISTS "objecoes le" ON public.crm_objecoes;
CREATE POLICY "objecoes le" ON public.crm_objecoes FOR SELECT TO authenticated
  USING (public.pode_ver_comercial());

-- Placar da aba Objeções (Comercial Gerencial): números por vendedor, sem expor as conversas.
CREATE OR REPLACE FUNCTION public.objecoes_por_vendedor(de timestamptz, ate timestamptz)
RETURNS TABLE (vendedor text, atendimentos bigint, com_objecao bigint, nota numeric,
               fechou bigint, perdeu bigint, sem_retorno bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH c AS (
    SELECT c.ticket_id, coalesce(c.vendedor, 'Sem vendedor') AS vendedor, c.analise,
           to_timestamp(nullif(c.payload #>> '{ticket,closedAt}', '')::bigint / 1000.0) AS fim
    FROM crm_conversas c
    WHERE public.pode_ver_comercial() AND c.analisado_em IS NOT NULL AND c.analise ? 'resumo'
      AND c.analise ->> 'interesse' = 'cotacao'
  )
  SELECT vendedor, count(*), count(*) FILTER (WHERE jsonb_array_length(analise -> 'objecoes') > 0),
         round(avg((analise ->> 'nota_atendimento')::numeric), 1),
         count(*) FILTER (WHERE analise ->> 'resultado' = 'fechou'),
         count(*) FILTER (WHERE analise ->> 'resultado' = 'perdeu'),
         count(*) FILTER (WHERE analise ->> 'resultado' = 'sem_retorno')
  FROM c WHERE fim >= de AND fim < ate GROUP BY vendedor
$$;
REVOKE ALL ON FUNCTION public.objecoes_por_vendedor(timestamptz, timestamptz) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.objecoes_por_vendedor(timestamptz, timestamptz) TO authenticated;

-- 21/12/2026: "carro_disponibilidade" virou duas categorias. Falta de carro nas datas (frota) separada de
-- dúvida sobre modelo/tamanho (atendimento). Reclassifica as antigas pelo texto da conversa.
UPDATE public.crm_objecoes SET categoria = CASE
  WHEN (fala_cliente || ' ' || coalesce(resposta_vendedor,'') || ' ' || coalesce(sugestao,''))
       ~* '(disponib|esgot|não temos|nao temos|sem carro|lotad|indispon|lista de espera|não há|nao ha)'
  THEN 'sem_disponibilidade' ELSE 'modelo_carro' END
WHERE categoria = 'carro_disponibilidade';
