-- Dispara pelo pg_cron do Supabase as duas rotinas diárias da precificação que o agendador do GitHub atrasa.
-- Motivo (auditoria de 14/12/2026): a ocupação é agendada para 07:17 UTC e vinha rodando entre 22:50 e 00:30 UTC, ~16 h depois.
-- Durante o dia a fila decidia com as reservas da véspera, e o registro das sugestões falhava ("ritmo é de ontem").
-- O trabalho continua no GitHub (grátis); o banco só faz a chamada workflow_dispatch, como em cron_sync_painel_15min.sql.
-- Usa o mesmo segredo do Vault ('github_actions_token'). Sem ele, a função não faz nada. Pode rodar mais de uma vez.

create or replace function public.disparar_workflow_precificacao(arquivo text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  tok text;
begin
  if arquivo not in ('previsao-ocupacao.yml', 'registro-sugestoes.yml') then
    raise exception 'workflow não permitido: %', arquivo;
  end if;
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_actions_token' limit 1;
  if tok is null or tok = '' then
    return;
  end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/mktorc/dashboardcomercialmkt/actions/workflows/' || arquivo || '/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || tok,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'supabase-pg-cron',
      'Content-Type', 'application/json'
    ),
    body := '{"ref":"main"}'::jsonb
  );
end;
$$;

revoke all on function public.disparar_workflow_precificacao(text) from public, anon, authenticated;

select cron.unschedule(jobname) from cron.job where jobname in ('precificacao-ocupacao', 'precificacao-registro');
-- Ocupação às 09:00 UTC (06:00 em Brasília, 04:00 ou 05:00 em Orlando: já é o dia novo lá) e registro às 13:47 UTC.
select cron.schedule('precificacao-ocupacao', '0 9 * * *', $$select public.disparar_workflow_precificacao('previsao-ocupacao.yml')$$);
select cron.schedule('precificacao-registro', '47 13 * * *', $$select public.disparar_workflow_precificacao('registro-sugestoes.yml')$$);

-- Conferir: select jobname, schedule, active from cron.job where jobname like 'precificacao-%';
-- Conferir as chamadas (204 = disparou): select status_code, created from net._http_response order by created desc limit 5;
