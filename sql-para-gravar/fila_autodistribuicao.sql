-- Fila de Leads: leads que o ClickMassa entrega pela autodistribuição do chatbot.
-- Quando o cliente fica 5 min sem responder ao bot, o ClickMassa distribui direto para o comercial,
-- sem passar pela IA nem por /api/fila/proximo (confirmado pelo ClickMassa em 01/12/2026, que não
-- consegue mudar isso). Uma rotina no GitHub Actions (scripts/sync/fila-autodistribuicao.ts) acha
-- esses leads e registra aqui, para o rodízio contar o que cada vendedor realmente recebeu.
ALTER TABLE public.historico_leads ADD COLUMN IF NOT EXISTS cm_contact_id integer;
CREATE UNIQUE INDEX IF NOT EXISTS historico_leads_autodist_contato_uidx
  ON public.historico_leads (cm_contact_id, vendedor_cm_user_id)
  WHERE origem = 'Autodistribuição';

-- Registra um lead autodistribuído. Não duplica: se a IA já registrou o mesmo telefone perto desse
-- horário (6 h), ou se esse contato já foi registrado para o vendedor, não faz nada.
-- ultimo_lead_at só avança (GREATEST): um registro atrasado não passa ninguém na frente indevidamente.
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
BEGIN
  SELECT * INTO v FROM public.vendedores WHERE cm_user_id = p_cm_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'sem_vendedor'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.historico_leads h
    WHERE (h.origem = 'Autodistribuição' AND h.cm_contact_id = p_cm_contact_id
           AND h.vendedor_cm_user_id = p_cm_user_id)
       OR (v_tel IS NOT NULL
           AND regexp_replace(coalesce(h.telefone, ''), '\D', '', 'g') = v_tel
           AND h.created_at BETWEEN p_quando - interval '6 hours' AND p_quando + interval '6 hours')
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
