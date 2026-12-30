// Alocação automática da frota. Com a chave desligada em Regras da frota, só simula.
// Uso: bun --env-file=.env.local scripts/sync/frota-alocacao.ts
import { alocarFrota } from "@/lib/sync/frota-alocacao.server";

alocarFrota().then(
  (r) => {
    console.log(`Chave ${r.ligada ? "LIGADA" : "desligada: nada foi gravado"}`);
    for (const l of r.linhas) console.log(l);
    process.exit(r.incompleta ? 1 : 0);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
