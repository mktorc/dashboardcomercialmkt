-- CRM próprio (fase 1): base nossa para substituir o ClickMassa aos poucos.
-- Tabelas crm_v2_*: as cópias crm_leads / crm_opportunities / crm_tasks (sync do ClickMassa)
-- seguem como estão (só ganham colunas opcionais), porque Fila, Comercial e gráficos leem delas.
-- crm_v2_importar() (de hora em hora, pg_cron) traz do ClickMassa o que é novo e atualiza cards e
-- tarefas ATÉ alguém editá-los no CRM novo (editado_no_crm_em); depois disso o CRM novo manda.
-- Contatos: só entram os novos (ninguém edita contato no ClickMassa pelo painel).
-- Nada daqui grava no ClickMassa. Pode rodar este arquivo mais de uma vez.

-- 1) Acesso: módulo "crm" (ou Admin)
ALTER TABLE public.user_access DROP CONSTRAINT IF EXISTS user_access_modules_validos;
ALTER TABLE public.user_access ADD CONSTRAINT user_access_modules_validos CHECK (modules <@ ARRAY[
  'dashboard', 'comercial', 'comercial-operacional', 'comissoes', 'fila-leads', 'frota',
  'kb-comercial', 'kb-cs', 'precificacao', 'orc-clube', 'sucesso-cliente', 'crm']::text[]);

CREATE OR REPLACE FUNCTION public.pode_ver_crm()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_access a
    WHERE a.user_id = (SELECT auth.uid()) AND (a.is_admin OR 'crm' = ANY (a.modules))
  );
$$;

-- 2) Tabelas
-- Título, prioridade e fixação das tarefas do ClickMassa (o sync passa a gravar; leitores antigos ignoram).
ALTER TABLE public.crm_tasks ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE public.crm_tasks ADD COLUMN IF NOT EXISTS priority text;
ALTER TABLE public.crm_tasks ADD COLUMN IF NOT EXISTS pinned boolean;

CREATE TABLE IF NOT EXISTS public.crm_v2_funis (
  id serial PRIMARY KEY,
  nome text NOT NULL UNIQUE,
  ordem int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.crm_v2_etapas (
  id serial PRIMARY KEY,
  funil_id int NOT NULL REFERENCES public.crm_v2_funis(id) ON DELETE CASCADE,
  nome text NOT NULL,
  ordem int NOT NULL DEFAULT 0,
  clickmassa_step_id int UNIQUE
);

CREATE TABLE IF NOT EXISTS public.crm_v2_contatos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text,
  telefone text,
  email text,
  origem text,                 -- origem do lead (Google Ads, Meta...)
  primeira_conexao text,       -- canal da primeira conversa
  responsavel text,            -- atendente vinculado (nome)
  etiquetas text[] NOT NULL DEFAULT '{}',
  clickmassa_lead_id text UNIQUE,   -- 'cm-<id>' de crm_leads
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_v2_contatos_criado ON public.crm_v2_contatos (criado_em DESC);

CREATE TABLE IF NOT EXISTS public.crm_v2_oportunidades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo text NOT NULL,
  contato_id uuid REFERENCES public.crm_v2_contatos(id) ON DELETE SET NULL,
  etapa_id int NOT NULL REFERENCES public.crm_v2_etapas(id),
  valor numeric NOT NULL DEFAULT 0,
  responsavel text,
  previsao date,
  descricao text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'won', 'lost')),
  etapa_desde timestamptz NOT NULL DEFAULT now(),
  fechado_em timestamptz,
  clickmassa_id text UNIQUE,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.crm_v2_oportunidades ADD COLUMN IF NOT EXISTS editado_no_crm_em timestamptz;
CREATE INDEX IF NOT EXISTS crm_v2_oport_etapa ON public.crm_v2_oportunidades (etapa_id, status);
CREATE INDEX IF NOT EXISTS crm_v2_oport_contato ON public.crm_v2_oportunidades (contato_id);

CREATE TABLE IF NOT EXISTS public.crm_v2_tarefas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo text NOT NULL,
  tipo text,
  prioridade text NOT NULL DEFAULT 'media' CHECK (prioridade IN ('baixa', 'media', 'alta')),
  priorizada boolean NOT NULL DEFAULT false,
  vence_em timestamptz,
  concluida boolean NOT NULL DEFAULT false,
  concluida_em timestamptz,
  responsavel text,
  oportunidade_id uuid REFERENCES public.crm_v2_oportunidades(id) ON DELETE CASCADE,
  contato_id uuid REFERENCES public.crm_v2_contatos(id) ON DELETE SET NULL,
  clickmassa_id text UNIQUE,
  criado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.crm_v2_tarefas ADD COLUMN IF NOT EXISTS editado_no_crm_em timestamptz;
