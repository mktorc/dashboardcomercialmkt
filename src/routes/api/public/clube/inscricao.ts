import { createFileRoute } from "@tanstack/react-router";

// ORC Clube: envio do formulário da LP (inscrição + indicações). Público, com CORS para a LP,
// campo isca, limite por IP/telefone e gravação atômica em clube_registrar() (sql-para-gravar/orc_clube.sql).
export const Route = createFileRoute("/api/public/clube/inscricao")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        const { corsHeaders } = await import("@/lib/clube.server");
        return new Response(null, { status: 204, headers: corsHeaders(request) });
      },
      POST: async ({ request }) => {
        const c = await import("@/lib/clube.server");
        const headers = c.corsHeaders(request);
        const json = (body: unknown, status = 200) => Response.json(body, { status, headers });

        let b: Record<string, unknown> | null = null;
        try {
          const parsed: unknown = JSON.parse((await request.text()).slice(0, 16 * 1024));
          b = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
        } catch {
          b = null;
        }
        if (!b) return json({ ok: false, msg: "Envio inválido." }, 400);

        // Campo isca preenchido: robô. Responde como se tivesse dado certo e não grava nada.
        if (typeof b["website"] === "string" && b["website"].trim() !== "")
          return json({ ok: true, codigo: null, indicados: [] });

        const v = c.validar(b);
        if (!v.ok) return json({ ok: false, erros: v.erros }, 422);
        const d = v.dados;

        const ip = c.ipDe(request);
        const ua = request.headers.get("user-agent") ?? "";
        try {
          if (await c.limiteExcedido(ip, d.whatsapp))
            return json(
              {
                ok: false,
                msg: "Recebemos muitos envios em pouco tempo. Tente de novo daqui a pouco ou fale com a gente.",
              },
              429,
            );

          const r = await c.registrar(d);
          if (!r.ok)
            return json(
              {
                ok: false,
                erros: (r.indices.length ? r.indices : [0]).map((i) => ({
                  campo: `indicados.${i}.telefone`,
                  msg: c.MSG_NEUTRA,
                })),
              },
              409,
            );

          await c.gravarEvento(d, r.participant_id, ua);
          const [webhook, capi] = await Promise.all([
            c.enviarWebhook(d, r),
            c.enviarMetaCapi(d, ip, ua),
          ]);
          await c.marcarEvento(d.event_id, { webhook_status: webhook, meta_capi_status: capi });

          return json({
            ok: true,
            codigo: r.codigo,
            participant_id: r.participant_id,
            event_id: d.event_id,
            indicados: r.indicados,
          });
        } catch (e) {
          console.error("[clube-inscricao]", e instanceof Error ? e.message : e);
          return json(
            {
              ok: false,
              msg: "Não foi possível enviar agora. Tente de novo em instantes ou fale com a gente no WhatsApp.",
            },
            500,
          );
        }
      },
    },
  },
});
