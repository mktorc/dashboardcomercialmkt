// Registra na Fila de Leads os leads entregues pela autodistribuição do chatbot do ClickMassa.
// Roda no GitHub Actions a cada 15 min (.github/workflows/fila-autodistribuicao.yml).
// Uso:
//   bun --env-file=.env.local scripts/sync/fila-autodistribuicao.ts            (janela de 3 h)
//   bun --env-file=.env.local scripts/sync/fila-autodistribuicao.ts 24         (janela em horas)
//   bun --env-file=.env.local scripts/sync/fila-autodistribuicao.ts 24 simular (só mostra, não grava)
import { registrarAutodistribuidos } from "@/lib/sync/fila-autodistribuicao.server";

const janelaHoras = Number(process.argv[2]) || 3;
const simular = process.argv[3] === "simular";

registrarAutodistribuidos({ janelaHoras, simular }).then(
  (r) => {
    console.log(JSON.stringify({ janelaHoras, simular, ...r }, null, 2));
    process.exit(r.erros.length ? 1 : 0);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
