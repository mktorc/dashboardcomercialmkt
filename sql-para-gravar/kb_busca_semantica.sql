-- Base de Conhecimento: busca por significado e sinônimos (lidos só pelo servidor, service role).

-- 1) Vetor de cada trecho (gemini-embedding-001, 768 dimensões, normalizado). Null = ainda não calculado.
ALTER TABLE public.kb_chunks ADD COLUMN IF NOT EXISTS embedding real[];

-- 2) Sinônimos cadastrados pelo time: cada linha é um grupo "caução, bloqueio, valor bloqueado".
CREATE TABLE IF NOT EXISTS public.kb_sinonimos (
  id          bigserial PRIMARY KEY,
  termos      text NOT NULL CHECK (length(termos) BETWEEN 3 AND 1000),
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.kb_sinonimos ENABLE ROW LEVEL SECURITY;
