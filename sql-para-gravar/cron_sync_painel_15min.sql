-- Dispara o workflow "Sincronizar Meta, Google e HQ" (sync-painel.yml) a cada 15 min pelo pg_cron do Supabase.
-- Motivo: o agendamento do GitHub Actions atrasa/pula (em 03/12 rodou 1 de 3 vezes). O trabalho pesado continua no
-- GitHub (repo público, minutos grátis); o banco só faz a chamada workflow_dispatch. Nada roda na Vercel.
-- O token do GitHub fica no Vault com o nome 'github_actions_token' (fine-grained, só este repo, Actions: Read and write).
-- Sem o segredo, a função não faz nada.

create or replace function public.disparar_sync_painel()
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
    url := 'https://api.github.com/repos/mktorc/dashboardcomercialmkt/actions/workflows/sync-painel.yml/dispatches',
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

revoke all on function public.disparar_sync_painel() from public, anon, authenticated;

select cron.unschedule('sync-painel-15min') where exists (select 1 from cron.job where jobname = 'sync-painel-15min');
select cron.schedule('sync-painel-15min', '*/15 * * * *', $$select public.disparar_sync_painel()$$);

-- Gravar o token (rodar no SQL Editor, trocando o valor):
-- select vault.create_secret('github_pat_...', 'github_actions_token');
-- Conferir as chamadas (status 204 = disparou):
-- select status_code, created from net._http_response order by created desc limit 5;
