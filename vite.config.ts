// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/tanstack/vite";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: { plugins: [mcpPlugin()] },
  // Só vale no deploy da Vercel (NITRO_PRESET=vercel); ignorado nos outros destinos.
  // O tipo do wrapper do Lovable não declara `vercel`, mas as opções passam direto para o Nitro.
  nitro: {
    vercel: {
      // Os syncs longos precisam de mais tempo por chamada (máx. 300s no plano Hobby com Fluid compute).
      functions: { maxDuration: 300 },
      // Sem Vercel Cron: os syncs agendados rodam no GitHub Actions (sync-painel.yml,
      // sync-base-conhecimento.yml, sync-*-clickmassa*.yml) para não gastar o CPU do plano gratuito.
      // A rota /api/public/sync/cron continua para disparo manual.
    },
  } as never,
});
