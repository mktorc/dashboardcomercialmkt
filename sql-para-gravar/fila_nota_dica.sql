-- Fila de Leads: dica da objeção do canal como nota interna no atendimento transferido (src/lib/sync/fila-nota-dica.server.ts).
-- Desligada por padrão. Ligar: UPDATE public.fila_atribuicao_config SET nota_dica = true WHERE id = 1;
ALTER TABLE public.fila_atribuicao_config ADD COLUMN IF NOT EXISTS nota_dica boolean NOT NULL DEFAULT false;
