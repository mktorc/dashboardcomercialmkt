-- CRM próprio: cadastros das Configurações (etiquetas, motivos, mensagens rápidas, origens, canais...).
-- Uma tabela para todos, separados por "tipo". Preenchida uma vez a partir do ClickMassa por
-- scripts/crm-importar-cadastros.ts (só GET; sem segredos: nada de session/qrcode/apiConfig).
-- Horário de atendimento: tipo 'horario', uma linha por dia da semana (extra = turnos).
-- Quem tem o módulo lê; só Admin cria e edita. Depende de crm_proprio.sql. Pode rodar mais de uma vez.

CREATE TABLE IF NOT EXISTS public.crm_v2_cadastros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL,
  nome text NOT NULL,
  texto text,                  -- descrição, mensagem, URL... (depende do tipo)
  cor text,
  ativo boolean NOT NULL DEFAULT true,
  ordem int NOT NULL DEFAULT 0,
  extra jsonb NOT NULL DEFAULT '{}',
  clickmassa_id text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tipo, clickmassa_id)
);
CREATE INDEX IF NOT EXISTS crm_v2_cadastros_tipo ON public.crm_v2_cadastros (tipo, ordem, nome);

ALTER TABLE public.crm_v2_cadastros ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.crm_v2_cadastros TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.crm_v2_cadastros TO authenticated;
DROP POLICY IF EXISTS "crm cad ler" ON public.crm_v2_cadastros;
CREATE POLICY "crm cad ler" ON public.crm_v2_cadastros FOR SELECT TO authenticated
  USING (public.pode_ver_crm());
DROP POLICY IF EXISTS "crm cad criar" ON public.crm_v2_cadastros;
CREATE POLICY "crm cad criar" ON public.crm_v2_cadastros FOR INSERT TO authenticated
  WITH CHECK (public.e_admin());
DROP POLICY IF EXISTS "crm cad editar" ON public.crm_v2_cadastros;
CREATE POLICY "crm cad editar" ON public.crm_v2_cadastros FOR UPDATE TO authenticated
  USING (public.e_admin()) WITH CHECK (public.e_admin());

-- Horário padrão (igual ao do ClickMassa em 22/12/2026: todos os dias 08-12 e 14-18).
INSERT INTO public.crm_v2_cadastros (tipo, nome, ordem, extra, clickmassa_id)
SELECT 'horario', d.nome, d.n, '{"modo":"aberto","turnos":[["08:00","12:00"],["14:00","18:00"]]}', 'dia-' || d.n
FROM (VALUES (0, 'Domingo'), (1, 'Segunda-feira'), (2, 'Terça-feira'), (3, 'Quarta-feira'),
  (4, 'Quinta-feira'), (5, 'Sexta-feira'), (6, 'Sábado')) d(n, nome)
ON CONFLICT (tipo, clickmassa_id) DO NOTHING;
