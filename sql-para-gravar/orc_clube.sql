-- ORC Clube: programa de indicação (LP em ~/orc-clube, painel na aba "ORC Clube" do dashboard).
-- A LP manda o formulário para /api/public/clube/inscricao, que chama clube_registrar() com a service role.
-- O navegador nunca escreve nas tabelas. Leitura e mudança de status: só usuários com o módulo orc-clube (ou Admin).
-- Rodar no SQL Editor do Supabase (idempotente).

BEGIN;

-- 1) Módulo novo no controle de acesso
ALTER TABLE public.user_access DROP CONSTRAINT IF EXISTS user_access_modules_validos;
ALTER TABLE public.user_access ADD CONSTRAINT user_access_modules_validos CHECK (
  modules <@ ARRAY['dashboard','comercial','comercial-operacional','comissoes','fila-leads','frota',
                   'kb-comercial','kb-cs','precificacao','orc-clube']::text[]
);

CREATE OR REPLACE FUNCTION public.pode_ver_clube()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_access a
    WHERE a.user_id = (SELECT auth.uid()) AND (a.is_admin OR 'orc-clube' = ANY (a.modules))
  )
$$;

-- 2) Participantes (pessoa indicadora)
CREATE TABLE IF NOT EXISTS public.clube_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE,                    -- ORC-7K2F
  nome text NOT NULL,
  whatsapp text NOT NULL UNIQUE,                  -- formato internacional, só dígitos (5511987654321)
  email text,                                     -- opcional desde 09/12/2026 (saiu do formulário)
  vinculo text NOT NULL CHECK (vinculo IN ('ja_alugou', 'reserva_futura')),
  reserva_ref text,                               -- código ou data da reserva (opcional)
  aceite_regulamento_at timestamptz NOT NULL,
  aceite_privacidade_at timestamptz NOT NULL,
  novidades boolean NOT NULL DEFAULT false,
  novidades_at timestamptz,
  origem text,                                    -- canal do first-touch (ex.: instagram / paid_social)
  first_touch jsonb,                              -- utm_*, gclid, fbclid, referrer, landing, ts
  last_touch jsonb,
  envios integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3) Indicações (pessoa indicada)
CREATE TABLE IF NOT EXISTS public.clube_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id uuid NOT NULL REFERENCES public.clube_participants(id) ON DELETE CASCADE,
  nome text NOT NULL,
  telefone text NOT NULL UNIQUE,                  -- formato internacional, só dígitos
  periodo_viagem text,                            -- AAAA-MM (opcional)
  status text NOT NULL DEFAULT 'recebida'
    CHECK (status IN ('recebida', 'em_contato', 'locacao_confirmada', 'invalida')),
  motivo_invalidacao text,
  locacao_data date,                              -- data em que a pessoa indicada fechou a locação
  locacao_valor numeric(10, 2),                   -- valor líquido da locação (US$)
  trimestre text GENERATED ALWAYS AS (
    CASE WHEN locacao_data IS NULL THEN NULL
         ELSE extract(year FROM locacao_data)::int::text || '-T' || extract(quarter FROM locacao_data)::int::text
    END
  ) STORED,                                       -- trimestre de apuração (Top Indicador)
  premio_liberado_at date,                        -- quando o prêmio foi disponibilizado (vale 6 meses)
  observacao text,
  origem text,                                    -- canal do last-touch no envio
  event_id text,                                  -- envio que registrou a indicação
  status_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clube_referrals_invalida_motivo CHECK (status <> 'invalida' OR coalesce(btrim(motivo_invalidacao), '') <> '')
);
CREATE INDEX IF NOT EXISTS clube_referrals_participant_idx ON public.clube_referrals (participant_id);
CREATE INDEX IF NOT EXISTS clube_referrals_created_idx ON public.clube_referrals (created_at DESC);

