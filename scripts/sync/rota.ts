// Executa uma rota de sync do painel FORA da Vercel (GitHub Actions), chamando o mesmo handler
// que a Vercel chamaria. Assim os syncs agendados não gastam o CPU do plano gratuito.
// Uso: bun --env-file=.env.local scripts/sync/rota.ts <rota> [query] [GET|POST]
//   ex.: bun scripts/sync/rota.ts meta-ads "days=7"   |   bun scripts/sync/rota.ts kb "" GET
// Rotas: meta-ads | google-ads | hqrentals | hq-rates | kb
const ROTAS: Record<string, { mod: string; path: string }> = {
  "meta-ads": { mod: "@/routes/api/public/sync/meta-ads", path: "/api/public/sync/meta-ads" },
  "google-ads": { mod: "@/routes/api/public/sync/google-ads", path: "/api/public/sync/google-ads" },
  hqrentals: { mod: "@/routes/api/public/sync/hqrentals", path: "/api/public/sync/hqrentals" },
  "hq-rates": { mod: "@/routes/api/public/sync/hq-rates", path: "/api/public/sync/hq-rates" },
  kb: { mod: "@/routes/api/kb/sync", path: "/api/kb/sync" },
};

type Handler = (ctx: { request: Request }) => Promise<Response> | Response;

async function main(): Promise<number> {
  const [nome, query = "", metodo = "POST"] = process.argv.slice(2);
  const rota = nome ? ROTAS[nome] : undefined;
  if (!rota) {
    console.error(`Rota inválida. Use: ${Object.keys(ROTAS).join(" | ")}`);
    return 2;
  }
  // O handler confere o Bearer contra estes segredos; usa o primeiro que existir.
  const secret =
    process.env["SYNC_CRON_TOKEN"] || process.env["CRON_SECRET"] || process.env["KB_SYNC_SECRET"];
  if (!secret) {
    console.error("Defina SYNC_CRON_TOKEN");
    return 1;
  }
  // A Base de Conhecimento só aceita KB_SYNC_SECRET/CRON_SECRET: aqui o segredo é local ao processo.
  if (!process.env["KB_SYNC_SECRET"] && !process.env["CRON_SECRET"]) process.env["CRON_SECRET"] = secret;
  const { Route } = (await import(rota.mod)) as {
    Route: { options: { server: { handlers: Record<string, Handler> } } };
  };
  const handler = Route.options.server.handlers[metodo] ?? Route.options.server.handlers["ANY"];
  if (!handler) {
    console.error(`A rota ${nome} não tem ${metodo}`);
    return 1;
  }
  const url = `https://dashboardcomercialmkt.vercel.app${rota.path}${query ? `?${query}` : ""}`;
  // Base de Conhecimento: quando sobra arquivo ("parcial") a rota encadeia a próxima rodada chamando a
  // Vercel. Aqui o x-kb-chain no máximo impede isso, e as rodadas seguem neste mesmo processo.
  const rodadas = nome === "kb" ? 40 : 1;
  for (let i = 1; i <= rodadas; i++) {
    const headers: Record<string, string> = { Authorization: `Bearer ${secret}` };
    if (nome === "kb") headers["x-kb-chain"] = "40";
    const r = await handler({ request: new Request(url, { method: metodo, headers }) });
    const body = await r.text();
    console.log(`${nome}${rodadas > 1 ? ` rodada ${i}` : ""} HTTP ${r.status}: ${body.slice(0, 1500)}`);
    if (!r.ok) return 1;
    let status = "";
    try {
      status = String((JSON.parse(body) as { status?: unknown }).status ?? "");
    } catch {
      /* resposta não-JSON */
    }
    if (status !== "parcial") break;
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
