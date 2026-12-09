-- Automação do funil Sucesso do Cliente (ClickMassa, pipeline 3).
-- O painel lê "data e hora de entrega" e "data e hora de retorno" (campos do contato no ClickMassa)
-- e move o card de etapa: Prévia, Chegada, Andamento, Saída, Concluída e Ganho. As pesquisas
-- ficam nos fluxos do próprio ClickMassa (gatilho "Card no Pipeline" + Espera + Template).
-- Roda no GitHub Actions logo depois da sincronização de oportunidades (scripts/sync/sucesso-cliente.ts).
-- Começa DESLIGADA e em modo teste (só o card 26726 é movido de verdade). Pode rodar mais de uma vez.

-- 1) (as datas são lidas direto do ClickMassa a cada execução, nada muda em crm_opportunities)

-- 2) Configuração (uma linha)
CREATE TABLE IF NOT EXISTS public.cs_automacao_config (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ativo boolean NOT NULL DEFAULT false,            -- chave geral: desligada, só simula
  modo_teste boolean NOT NULL DEFAULT true,        -- ligado: move de verdade só os cards de teste
  teste_opportunity_ids int[] NOT NULL DEFAULT '{26726}',
  ligado_em date,                                  -- corte: só reservas com entrega a partir deste dia
  previa_dias_antes int NOT NULL DEFAULT 7 CHECK (previa_dias_antes BETWEEN 1 AND 60),
  ganho_dias_apos_retorno int NOT NULL DEFAULT 3 CHECK (ganho_dias_apos_retorno BETWEEN 2 AND 60),
  ultima_execucao timestamptz,
  ultimo_resumo jsonb,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.cs_automacao_config (id) VALUES (1) ON CONFLICT DO NOTHING;

-- 3) Situação de cada card aberto a cada execução (a tela mostra "moveria", "sem data" etc.)
CREATE TABLE IF NOT EXISTS public.cs_automacao_previa (
  opportunity_id text PRIMARY KEY,
  lead_id text,
  nome text,
  etapa_atual int,
  etapa_alvo int,
  status_alvo text,             -- open | won
  entrega date,
  retorno date,
  entrega_raw text,
  retorno_raw text,
  situacao text NOT NULL,       -- mover | em_dia | sem_data | ilegivel | suspeita | duplicado | antes_do_corte
  motivo text,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- 4) Histórico de movimentos (reais e simulados)
CREATE TABLE IF NOT EXISTS public.cs_automacao_log (
  id bigserial PRIMARY KEY,
  opportunity_id text NOT NULL,
  nome text,
  de_etapa int,
  para_etapa int NOT NULL,
  para_status text NOT NULL DEFAULT 'open',
  entrega date,
  retorno date,
  modo text NOT NULL,           -- real | teste
  resultado text NOT NULL,      -- ok | erro
  erro text,
  criado_em timestamptz NOT NULL DEFAULT now()
);
-- Nunca move o mesmo card duas vezes para o mesmo destino (mesmo que a equipe o puxe de volta).
CREATE UNIQUE INDEX IF NOT EXISTS cs_automacao_log_unico
  ON public.cs_automacao_log (opportunity_id, para_etapa, para_status) WHERE resultado = 'ok';
CREATE INDEX IF NOT EXISTS cs_automacao_log_criado ON public.cs_automacao_log (criado_em DESC);

-- 5) Acesso: quem tem o módulo "Sucesso do Cliente" (ou Admin) lê; só Admin muda a configuração.
ALTER TABLE public.user_access DROP CONSTRAINT IF EXISTS user_access_modules_validos;
ALTER TABLE public.user_access ADD CONSTRAINT user_access_modules_validos CHECK (modules <@ ARRAY[
  'dashboard', 'comercial', 'comercial-operacional', 'comissoes', 'fila-leads', 'frota',
  'kb-comercial', 'kb-cs', 'precificacao', 'orc-clube', 'sucesso-cliente']::text[]);

CREATE OR REPLACE FUNCTION public.pode_ver_sucesso_cliente()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_access a
    WHERE a.user_id = (SELECT auth.uid()) AND (a.is_admin OR 'sucesso-cliente' = ANY (a.modules))
  )
$$;
CREATE OR REPLACE FUNCTION public.e_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_access a WHERE a.user_id = (SELECT auth.uid()) AND a.is_admin)
$$;

ALTER TABLE public.cs_automacao_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cs_automacao_previa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cs_automacao_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cs_automacao_config, public.cs_automacao_previa, public.cs_automacao_log
  FROM anon, authenticated;
GRANT ALL ON public.cs_automacao_config, public.cs_automacao_previa, public.cs_automacao_log TO service_role;
GRANT USAGE ON SEQUENCE public.cs_automacao_log_id_seq TO service_role;
GRANT SELECT ON public.cs_automacao_config, public.cs_automacao_previa, public.cs_automacao_log TO authenticated;
GRANT UPDATE (ativo, modo_teste, teste_opportunity_ids, ligado_em, previa_dias_antes,
  ganho_dias_apos_retorno, atualizado_em) ON public.cs_automacao_config TO authenticated;

DROP POLICY IF EXISTS "cs config read" ON public.cs_automacao_config;
CREATE POLICY "cs config read" ON public.cs_automacao_config FOR SELECT TO authenticated
  USING (public.pode_ver_sucesso_cliente());
DROP POLICY IF EXISTS "cs config update" ON public.cs_automacao_config;
CREATE POLICY "cs config update" ON public.cs_automacao_config FOR UPDATE TO authenticated
  USING (public.e_admin()) WITH CHECK (public.e_admin());
DROP POLICY IF EXISTS "cs previa read" ON public.cs_automacao_previa;
CREATE POLICY "cs previa read" ON public.cs_automacao_previa FOR SELECT TO authenticated
  USING (public.pode_ver_sucesso_cliente());
DROP POLICY IF EXISTS "cs log read" ON public.cs_automacao_log;
CREATE POLICY "cs log read" ON public.cs_automacao_log FOR SELECT TO authenticated
  USING (public.pode_ver_sucesso_cliente());

-- Ao ligar pela primeira vez, grava o dia do corte (hoje em Orlando) se ninguém informou.
CREATE OR REPLACE FUNCTION public.cs_automacao_config_corte()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.ativo AND NOT NEW.modo_teste AND NEW.ligado_em IS NULL THEN
    NEW.ligado_em := (now() AT TIME ZONE 'America/New_York')::date;
  END IF;
  NEW.atualizado_em := now();
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS cs_automacao_config_corte ON public.cs_automacao_config;
CREATE TRIGGER cs_automacao_config_corte BEFORE UPDATE ON public.cs_automacao_config
  FOR EACH ROW EXECUTE FUNCTION public.cs_automacao_config_corte();
