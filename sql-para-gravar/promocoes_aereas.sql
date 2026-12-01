-- Promoções de passagens aéreas para Orlando/Miami (Gestor de Precificação → Prioridades).
-- Gravadas pelo coletor scripts/precificacao/promocoes_aereas.py (GitHub Actions, 1x/dia) com a service role,
-- a partir do RSS de busca dos blogs de promoção. Rodar no SQL Editor do Supabase.
CREATE TABLE IF NOT EXISTS public.promocoes_aereas (
  link text PRIMARY KEY,                   -- URL da matéria (chave de deduplicação)
  fonte text NOT NULL,                     -- melhores_destinos | passageiro_de_primeira
  titulo text NOT NULL,
  publicado_em timestamptz NOT NULL,
  destinos text[] NOT NULL,                -- {orlando, miami}
  tipo text NOT NULL,                      -- dinheiro | milhas
  preco_orlando numeric,                   -- R$ (ou milhas, se tipo = milhas), ida e volta quando informado
  preco_miami numeric,
  preco_min numeric,                       -- menor preço citado no título/texto
  companhia text,
  viagem_de date,                          -- 1º dia do 1º mês de viagem citado ("datas entre dez/26 e ago/27")
  viagem_ate date,                         -- 1º dia do último mês de viagem citado
  resumo text,
  coletado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS promocoes_aereas_publicado_idx ON public.promocoes_aereas (publicado_em DESC);

ALTER TABLE public.promocoes_aereas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promocoes_aereas FROM anon, authenticated;
GRANT SELECT ON public.promocoes_aereas TO authenticated;
GRANT ALL ON public.promocoes_aereas TO service_role;

DROP POLICY IF EXISTS "promocoes aereas pricing read" ON public.promocoes_aereas;
CREATE POLICY "promocoes aereas pricing read" ON public.promocoes_aereas FOR SELECT TO authenticated
  USING (lower(auth.jwt() ->> 'email') = 'marketing@orlandorentcar.com');

-- 2) Datas exatas de cada promoção (Melhores Destinos: tabela de trechos da matéria). Uma linha por ida/volta
--    por origem→destino. O coletor apaga e regrava as datas de cada promoção a cada execução.
ALTER TABLE public.promocoes_aereas ADD COLUMN IF NOT EXISTS promo_key text;

CREATE TABLE IF NOT EXISTS public.promocoes_aereas_datas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  promo_key text NOT NULL,
  link text NOT NULL,                      -- matéria (promocoes_aereas.link)
  origem_code text NOT NULL,               -- SAO, RIO, BHZ...
  origem_nome text,
  destino text NOT NULL,                   -- ORL | MIA
  ida date NOT NULL,                       -- ≈ retirada do carro
  volta date NOT NULL,                     -- ≈ devolução
  estadia integer,
  preco numeric,
  moeda text,
  cia text,                                -- código IATA da companhia
  provider text,                           -- site que vende (Latam, Decolar, CVC...)
  bagagem text,
  coletado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS promocoes_aereas_datas_ida_idx ON public.promocoes_aereas_datas (ida);
CREATE INDEX IF NOT EXISTS promocoes_aereas_datas_key_idx ON public.promocoes_aereas_datas (promo_key);

ALTER TABLE public.promocoes_aereas_datas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promocoes_aereas_datas FROM anon, authenticated;
GRANT SELECT ON public.promocoes_aereas_datas TO authenticated;
GRANT ALL ON public.promocoes_aereas_datas TO service_role;

DROP POLICY IF EXISTS "promocoes aereas datas pricing read" ON public.promocoes_aereas_datas;
CREATE POLICY "promocoes aereas datas pricing read" ON public.promocoes_aereas_datas FOR SELECT TO authenticated
  USING (lower(auth.jwt() ->> 'email') = 'marketing@orlandorentcar.com');
