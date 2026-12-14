-- VIN e milhagem atual (odômetro) de cada veículo, vindos do HQ no sync da frota.
-- Rodar ANTES de publicar o código novo. Pode rodar mais de uma vez.
ALTER TABLE public.fleet_vehicles
  ADD COLUMN IF NOT EXISTS vin text,
  ADD COLUMN IF NOT EXISTS odometer numeric;