CREATE INDEX IF NOT EXISTS crm_v2_tarefas_abertas ON public.crm_v2_tarefas (concluida, vence_em);
CREATE INDEX IF NOT EXISTS crm_v2_tarefas_oport ON public.crm_v2_tarefas (oportunidade_id);

-- Histórico do card: notas e mudanças de etapa/status (gravadas pelo gatilho abaixo)
CREATE TABLE IF NOT EXISTS public.crm_v2_registros (
  id bigserial PRIMARY KEY,
  oportunidade_id uuid REFERENCES public.crm_v2_oportunidades(id) ON DELETE CASCADE,
  contato_id uuid REFERENCES public.crm_v2_contatos(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('nota', 'etapa', 'status')),
  texto text NOT NULL,
  autor text,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_v2_registros_oport ON public.crm_v2_registros (oportunidade_id, criado_em DESC);

-- 3) Gatilhos. Edição feita por uma pessoa logada (auth.uid() presente) marca editado_no_crm_em,
-- e a importação para de mexer na linha. A importação (pg_cron, sem usuário) não marca.
-- Troca de etapa zera "dias na etapa"; ganhar/perder marca o fechamento; os dois viram registro.
CREATE OR REPLACE FUNCTION public.crm_v2_oport_mudou()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE autor text := coalesce((SELECT email FROM auth.users WHERE id = auth.uid()), 'ClickMassa');
BEGIN
  NEW.atualizado_em := now();
  IF auth.uid() IS NOT NULL THEN NEW.editado_no_crm_em := now(); END IF;
  IF NEW.etapa_id IS DISTINCT FROM OLD.etapa_id THEN
    NEW.etapa_desde := now();
    INSERT INTO crm_v2_registros (oportunidade_id, tipo, texto, autor)
    SELECT NEW.id, 'etapa', 'Etapa: ' || a.nome || ' → ' || b.nome, autor
    FROM crm_v2_etapas a, crm_v2_etapas b WHERE a.id = OLD.etapa_id AND b.id = NEW.etapa_id;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.fechado_em IS NOT DISTINCT FROM OLD.fechado_em THEN
      NEW.fechado_em := CASE WHEN NEW.status = 'open' THEN NULL ELSE now() END;
    END IF;
    INSERT INTO crm_v2_registros (oportunidade_id, tipo, texto, autor)
    VALUES (NEW.id, 'status',
      CASE NEW.status WHEN 'won' THEN 'Marcado como ganho' WHEN 'lost' THEN 'Marcado como perdido'
        ELSE 'Reaberto' END, autor);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_v2_oport_mudou ON public.crm_v2_oportunidades;
CREATE TRIGGER crm_v2_oport_mudou BEFORE UPDATE ON public.crm_v2_oportunidades
  FOR EACH ROW EXECUTE FUNCTION public.crm_v2_oport_mudou();

CREATE OR REPLACE FUNCTION public.crm_v2_tarefa_mudou()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN NEW.editado_no_crm_em := now(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_v2_tarefa_mudou ON public.crm_v2_tarefas;
CREATE TRIGGER crm_v2_tarefa_mudou BEFORE UPDATE ON public.crm_v2_tarefas
  FOR EACH ROW EXECUTE FUNCTION public.crm_v2_tarefa_mudou();

-- 4) Permissões: quem tem o módulo lê, cria e edita. Sem exclusão na fase 1.
ALTER TABLE public.crm_v2_funis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_v2_etapas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_v2_contatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_v2_oportunidades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_v2_tarefas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_v2_registros ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.crm_v2_funis, public.crm_v2_etapas, public.crm_v2_contatos,
  public.crm_v2_oportunidades, public.crm_v2_tarefas, public.crm_v2_registros TO service_role;
GRANT SELECT ON public.crm_v2_funis, public.crm_v2_etapas TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.crm_v2_contatos, public.crm_v2_oportunidades,
  public.crm_v2_tarefas TO authenticated;
