import { createFileRoute } from "@tanstack/react-router";

// Aviso "fila sem vendedor" neste aparelho. Só Admin liga; quem ligou pode desligar.
export const Route = createFileRoute("/api/fila/alerta")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { autenticar, readJson, db, ok, fail } = await import("@/lib/fila.server");
        const u = await autenticar(request);
        if (u instanceof Response) return u;
        if (!u.admin) return fail("Só o Admin recebe este aviso", 403);
        const b = await readJson(request);
        const endpoint = b?.["endpoint"];
        const keys = b?.["keys"] as { p256dh?: unknown; auth?: unknown } | undefined;
        const p256dh = keys?.p256dh;
        const auth = keys?.auth;
        if (
          typeof endpoint !== "string" ||
          endpoint.length > 2048 ||
          !endpoint.startsWith("https://") ||
          !URL.canParse(endpoint) ||
          typeof p256dh !== "string" ||
          p256dh.length > 256 ||
          typeof auth !== "string" ||
          auth.length > 64
        )
          return fail("Inscrição inválida");
        const sub = { endpoint, p256dh, auth };
        const { error } = await db
          .from("fila_alerta_aparelhos")
          .upsert({ ...sub, user_id: u.id }, { onConflict: "endpoint" });
        if (error) return fail("Falha ao salvar", 500);
        // Confirma na hora que o aviso chega de verdade neste aparelho.
        const { enviarPush } = await import("@/lib/push.server");
        const r = await enviarPush(
          [sub],
          [
            {
              title: "Fila de Leads",
              body: "Aviso ligado. Você será avisado quando chegar lead e a fila estiver vazia.",
              url: "/fila-leads",
              tag: "fila-teste",
            },
          ],
        );
        return ok({ enviado: r.sent > 0 });
      },
      DELETE: async ({ request }) => {
        const { autenticar, readJson, db, ok, fail } = await import("@/lib/fila.server");
        const u = await autenticar(request);
        if (u instanceof Response) return u;
        const endpoint = (await readJson(request))?.["endpoint"];
        if (typeof endpoint !== "string") return fail("Inscrição inválida");
        const { error } = await db
          .from("fila_alerta_aparelhos")
          .delete()
          .eq("endpoint", endpoint)
          .eq("user_id", u.id);
        if (error) return fail("Falha ao desligar", 500);
        return ok();
      },
    },
  },
});
