-- Dados de compra do veículo (campos personalizados do HQ f225–f229).
ALTER TABLE public.fleet_vehicles
  ADD COLUMN IF NOT EXISTS purchase_price numeric,
  ADD COLUMN IF NOT EXISTS expected_rest_value numeric,
  ADD COLUMN IF NOT EXISTS odometer_at_purchase numeric,
  ADD COLUMN IF NOT EXISTS purchase_date date,
  ADD COLUMN IF NOT EXISTS depreciation_months numeric;
