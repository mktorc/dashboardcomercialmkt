import { createFileRoute } from "@tanstack/react-router";

// Endpoint da IA: devolve quem é o próximo da fila e já o move para o fim (round-robin).
// A IA faz o forceTicketToUser no ClickMassa; aqui só se controla a fila.
// ?teste=1 só mostra quem seria o próximo, sem gravar nem mover a fila.
// Limite de 8 s no banco: com o Supabase lento, devolve erro rápido em vez de a IA estourar o tempo.
// Toda chamada (inclusive erro e chave inválida) fica em fila_chamadas, para saber se a IA chamou.
const DB_TIMEOUT_MS = 8_000;

type Registro = {
  teste: boolean;
  http_status: number;
  resultado: string;
  vendedor_nome?: string | null;
  vendedor_cm_user_id?: number | null;
  nome_lead?: string | null;
  telefone?: string | null;
  erro?: string | null;
  canal?: string | null;
};

export const Route = createFileRoute("/api/fila/proximo")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { checkApiKey, db, ok, fail, text } = await import("@/lib/fila.server");
        const inicio = Date.now();
        const url = new URL(request.url);
        const teste = url.searchParams.get("teste") === "1";
        const nomeLead = text(url.searchParams.get("nome"));
        const telefone = text(url.searchParams.get("telefone"), 40);

        // O registro nunca pode atrapalhar a resposta para a IA: erro aqui só vai para o log.
        const responder = async (r: Response, reg: Omit<Registro, "teste" | "http_status">) => {
          r.headers.set("Cache-Control", "no-store");
          const linha = {
            teste,
            http_status: r.status,
            nome_lead: nomeLead,
            telefone,
            duracao_ms: Date.now() - inicio,
            user_agent: text(request.headers.get("user-agent"), 200),
            ...reg,
          };
          console.log("[fila/proximo]", JSON.stringify({ ...linha, telefone: undefined }));
          try {
            const { error } = await db
              .from("fila_chamadas")
              .insert(linha)
              .abortSignal(AbortSignal.timeout(3_000));
            if (error) console.error("[fila/proximo] falha ao registrar chamada:", error.message);
          } catch (e) {
            console.error("[fila/proximo] falha ao registrar chamada:", String(e));
          }
          return r;
        };

        if (!checkApiKey(request))
          return responder(fail("Chave inválida", 401), { resultado: "chave_invalida" });
        // Canal: ?canal=instagram força; senão procura o atendimento no ClickMassa pelo telefone
        // (até 3 s; na dúvida, rodízio normal).
        const { canalPeloTelefone, primeiroVendedorInstagram, vendedorPeloNumeroDigitado } =
          await import("@/lib/fila-canal.server");
        const canalParam = text(url.searchParams.get("canal"))?.toLowerCase();
        const canal =
          canalParam === "instagram"
            ? "instagram"
            : canalParam
              ? null
              : await canalPeloTelefone(telefone);
        const signal = AbortSignal.timeout(DB_TIMEOUT_MS);
        try {
          // Quem volta no Instagram, ou já falou lá e agora chama no WhatsApp, vai para o primeiro
          // vendedor, sem mover a fila.
          const anterior =
            canal === "instagram"
              ? await primeiroVendedorInstagram(telefone, signal)
              : await vendedorPeloNumeroDigitado(telefone);
          if (anterior)
            return responder(
              ok({
                userId: anterior.cm_user_id,
                nome: anterior.nome,
                ...(teste && { teste: true, canal }),
              }),
              {
                resultado: teste ? "teste" : "mesmo_cliente",
                canal,
                vendedor_nome: anterior.nome,
                vendedor_cm_user_id: anterior.cm_user_id,
              },
            );
          if (teste) {
            // fila_previa aplica a mesma regra de fila_proximo (ativo + horário programado).
            const { data, error } = await db
              .rpc("fila_previa", { p_canal: canal })
              .abortSignal(signal);
            if (error) throw error;
            const v = Array.isArray(data) ? data[0] : data;
            if (!v) return responder(fail("Nenhum vendedor ativo"), { resultado: "sem_vendedor" });
            return responder(ok({ userId: v.cm_user_id, nome: v.nome, teste: true, canal }), {
              resultado: "teste",
              canal,
              vendedor_nome: v.nome,
              vendedor_cm_user_id: v.cm_user_id,
            });
          }
          const { data, error } = await db
            .rpc("fila_proximo", { p_nome: nomeLead, p_telefone: telefone, p_canal: canal })
            .abortSignal(signal);
          if (error) throw error;
          const v = Array.isArray(data) ? data[0] : data;
          if (!v) return responder(fail("Nenhum vendedor ativo"), { resultado: "sem_vendedor" });
          return responder(ok({ userId: v.cm_user_id, nome: v.nome }), {
            resultado: "distribuido",
            canal,
            vendedor_nome: v.nome,
            vendedor_cm_user_id: v.cm_user_id,
          });
        } catch (e) {
          const erro = e instanceof Error ? e.message : JSON.stringify(e);
          if (signal.aborted)
            return responder(fail("Fila indisponível no momento (tempo esgotado)", 503), {
              resultado: "tempo_esgotado",
              erro,
            });
          return responder(fail("Falha ao consultar a fila", 500), { resultado: "erro", erro });
        }
      },
    },
  },
});
