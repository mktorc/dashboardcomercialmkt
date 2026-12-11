-- Pesquisa de satisfação do COMERCIAL (ClickMassa).
-- Quando o card do funil Comercial vai para Ganho, a automação encerra a conversa do cliente com o
-- motivo 312 "Encerramento (Pesquisa) Comercial", como o vendedor faz na tela. É esse encerramento
-- que dispara o fluxo 70/78 "Avaliação Comercial" (nota 1–5 → n8n).
-- Só encerra se a conversa ainda estiver ABERTA na fila Comercial (7). Já transferida para o CS ou
-- encerrada: não mexe, e o card aparece em "Ganhos sem pesquisa do comercial".
-- Roda no GitHub Actions a cada 15 min (scripts/sync/pesquisa-comercial.ts).
-- Começa DESLIGADA e em modo teste (só o card 26713, do contato de teste). Pode rodar mais de uma vez.
-- Depende de sucesso_cliente_automacao.sql (funções pode_ver_sucesso_cliente e e_admin).

-- 1) Configuração (uma linha)
CREATE TABLE IF NOT EXISTS public.com_pesquisa_config (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ativo boolean NOT NULL DEFAULT false,            -- desligada: só simula
  modo_teste boolean NOT NULL DEFAULT true,        -- ligado: encerra de verdade só os cards de teste
  teste_opportunity_ids int[] NOT NULL DEFAULT '{26713}',
  ligado_em date,                                  -- corte: só cards ganhos a partir deste dia
  ultima_execucao timestamptz,
  ultimo_resumo jsonb,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.com_pesquisa_config (id) VALUES (1) ON CONFLICT DO NOTHING;

-- 2) Um registro por card ganho que a automação olhou (decisão final; não repete)
CREATE TABLE IF NOT EXISTS public.com_pesquisa_log (
  id bigserial PRIMARY KEY,
  opportunity_id text NOT NULL,
  nome text,
  vendedor text,
  contact_id bigint,
  ticket_id bigint,
  ganho_em date,
  situacao text NOT NULL,       -- enviada | simulada | ja_transferida | ja_encerrada | sem_conversa | erro
  motivo text,
  modo text NOT NULL,           -- real | teste | simulacao
  criado_em timestamptz NOT NULL DEFAULT now()
);
-- Uma decisão final por card (erro e simulação podem repetir).
CREATE UNIQUE INDEX IF NOT EXISTS com_pesquisa_log_unico
  ON public.com_pesquisa_log (opportunity_id)
  WHERE situacao IN ('enviada', 'ja_transferida', 'ja_encerrada', 'sem_conversa');
CREATE INDEX IF NOT EXISTS com_pesquisa_log_criado ON public.com_pesquisa_log (criado_em DESC);

-- 3) Acesso: quem vê o Sucesso do Cliente lê; só Admin muda a configuração.
ALTER TABLE public.com_pesquisa_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.com_pesquisa_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.com_pesquisa_config, public.com_pesquisa_log FROM anon, authenticated;
GRANT ALL ON public.com_pesquisa_config, public.com_pesquisa_log TO service_role;
GRANT USAGE ON SEQUENCE public.com_pesquisa_log_id_seq TO service_role;
GRANT SELECT ON public.com_pesquisa_config, public.com_pesquisa_log TO authenticated;
GRANT UPDATE (ativo, modo_teste, teste_opportunity_ids, ligado_em, atualizado_em)
  ON public.com_pesquisa_config TO authenticated;

DROP POLICY IF EXISTS "com config read" ON public.com_pesquisa_config;
CREATE POLICY "com config read" ON public.com_pesquisa_config FOR SELECT TO authenticated
  USING (public.pode_ver_sucesso_cliente());
DROP POLICY IF EXISTS "com config update" ON public.com_pesquisa_config;
CREATE POLICY "com config update" ON public.com_pesquisa_config FOR UPDATE TO authenticated
  USING (public.e_admin()) WITH CHECK (public.e_admin());
DROP POLICY IF EXISTS "com log read" ON public.com_pesquisa_log;
CREATE POLICY "com log read" ON public.com_pesquisa_log FOR SELECT TO authenticated
  USING (public.pode_ver_sucesso_cliente());

-- Ao ligar de verdade pela primeira vez, grava o dia do corte (hoje em Orlando).
CREATE OR REPLACE FUNCTION public.com_pesquisa_config_corte()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.ativo AND NOT NEW.modo_teste AND NEW.ligado_em IS NULL THEN
    NEW.ligado_em := (now() AT TIME ZONE 'America/New_York')::date;
  END IF;
  NEW.atualizado_em := now();
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS com_pesquisa_config_corte ON public.com_pesquisa_config;
CREATE TRIGGER com_pesquisa_config_corte BEFORE UPDATE ON public.com_pesquisa_config
  FOR EACH ROW EXECUTE FUNCTION public.com_pesquisa_config_corte();
