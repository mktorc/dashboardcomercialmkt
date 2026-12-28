import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/fila/toggle")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { autenticar, readJson, db, ok, fail, intId } = await import("@/lib/fila.server");
        const u = await autenticar(request);
        if (u instanceof Response) return u;
        // Uma chave só: fila_alternar segue o horário (pausa no turno / plantão fora dele).
        const id = intId((await readJson(request))?.["id"]);
        if (!id) return fail("Informe id");
        const { data, error } = await db.rpc("fila_alternar", { p_id: id });
        // fila_alternar desfaz a troca se ela deixar a fila sem ninguém.
        if (error?.message?.includes("FILA_VAZIA"))
          return fail("É o último recebendo leads. Ligue outra pessoa antes de desligar.", 409);
        if (error) return fail("Falha ao atualizar", 500);
        if (data == null) return fail("Vendedor não encontrado", 404);
        // Registro de quem mexeu na chave. A troca já valeu: falha aqui não vira erro na tela.
        const [v, r] = await Promise.all([
          db.from("vendedores").select("nome, pausado_ate").eq("id", id).maybeSingle(),
          db.rpc("fila_receptores"),
        ]);
        const pausa = v.data?.pausado_ate as string | null | undefined;
        const { error: e2 } = await db.from("fila_pausas").insert({
          vendedor_id: id,
          vendedor_nome: v.data?.nome ?? String(id),
          acao: data ? "ligou" : "desligou",
          por_user_id: u.id,
          por_email: u.email,
          volta_em: !data && pausa && Date.parse(pausa) > Date.now() ? pausa : null,
          recebendo_depois: r.error ? null : (r.data ?? []).length,
        });
        if (e2) console.error("[fila-pausas]", e2.message);
        return ok({ recebendo: data });
      },
    },
  },
});
