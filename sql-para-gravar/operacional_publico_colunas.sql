-- Comercial Operacional sem login: a página passou a ler colunas que o visitante não tem permissão de ver,
-- e por isso mostra "Não foi possível carregar os dados comerciais agora".
-- ATENÇÃO: libera estas colunas para qualquer pessoa, sem login (as demais das mesmas tabelas já são públicas).
GRANT SELECT (task_id, opportunity_id, due_at) ON public.crm_tasks TO anon;
GRANT SELECT (delayed_tasks) ON public.crm_opportunities TO anon;
-- Só para ordenar a leitura; sem isso a ocupação pública cai no cálculo antigo e dá números diferentes.
GRANT SELECT (reservation_id, seq) ON public.reservation_segments TO anon;

-- Origem do lead para o filtro de agências: só código e origem, sem nome, telefone ou e-mail.
-- A view ignora a RLS de crm_leads de propósito. O REVOKE é obrigatório: view simples aceita escrita,
-- e o padrão do Supabase daria ao visitante permissão de alterar crm_leads por ela.
CREATE OR REPLACE VIEW public.crm_lead_origins AS
  SELECT lead_id, lead_origin FROM public.crm_leads WHERE lead_origin IS NOT NULL;
REVOKE ALL ON public.crm_lead_origins FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.crm_lead_origins TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
