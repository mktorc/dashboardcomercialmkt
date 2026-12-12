-- Agenda: liga a automação do Sucesso do Cliente e a Pesquisa do Comercial
-- em 12/12/2026 às 08:00 de Brasília (11:00 UTC). Roda uma vez só e se apaga.
-- Liga de verdade (sai do modo teste) e grava o corte 12/12: só reservas com entrega
-- (CS) e só ganhos (Comercial) a partir de 12/12.
-- Para desistir antes da hora: SELECT cron.unschedule('ligar-automacoes-12-12');

SELECT cron.schedule(
  'ligar-automacoes-12-12',
  '0 11 12 12 *',
  $$
    UPDATE public.cs_automacao_config
       SET ativo = true, modo_teste = false, ligado_em = DATE '2026-12-12'
     WHERE id = 1;
    UPDATE public.com_pesquisa_config
       SET ativo = true, modo_teste = false, ligado_em = DATE '2026-12-12'
     WHERE id = 1;
    SELECT cron.unschedule('ligar-automacoes-12-12');
  $$
);

-- Conferir que ficou agendado:
SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'ligar-automacoes-12-12';
