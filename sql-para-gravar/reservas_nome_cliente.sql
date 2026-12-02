-- Nome do cliente nas reservas (o sync do HQ passa a gravar customer.first_name + last_name).
-- Usado na Gestão de Frota no lugar do e-mail. Rodar ANTES de publicar o código novo
-- (o sync grava a coluna nova). Pode rodar mais de uma vez.
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS customer_name text;
