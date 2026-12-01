import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/fila/plantoes/$id")({
  server: {
    handlers: {
      DELETE: async ({ request, params }) => {
        const { requireUser, db, ok, fail, intId } = await import("@/lib/fila.server");
        const denied = await requireUser(request);
        if (denied) return denied;
        const id = intId(params.id);
        if (!id) return fail("ID inválido");
        const { error } = await db.from("fila_plantoes").delete().eq("id", id);
        if (error) return fail("Falha ao remover", 500);
        return ok();
      },
    },
  },
});
