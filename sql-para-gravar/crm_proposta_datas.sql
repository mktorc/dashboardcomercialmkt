-- Datas da viagem pedidas em cada oportunidade do funil Comercial do ClickMassa (campos do contato
-- "data e hora de entrega/retorno", "categoria", "local de entrega"), para medir a procura futura por data,
-- inclusive das propostas perdidas. Gravado pelo sync de oportunidades (/api/public/sync/clickmassa-opportunities),
-- sem chamadas extras ao ClickMassa: ele já lê a oportunidade inteira. O campo é preenchido pelo vendedor
-- ao montar a proposta (~metade das "Proposta enviada" em 10/12/2026).
CREATE TABLE IF NOT EXISTS public.crm_proposta_datas (
  opportunity_id text PRIMARY KEY,
  lead_id text,
  status text,
  stage_name text,
  pipeline_step_id integer,
  categoria text,
  local_entrega text,
  local_retorno text,
  -- Dia da retirada/devolução lido do campo (null quando o texto não dá para ler; o original fica em *_raw).
  entrega date,
  retorno date,
  entrega_raw text,
  retorno_raw text,
  opp_created_at timestamptz,
  opp_updated_at timestamptz,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_proposta_datas_entrega_idx ON public.crm_proposta_datas (entrega);

ALTER TABLE public.crm_proposta_datas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "leitura autenticada" ON public.crm_proposta_datas;
CREATE POLICY "leitura autenticada" ON public.crm_proposta_datas
  FOR SELECT TO authenticated USING (true);
