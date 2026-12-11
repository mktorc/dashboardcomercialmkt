// Pesquisa de satisfação do Comercial (ver src/lib/sync/pesquisa-comercial.server.ts).
// Roda no GitHub Actions a cada 15 min. Desligada, só simula.
// Uso: bun --env-file=.env.local scripts/sync/pesquisa-comercial.ts
import { rodarPesquisaComercial } from "@/lib/sync/pesquisa-comercial.server";

rodarPesquisaComercial().then(
  (r) => {
    console.log(JSON.stringify(r.resumo));
    process.exit(r.ok ? 0 : 1);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
