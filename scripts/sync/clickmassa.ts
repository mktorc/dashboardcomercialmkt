// Roda as sincronizações do ClickMassa fora da Vercel (GitHub Actions), para não gastar o
// CPU do plano gratuito. Mesma lógica das rotas /api/public/sync/clickmassa*.
// Uso (bun resolve o alias @/ pelo tsconfig):
//   bun --env-file=.env.local scripts/sync/clickmassa.ts contatos
//   bun --env-file=.env.local scripts/sync/clickmassa.ts oportunidades [from to]  (recentes + abertas)
//   bun --env-file=.env.local scripts/sync/clickmassa.ts oportunidades-completa   (todas as faixas)
//   bun --env-file=.env.local scripts/sync/clickmassa.ts primeira-resposta[-teste] (últimas 48 h)
import { syncClickMassaContacts } from "@/lib/sync/clickmassa-contacts.server";
import { syncClickMassaOpportunities } from "@/lib/sync/clickmassa-opportunities.server";
import { syncPrimeiraResposta } from "@/lib/sync/clickmassa-primeira-resposta.server";

const modo = process.argv[2];
const MIN = 60_000;

async function main(): Promise<number> {
  if (modo === "contatos") {
    // Todas as páginas numa execução só (sem o limite de 300s da Vercel).
    const r = await syncClickMassaContacts({ startPage: 1, maxPages: 1000 });
    console.log(JSON.stringify({ status: r.status, ...r.body, pipelines: undefined }));
    return r.status === 200 ? 0 : 1;
  }
  if (modo === "oportunidades") {
    // Faixa opcional (disparo manual): oportunidades <from> <to>
    const from = Number(process.argv[3]) || 0;
    const to = Number(process.argv[4]) || 0;
    // withTasks: tarefas das abertas também (mantém o gráfico de atrasadas em dia).
    const r = await syncClickMassaOpportunities({ from, to, budgetMs: 8 * MIN, withTasks: true });
    console.log(JSON.stringify({ status: r.status, ...r.body }));
    return r.status === 200 ? 0 : 1;
  }
  if (modo === "oportunidades-completa") {
    // De 1.500 em 1.500 IDs até uma faixa sem nenhuma oportunidade.
    for (let from = 2900; from < 100_000; from += 1500) {
      const to = from + 1499;
      const r = await syncClickMassaOpportunities({ from, to, budgetMs: 15 * MIN });
      console.log(`${from}-${to}`, JSON.stringify({ status: r.status, ...r.body }));
      if (r.body["found"] === 0) return 0; // além da última oportunidade: fim da varredura
      if (r.status !== 200) return 1;
    }
    return 0;
  }
  if (modo === "primeira-resposta" || modo === "primeira-resposta-teste") {
    // "-teste": mede e mostra, sem gravar.
    const r = await syncPrimeiraResposta({ gravar: modo === "primeira-resposta" });
    console.log(
      JSON.stringify({ ...r, linhas: modo === "primeira-resposta" ? undefined : r.linhas }),
    );
    return 0;
  }
  console.error(
    "Modo inválido. Use: contatos | oportunidades | oportunidades-completa | primeira-resposta[-teste]",
  );
  return 2;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
