// Automação do funil Sucesso do Cliente (ver src/lib/sync/sucesso-cliente.server.ts).
// Roda no GitHub Actions depois da sincronização de oportunidades. Desligada, só simula.
// Uso: bun --env-file=.env.local scripts/sync/sucesso-cliente.ts
import { rodarAutomacaoSucessoCliente } from "@/lib/sync/sucesso-cliente.server";

rodarAutomacaoSucessoCliente().then(
  (r) => {
    console.log(JSON.stringify(r.resumo));
    process.exit(r.ok ? 0 : 1);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
