-- Aviso da Precificação para o "Merece atenção" do Comercial Gerencial (lugar único de avisos):
-- o que a fila sugeriu no último registro com urgência alta e há quantos dias ninguém registra decisão.
-- (O de Marketing vem da mesma conta da tela de Marketing, avisosDoFunil, sem SQL próprio.)
create or replace function public.aviso_precificacao()
returns table(alta int, dias_sem_decisao int)
language sql stable security definer set search_path = public as $$
  select
    (select count(*)::int from pricing_suggestion_log
      where snapshot_date = (select max(snapshot_date) from pricing_suggestion_log) and urgency = 'alta'),
    (select (current_date - max(decided_at)::date)::int from pricing_decisions)
  where pode_ver_comercial();
$$;

revoke all on function public.aviso_precificacao() from public, anon;
grant execute on function public.aviso_precificacao() to authenticated, service_role;
