import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/fila/toggle")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { requireUser, readJson, db, ok, fail, intId } = await import("@/lib/fila.server");
        const denied = await requireUser(request);
        if (denied) return denied;
        // Uma chave só: fila_alternar segue o horário (pausa no turno / plantão fora dele).
        const id = intId((await readJson(request))?.["id"]);
        if (!id) return fail("Informe id");
        const { data, error } = await db.rpc("fila_alternar", { p_id: id });
        if (error) return fail("Falha ao atualizar", 500);
        if (data == null) return fail("Vendedor não encontrado", 404);
        return ok({ recebendo: data });
      },
    },
  },
});
