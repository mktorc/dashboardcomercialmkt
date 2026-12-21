-- Carros livres por categoria num período: frota ativa menos o pico de reservas sobrepostas num mesmo dia.
-- O dia da devolução conta como livre (o carro volta e sai de novo). Usada pela nota da Fila ("Livres de 27/12 a 02/01: ..."). Só service_role.
create or replace function public.disponibilidade_frota(de date, ate date)
returns table(categoria text, frota int, ocupados int, livres int)
language sql stable security definer set search_path = public as $$
  with frota as (
    select class_label as categoria, count(*)::int as frota
    from fleet_vehicles
    where class_label is not null
      and (entry_date is null or entry_date::date <= de)
      and (exit_date is null or exit_date::date > ate)
    group by 1
  ), dias as (
    select d::date as dia from generate_series(de, ate, interval '1 day') d
  ), uso as (
    select r.car_category as categoria, dias.dia, count(*)::int as n
    from reservations r join dias on r.pick_up_at::date <= dias.dia and r.return_at::date > dias.dia
    where r.status not in ('cancelled', 'cancelled-paid', 'quote')
    group by 1, 2
  )
  select f.categoria, f.frota, coalesce(max(u.n), 0)::int, greatest(f.frota - coalesce(max(u.n), 0), 0)::int
  from frota f left join uso u on u.categoria = f.categoria
  group by f.categoria, f.frota
  order by f.categoria;
$$;
revoke all on function public.disponibilidade_frota(date, date) from public, anon, authenticated;
grant execute on function public.disponibilidade_frota(date, date) to service_role;
