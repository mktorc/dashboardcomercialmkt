-- Fila de Leads: atribuição AUTOMÁTICA dos leads que ficam sem dono no ClickMassa
-- (substitui a autodistribuição do chatbot, que concentrava os leads em Mauro e Nathália).
-- O webhook do ClickMassa guarda cada "Novo atendimento" em fila_simulacao; quando o cliente fica
-- 5 min sem responder e ninguém assumiu, a fila escolhe o vendedor pelo rodízio e transfere no ClickMassa.
-- Chave geral: fila_atribuicao_config.ativo (false = só simula, como antes). Pode rodar mais de uma vez.

CREATE TABLE IF NOT EXISTS public.fila_atribuicao_config (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ativo boolean NOT NULL DEFAULT false,
  silencio_min int NOT NULL DEFAULT 5,
  varrendo_ate timestamptz NOT NULL DEFAULT 'epoch',
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.fila_atribuicao_config (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.fila_atribuicao_config ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.fila_simulacao
  ADD COLUMN IF NOT EXISTS atribuicao_status text,      -- atribuindo | transferido | erro | ignorado
  ADD COLUMN IF NOT EXISTS atribuicao_em timestamptz,
  ADD COLUMN IF NOT EXISTS atribuido_cm_user_id int,
  ADD COLUMN IF NOT EXISTS atribuicao_erro text;

-- Uma varredura por vez (evita dois avisos simultâneos transferirem o mesmo lead ou furarem o rodízio).
CREATE OR REPLACE FUNCTION public.fila_varredura_iniciar()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.fila_atribuicao_config
    SET varrendo_ate = now() + interval '90 seconds'
    WHERE id = 1 AND ativo AND varrendo_ate < now();
  RETURN FOUND;
END; $$;

CREATE OR REPLACE FUNCTION public.fila_varredura_fim()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.fila_atribuicao_config SET varrendo_ate = 'epoch' WHERE id = 1;
$$;

-- Mesmo rodízio de fila_proximo, sem gravar nada (a gravação só acontece depois que o ClickMassa aceitar).
CREATE OR REPLACE FUNCTION public.fila_escolher()
RETURNS TABLE(cm_user_id integer, nome text, motivo text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
    SELECT x.cm_user_id, x.nome, 'normal'::text FROM public.vendedores x
    WHERE public.fila_recebendo(x.ativo, x.usar_horario, x.horarios, x.forcar_ativo, x.pausado_ate)
    ORDER BY x.ultimo_lead_at ASC NULLS FIRST, x.id ASC LIMIT 1;
  IF FOUND THEN RETURN; END IF;
  RETURN QUERY
    SELECT x.cm_user_id, x.nome, 'fora_expediente'::text FROM public.vendedores x
    WHERE x.cobre_fora_expediente AND (x.pausado_ate IS NULL OR x.pausado_ate <= now())
    ORDER BY x.ultimo_lead_at ASC NULLS FIRST, x.id ASC LIMIT 1;
END; $$;

-- Registra no histórico e avança o rodízio depois da transferência feita no ClickMassa.
CREATE OR REPLACE FUNCTION public.fila_atribuido(
  p_cm_user_id integer, p_cm_contact_id integer, p_nome text, p_telefone text, p_motivo text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v public.vendedores%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.vendedores WHERE cm_user_id = p_cm_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'sem_vendedor'; END IF;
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

REVOKE ALL ON FUNCTION public.fila_varredura_iniciar(), public.fila_varredura_fim(), public.fila_escolher(),
  public.fila_atribuido(integer, integer, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fila_varredura_iniciar(), public.fila_varredura_fim(), public.fila_escolher(),
  public.fila_atribuido(integer, integer, text, text, text) TO service_role;

-- O registro da autodistribuição (fila_autodistribuido) já ignora o contato que a fila acabou de atribuir:
-- ele barra o mesmo telefone em ±6 h, seja qual for a origem.

-- Leitura sequencial dos atendimentos novos (cobre os canais sem webhook, ex.: "IA Oficial AFS").
ALTER TABLE public.fila_atribuicao_config ADD COLUMN IF NOT EXISTS ultimo_ticket_id bigint NOT NULL DEFAULT 0;

-- Uma varredura a cada ~40 s no máximo (a leitura sequencial custa algumas chamadas por passada).
CREATE OR REPLACE FUNCTION public.fila_varredura_fim()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.fila_atribuicao_config SET varrendo_ate = now() + interval '40 seconds' WHERE id = 1;
$$;
