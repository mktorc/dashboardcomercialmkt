-- Controle de reservas: liga o card do funil Sucesso do Cliente (ClickMassa) à reserva pelo telefone
-- do cliente, quando o nome do card não tem o número da reserva. Pega a reserva mais recente do mesmo
-- telefone criada até 7 dias antes do card (agências com muitas reservas ficam de fora pela janela).
-- A view roda como dona (lê leads e reservas) e só expõe número da reserva, etapa e responsável: sem telefone.
create or replace view public.crm_cards_por_telefone as
select distinct on (o.id)
  r.reservation_id,
  o.stage_name,
  o.seller_name,
  o.updated_at
from public.crm_opportunities o
join public.crm_leads l on l.lead_id = o.lead_id and length(l.phone8) = 8
join public.reservations r
  on r.phone8 = l.phone8
 and r.created_at <= o.created_at + interval '1 day'
 and r.created_at >= o.created_at - interval '7 days'
where o.pipeline_name = 'Sucesso do Cliente'
  and o.stage_name not in ('Onboarding', 'ORC CLUB')
  and o.name !~* '(#|\mRA\M|^)\s*#?\s*\d{4,5}(\D|$)'
order by o.id, r.created_at desc;

grant select on public.crm_cards_por_telefone to anon, authenticated;
