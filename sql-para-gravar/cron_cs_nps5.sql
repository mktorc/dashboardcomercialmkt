-- Dispara a cada 10 min o workflow cs-nps5.yml (mensagem do ORC Clube 23 h após nota 5 na pesquisa do CS).
-- A janela é de ~50 min (entre 23 h e 24 h depois da nota); o agendador do GitHub atrasa/pula rodadas.
-- Mesmo padrão e segredo do Vault ('github_actions_token') de cron_precificacao_diaria.sql. Pode rodar mais de uma vez.

create or replace function public.disparar_workflow_cs_nps5()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  tok text;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_actions_token' limit 1;
  if tok is null or tok = '' then
    return;
  end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/mktorc/dashboardcomercialmkt/actions/workflows/cs-nps5.yml/dispatches',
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

revoke all on function public.disparar_workflow_cs_nps5() from public, anon, authenticated;

select cron.unschedule(jobname) from cron.job where jobname = 'cs-nps5';
select cron.schedule('cs-nps5', '*/10 * * * *', $$select public.disparar_workflow_cs_nps5()$$);

-- Conferir: select jobname, schedule, active from cron.job where jobname = 'cs-nps5';
