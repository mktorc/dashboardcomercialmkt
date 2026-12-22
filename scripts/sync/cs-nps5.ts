// Nota 5 na pesquisa do CS → mensagem do ORC Clube 23 h depois (ver src/lib/sync/cs-mensagens.server.ts).
// Roda no workflow da pesquisa do Comercial (a cada 15 min). Uso: bun --env-file=.env.local scripts/sync/cs-nps5.ts
import { rodarNps5 } from "@/lib/sync/cs-mensagens.server";

rodarNps5().then(
  (r) => {
    console.log(JSON.stringify(r.resumo));
    process.exit(r.ok ? 0 : 1);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