-- 4) Eventos do servidor (um por envio) e limite de envios
CREATE TABLE IF NOT EXISTS public.clube_tracking_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id text NOT NULL UNIQUE,
  participant_id uuid REFERENCES public.clube_participants(id) ON DELETE CASCADE,
  evento text NOT NULL,                           -- generate_lead
  n_indicados integer,
  utm_source text, utm_medium text, utm_campaign text, utm_content text, utm_term text,
  gclid text, fbclid text, fbp text, fbc text,
  referrer text, landing_url text,
  first_touch jsonb, last_touch jsonb,
  user_agent text,
  meta_capi_status text,                          -- enviado | erro | desligado
  webhook_status text,                            -- enviado | erro | desligado
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.clube_rate_limit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chave text NOT NULL,                            -- ip:<sha256> ou tel:<dígitos>
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clube_rate_limit_idx ON public.clube_rate_limit (chave, created_at DESC);

-- 5) updated_at / status_at
CREATE OR REPLACE FUNCTION public.clube_touch()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_TABLE_NAME = 'clube_referrals' AND NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.status_at := now();
    IF NEW.status <> 'invalida' THEN NEW.motivo_invalidacao := NULL; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS clube_participants_touch ON public.clube_participants;
CREATE TRIGGER clube_participants_touch BEFORE UPDATE ON public.clube_participants
  FOR EACH ROW EXECUTE FUNCTION public.clube_touch();
DROP TRIGGER IF EXISTS clube_referrals_touch ON public.clube_referrals;
CREATE TRIGGER clube_referrals_touch BEFORE UPDATE ON public.clube_referrals
  FOR EACH ROW EXECUTE FUNCTION public.clube_touch();

-- 6) Acesso: público não lê nada; painel lê tudo e muda só os campos de acompanhamento
ALTER TABLE public.clube_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clube_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clube_tracking_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clube_rate_limit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clube_participants, public.clube_referrals, public.clube_tracking_events,
  public.clube_rate_limit FROM anon, authenticated;
GRANT ALL ON public.clube_participants, public.clube_referrals, public.clube_tracking_events,
  public.clube_rate_limit TO service_role;
GRANT SELECT ON public.clube_participants, public.clube_referrals, public.clube_tracking_events TO authenticated;
GRANT UPDATE (status, motivo_invalidacao, locacao_data, locacao_valor, premio_liberado_at, observacao)
  ON public.clube_referrals TO authenticated;

DROP POLICY IF EXISTS "clube participants read" ON public.clube_participants;
CREATE POLICY "clube participants read" ON public.clube_participants FOR SELECT TO authenticated
  USING (public.pode_ver_clube());
DROP POLICY IF EXISTS "clube referrals read" ON public.clube_referrals;
CREATE POLICY "clube referrals read" ON public.clube_referrals FOR SELECT TO authenticated
  USING (public.pode_ver_clube());
DROP POLICY IF EXISTS "clube referrals update" ON public.clube_referrals;
CREATE POLICY "clube referrals update" ON public.clube_referrals FOR UPDATE TO authenticated
  USING (public.pode_ver_clube()) WITH CHECK (public.pode_ver_clube());
DROP POLICY IF EXISTS "clube events read" ON public.clube_tracking_events;
CREATE POLICY "clube events read" ON public.clube_tracking_events FOR SELECT TO authenticated
  USING (public.pode_ver_clube());

