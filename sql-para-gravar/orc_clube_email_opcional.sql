-- ORC Clube: o e-mail saiu do formulário (09/12/2026). Nome e WhatsApp seguem obrigatórios.
-- Rode antes de publicar a LP nova: sem isto, a inscrição sem e-mail falha no NOT NULL.
ALTER TABLE public.clube_participants ALTER COLUMN email DROP NOT NULL;
