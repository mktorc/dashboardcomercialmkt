Pode usar a service role do .env.local para ler e escrever no banco quando o trabalho exigir, incluindo executar os SQL de sql-para-gravar/. Não usar outras credenciais do .env/.env.local.

Pode usar o SYNC_CRON_TOKEN do .env.local para disparar as rotas de sincronização (/api/public/sync/*).

Exceção: pode usar HQ_BASE_URL, HQ_TENANT_TOKEN e HQ_USER_TOKEN do .env.local para a integração da Gestão de Frota com o HQ Rentals ("Aplicar no HQ"). Leitura (GET) liberada para investigar; escrita em reserva real (assign-vehicle, free-vehicle-class-upgrades etc.) só pelo botão do painel, com confirmação do usuário — nunca por conta própria em teste.

Exceção (liberada pelo usuário em 30/12/2026): a alocação automática da frota (.github/workflows/frota-alocacao.yml) pode colocar e trocar carro em reserva real no HQ sem confirmação a cada vez, enquanto a chave "Colocar carro sozinho no HQ" (Gestão de Frota > Regras) estiver ligada. Só reservas sem carro ou com carro que a própria rotina colocou, até 24 h antes da retirada; sem upgrade.

Também liberado para a Precificação ("Aplicar no HQ" da Fila de decisões): leitura (GET) liberada para investigar; escrita na tarifa real só pelo botão do painel, com confirmação do usuário — nunca por conta própria em teste.

Pode usar o APIFY_TOKEN do .env.local só para LER execuções e datasets antigos da Apify (GET, sem custo). Nunca iniciar execução de robô (é pago).

Pode usar a FILA_API_KEY do .env.local para testar a Fila de Leads só no modo de teste (/api/fila/proximo?teste=1, que não grava nem move a fila). Nunca chamar sem teste=1.

Pode usar CLICKMASSA_BASE_URL, CLICKMASSA_EMAIL e CLICKMASSA_PASSWORD do .env.local para ler (GET) o ClickMassa e para a automação do funil Sucesso do Cliente (mover etapa e enviar pesquisa por template). Envio a cliente real só depois de o usuário ligar a automação.
Pode usar o RENTCARS_IMPORT_TOKEN do .env.local para enviar as buscas da Rentcars (feitas no Chrome do usuário) para /api/public/rentcars.
Pode usar o GOOGLE_SERVICE_ACCOUNT_JSON do .env.local para a Base de Conhecimento automática: ler a pasta do Comercial no Drive e gravar nela o roteiro de objeções (liberado pelo usuário em 21/12/2026).