-- 7) Registro de um envio (tudo ou nada). Chamado só pela rota do servidor (service role).
--    p: { nome, whatsapp, email, vinculo, reserva_ref, novidades, origem, origem_last, first_touch, last_touch,
--         event_id, indicados: [{ nome, telefone, periodo_viagem }] }
--    Retorno: { ok: true, codigo, participant_id, novo, indicados: [{ id, nome }] }
--          ou { ok: false, erros: [{ index, motivo }] } (index = posição do indicado; motivo interno, não vai à tela)
CREATE OR REPLACE FUNCTION public.clube_registrar(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_whats text := p->>'whatsapp';
  v_part public.clube_participants%ROWTYPE;
  v_novo boolean := false;
  v_codigo text;
  v_alfabeto text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_erros jsonb := '[]'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_ind jsonb;
  v_tel text;
  v_id uuid;
  i int := 0;
  k int;
BEGIN
  IF p->'indicados' IS NULL OR jsonb_typeof(p->'indicados') <> 'array' OR jsonb_array_length(p->'indicados') = 0 THEN
    RETURN jsonb_build_object('ok', false, 'erros', jsonb_build_array(jsonb_build_object('index', -1, 'motivo', 'sem_indicados')));
  END IF;

  -- Confere todos os indicados antes de gravar
  FOR v_ind IN SELECT * FROM jsonb_array_elements(p->'indicados') LOOP
    v_tel := v_ind->>'telefone';
    IF v_tel = v_whats THEN
      v_erros := v_erros || jsonb_build_object('index', i, 'motivo', 'auto_indicacao');
    ELSIF EXISTS (SELECT 1 FROM public.clube_referrals WHERE telefone = v_tel) THEN
      v_erros := v_erros || jsonb_build_object('index', i, 'motivo', 'ja_indicado');
    ELSIF EXISTS (SELECT 1 FROM public.clube_participants WHERE whatsapp = v_tel) THEN
      v_erros := v_erros || jsonb_build_object('index', i, 'motivo', 'e_participante');
    END IF;
    i := i + 1;
  END LOOP;
  IF jsonb_array_length(v_erros) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'erros', v_erros);
  END IF;

  -- Participante: mesmo WhatsApp = mesma pessoa (mantém código, first-touch, nome, e-mail e vínculo:
  -- quem só sabe o número não consegue trocar os dados de outra pessoa)
  SELECT * INTO v_part FROM public.clube_participants WHERE whatsapp = v_whats FOR UPDATE;
  IF FOUND THEN
    UPDATE public.clube_participants SET
      reserva_ref = coalesce(reserva_ref, nullif(p->>'reserva_ref', '')),
      aceite_regulamento_at = now(), aceite_privacidade_at = now(),
      novidades = novidades OR coalesce((p->>'novidades')::boolean, false),
      novidades_at = CASE WHEN NOT novidades AND coalesce((p->>'novidades')::boolean, false) THEN now() ELSE novidades_at END,
      last_touch = p->'last_touch', envios = envios + 1
    WHERE id = v_part.id
    RETURNING * INTO v_part;
  ELSE
    -- Quem já foi indicado também pode participar (o regulamento não proíbe).
    FOR k IN 1..20 LOOP
      v_codigo := 'ORC-' || (
        SELECT string_agg(substr(v_alfabeto, 1 + floor(random() * length(v_alfabeto))::int, 1), '')
        FROM generate_series(1, 4)
      );
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.clube_participants WHERE codigo = v_codigo);
    END LOOP;
    INSERT INTO public.clube_participants (
      codigo, nome, whatsapp, email, vinculo, reserva_ref, aceite_regulamento_at, aceite_privacidade_at,
      novidades, novidades_at, origem, first_touch, last_touch
    ) VALUES (
      v_codigo, p->>'nome', v_whats, p->>'email', p->>'vinculo', nullif(p->>'reserva_ref', ''), now(), now(),
      coalesce((p->>'novidades')::boolean, false),
      CASE WHEN coalesce((p->>'novidades')::boolean, false) THEN now() END,
      p->>'origem', p->'first_touch', p->'last_touch'
    ) RETURNING * INTO v_part;
    v_novo := true;
  END IF;

  i := 0;
  FOR v_ind IN SELECT * FROM jsonb_array_elements(p->'indicados') LOOP
    BEGIN
      INSERT INTO public.clube_referrals (participant_id, nome, telefone, periodo_viagem, origem, event_id)
      VALUES (v_part.id, v_ind->>'nome', v_ind->>'telefone', nullif(v_ind->>'periodo_viagem', ''),
              p->>'origem_last', p->>'event_id')
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      -- Corrida com outro envio: desfaz tudo e devolve o erro neutro
      RAISE EXCEPTION 'clube_dup:%', i USING ERRCODE = 'P0001';
    END;
    v_out := v_out || jsonb_build_object('id', v_id, 'nome', v_ind->>'nome', 'periodo_viagem', v_ind->>'periodo_viagem');
    i := i + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'codigo', v_part.codigo, 'participant_id', v_part.id,
                            'novo', v_novo, 'indicados', v_out);
END $$;

REVOKE ALL ON FUNCTION public.clube_registrar(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clube_registrar(jsonb) TO service_role;

COMMIT;
