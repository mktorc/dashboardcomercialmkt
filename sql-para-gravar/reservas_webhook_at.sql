-- Hora em que o webhook do HQ gravou a reserva pela última vez. O sync completo pula as reservas
-- que o webhook gravou depois que ele começou a ler o HQ (a lista dele está mais velha).
-- Rodar ANTES de publicar o código novo. Pode rodar mais de uma vez.
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS webhook_at timestamptz;