GRANT SELECT, INSERT ON public.crm_v2_registros TO authenticated;
GRANT USAGE ON SEQUENCE public.crm_v2_registros_id_seq TO authenticated, service_role;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['crm_v2_funis', 'crm_v2_etapas', 'crm_v2_contatos',
    'crm_v2_oportunidades', 'crm_v2_tarefas', 'crm_v2_registros'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "crm ler" ON public.%I', t);
    EXECUTE format('CREATE POLICY "crm ler" ON public.%I FOR SELECT TO authenticated USING (public.pode_ver_crm())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['crm_v2_contatos', 'crm_v2_oportunidades', 'crm_v2_tarefas', 'crm_v2_registros'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "crm criar" ON public.%I', t);
    EXECUTE format('CREATE POLICY "crm criar" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.pode_ver_crm())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['crm_v2_contatos', 'crm_v2_oportunidades', 'crm_v2_tarefas'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "crm editar" ON public.%I', t);
    EXECUTE format('CREATE POLICY "crm editar" ON public.%I FOR UPDATE TO authenticated USING (public.pode_ver_crm()) WITH CHECK (public.pode_ver_crm())', t);
  END LOOP;
END $$;

-- 5) Funis e etapas como estão no ClickMassa (lido em 22/12/2026 por GET /pipelines e /pipeline-step).
-- O sync de oportunidades só sabe "etapa <= 6 é Comercial"; por isso a estrutura vem fixa daqui.
INSERT INTO public.crm_v2_funis (nome, ordem) VALUES
  ('Comercial', 1), ('Sucesso do Cliente', 2), ('Agências', 3), ('Testes comerciais', 4)
ON CONFLICT (nome) DO UPDATE SET ordem = EXCLUDED.ordem;
WITH real (step, funil, nome, ordem) AS (VALUES
  (234, 'Comercial', 'ORC CLUB', 1), (3, 'Comercial', 'Aguardando Proposta', 2),
  (4, 'Comercial', 'Proposta enviada', 3), (5, 'Comercial', 'Agencia de viagem', 4),
  (6, 'Comercial', 'Aguardando pagamento do sinal', 5),
  (7, 'Sucesso do Cliente', 'NOVAS RESERVAS', 1), (8, 'Sucesso do Cliente', 'BOAS VINDAS', 2),
  (9, 'Sucesso do Cliente', 'PREVIA DA VIAGEM', 3), (10, 'Sucesso do Cliente', 'CHEGADA (D, D + 1)', 4),
  (11, 'Sucesso do Cliente', 'RESERVA EM ANDAMENTO', 5), (12, 'Sucesso do Cliente', 'SAIDA (D, D + 1)', 6),
  (13, 'Sucesso do Cliente', 'RESERVA CONCLUIDA', 7), (14, 'Sucesso do Cliente', 'RESERVA CANCELADA', 8),
  (194, 'Agências', 'Onboarding', 1), (195, 'Agências', 'Agencias Habilitadas', 2),
  (196, 'Agências', 'Proposta em Acomp.', 3), (197, 'Agências', 'Aguardando Dados/Pagamento', 4),
  (198, 'Agências', 'RA C/ Dados Pendentes', 5), (199, 'Agências', 'Reservas Criadas', 6),
  (192, 'Testes comerciais', 'GRUPO A', 1), (193, 'Testes comerciais', 'GRUPO B', 2))
INSERT INTO public.crm_v2_etapas (funil_id, nome, ordem, clickmassa_step_id)
SELECT f.id, r.nome, r.ordem, r.step FROM real r JOIN public.crm_v2_funis f ON f.nome = r.funil
ON CONFLICT (clickmassa_step_id) DO UPDATE
  SET funil_id = EXCLUDED.funil_id, nome = EXCLUDED.nome, ordem = EXCLUDED.ordem;

