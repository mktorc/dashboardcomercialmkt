// Mesmo cliente no Instagram e no WhatsApp: lê o ClickMassa, transfere para o vendedor do primeiro contato e grava em fila_simulacao.sinais.
// Roda no GitHub Actions (.github/workflows/fila-dois-canais.yml). Logs públicos: só contagens.
// Uso:
//   bun --env-file=.env.local scripts/sync/fila-dois-canais.ts        (uma volta)
//   bun --env-file=.env.local scripts/sync/fila-dois-canais.ts 300    (repete a cada 2 min por 300 min)
import { varrerDoisCanais } from "@/lib/sync/fila-dois-canais.server";

const fim = Date.now() + (Number(process.argv[2]) || 0) * 60_000;
const lidas = new Map<number, string>();
let falhou = false;
do {
  try {
    const r = await varrerDoisCanais(lidas);
    falhou = r.erros.length > 0;
    console.log(new Date().toISOString(), JSON.stringify({ ...r, erros: [...new Set(r.erros)] }));
  } catch (e) {
    falhou = true;
    console.error(new Date().toISOString(), e instanceof Error ? e.message : String(e));
  }
  if (Date.now() < fim) await new Promise((r) => setTimeout(r, 120_000));
} while (Date.now() < fim);
process.exit(falhou ? 1 : 0);
