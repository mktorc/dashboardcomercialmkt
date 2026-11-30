import { createFileRoute } from "@tanstack/react-router";

// Sinônimos da busca da ORCI (administração): grupos fixos (só leitura) + os do time.
export const Route = createFileRoute("/api/kb/sinonimos")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const kb = await import("@/lib/kb/kb.server");
        const u = await kb.requireKbAdmin(request);
        if ("denied" in u) return u.denied;
        const { SINONIMOS_PADRAO } = await import("@/lib/kb/search");
        const { data, error } = await kb.db
          .from("kb_sinonimos")
          .select("id, termos, created_at")
          .order("id", { ascending: false })
          .limit(1000);
        if (error)
          return kb.fail("Falha ao consultar (rode sql-para-gravar/kb_busca_semantica.sql)", 500);
        return kb.ok({ padrao: SINONIMOS_PADRAO, custom: data ?? [] });
      },
      POST: async ({ request }) => {
        const kb = await import("@/lib/kb/kb.server");
        const u = await kb.requireKbAdmin(request);
        if ("denied" in u) return u.denied;
        const { parseSynonymLine } = await import("@/lib/kb/search");
        const body = (await request.json().catch(() => null)) as { termos?: unknown } | null;
        const termos = parseSynonymLine(String(body?.termos ?? "").slice(0, 1000));
        if (termos.length < 2)
          return kb.fail("Informe pelo menos dois termos separados por vírgula");
        const { error } = await kb.db
          .from("kb_sinonimos")
          .insert({ termos: termos.join(", "), created_by: u.userId });
        if (error) return kb.fail("Falha ao gravar", 500);
        kb.invalidateSynonyms();
        return kb.ok();
      },
      DELETE: async ({ request }) => {
        const kb = await import("@/lib/kb/kb.server");
        const u = await kb.requireKbAdmin(request);
        if ("denied" in u) return u.denied;
        const id = Number(new URL(request.url).searchParams.get("id"));
        if (!Number.isInteger(id) || id <= 0) return kb.fail("id inválido");
        const { error } = await kb.db.from("kb_sinonimos").delete().eq("id", id);
        if (error) return kb.fail("Falha ao apagar", 500);
        kb.invalidateSynonyms();
        return kb.ok();
      },
    },
  },
});