-- 6) Importação do ClickMassa (das cópias já sincronizadas).
CREATE OR REPLACE FUNCTION public.crm_v2_importar()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n_eta int; n_con int; n_opo int; n_tar int;
BEGIN
  -- Etapa nova criada no ClickMassa: entra no fim do funil que o sync aponta (conferir depois).
  INSERT INTO crm_v2_etapas (funil_id, nome, ordem, clickmassa_step_id)
  SELECT DISTINCT ON (o.pipeline_step_id) f.id, o.stage_name, 100 + o.pipeline_step_id, o.pipeline_step_id
  FROM crm_opportunities o JOIN crm_v2_funis f ON f.nome = o.pipeline_name
  WHERE o.pipeline_step_id IS NOT NULL AND o.stage_name IS NOT NULL
  ORDER BY o.pipeline_step_id, o.updated_at DESC
  ON CONFLICT (clickmassa_step_id) DO NOTHING;
  GET DIAGNOSTICS n_eta = ROW_COUNT;

  INSERT INTO crm_v2_contatos (nome, telefone, email, origem, primeira_conexao, responsavel,
    clickmassa_lead_id, criado_em, atualizado_em)
  SELECT name, phone, email, lead_origin, first_connection_name, seller_name,
    lead_id, created_at, updated_at
  FROM crm_leads WHERE lead_id LIKE 'cm-%'
  ON CONFLICT (clickmassa_lead_id) DO NOTHING;
  GET DIAGNOSTICS n_con = ROW_COUNT;

  -- Novos entram; os já importados acompanham o ClickMassa enquanto ninguém os editou aqui.
  -- O IS DISTINCT FROM evita regravar as 12 mil linhas a cada hora.
  INSERT INTO crm_v2_oportunidades AS v (titulo, contato_id, etapa_id, valor, responsavel, status,
    etapa_desde, fechado_em, clickmassa_id, criado_em, atualizado_em)
  SELECT coalesce(o.name, 'Sem nome'), c.id, e.id, coalesce(o.value, 0), o.seller_name,
    CASE WHEN o.status IN ('open', 'won', 'lost') THEN o.status ELSE 'open' END,
    o.updated_at, CASE WHEN o.status IN ('won', 'lost') THEN o.updated_at END,
    o.opportunity_id, o.created_at, o.updated_at
  FROM crm_opportunities o
  JOIN crm_v2_etapas e ON e.clickmassa_step_id = o.pipeline_step_id
  LEFT JOIN crm_v2_contatos c ON c.clickmassa_lead_id = o.lead_id
  ON CONFLICT (clickmassa_id) DO UPDATE
    SET titulo = EXCLUDED.titulo, contato_id = EXCLUDED.contato_id, etapa_id = EXCLUDED.etapa_id,
      valor = EXCLUDED.valor, responsavel = EXCLUDED.responsavel, status = EXCLUDED.status,
      fechado_em = EXCLUDED.fechado_em
    WHERE v.editado_no_crm_em IS NULL
      AND (v.titulo, v.contato_id, v.etapa_id, v.valor, v.responsavel, v.status)
        IS DISTINCT FROM (EXCLUDED.titulo, EXCLUDED.contato_id, EXCLUDED.etapa_id, EXCLUDED.valor,
          EXCLUDED.responsavel, EXCLUDED.status);
  GET DIAGNOSTICS n_opo = ROW_COUNT;

  INSERT INTO crm_v2_tarefas AS v (titulo, prioridade, priorizada, vence_em, concluida, concluida_em,
    responsavel, oportunidade_id, contato_id, clickmassa_id, criado_em)
  SELECT coalesce(nullif(trim(t.title), ''), 'Tarefa do ClickMassa'),
    CASE WHEN t.priority IN ('baixa', 'media', 'alta') THEN t.priority ELSE 'media' END,
    coalesce(t.pinned, false), coalesce(t.due_at, t.due_date::timestamptz), t.completed,
    t.completed_at, t.user_name, o.id, c.id, t.task_id, t.created_at
  FROM crm_tasks t
  LEFT JOIN crm_v2_oportunidades o ON o.clickmassa_id = t.opportunity_id
  LEFT JOIN crm_v2_contatos c ON c.clickmassa_lead_id = t.lead_id
  ON CONFLICT (clickmassa_id) DO UPDATE
    SET titulo = EXCLUDED.titulo, prioridade = EXCLUDED.prioridade, priorizada = EXCLUDED.priorizada,
      vence_em = EXCLUDED.vence_em, concluida = EXCLUDED.concluida,
      concluida_em = EXCLUDED.concluida_em, responsavel = EXCLUDED.responsavel
    WHERE v.editado_no_crm_em IS NULL
      AND (v.titulo, v.prioridade, v.priorizada, v.vence_em, v.concluida, v.concluida_em, v.responsavel)
        IS DISTINCT FROM (EXCLUDED.titulo, EXCLUDED.prioridade, EXCLUDED.priorizada, EXCLUDED.vence_em,
          EXCLUDED.concluida, EXCLUDED.concluida_em, EXCLUDED.responsavel);
  GET DIAGNOSTICS n_tar = ROW_COUNT;

  RETURN jsonb_build_object('etapas_novas', n_eta, 'contatos_novos', n_con,
    'oportunidades', n_opo, 'tarefas', n_tar);
END $$;
REVOKE ALL ON FUNCTION public.crm_v2_importar() FROM PUBLIC, anon, authenticated;

SELECT public.crm_v2_importar();

-- 7) Roda sozinha de hora em hora enquanto os dois sistemas convivem.
SELECT cron.unschedule('crm-v2-importar') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'crm-v2-importar');
SELECT cron.schedule('crm-v2-importar', '17 * * * *', 'SELECT public.crm_v2_importar()');
