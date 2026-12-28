// Aviso no celular quando há lead esperando e ninguém recebendo na fila (pedido de 28/12, depois de
// 16 leads ficarem sem vendedor de 22h15 à 1h35). Chamado ao fim de cada varredura.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { deveAvisar, textoAviso } from "@/lib/fila-alerta";
import { enviarPush, type Sub } from "@/lib/push.server";
import { ehLead } from "@/lib/sync/fila-atribuicao.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

export async function avisarFilaVazia(): Promise<void> {
  const { data: receptores, error: e1 } = await db.rpc("fila_receptores");
  if (e1) throw new Error(e1.message);
  if (receptores?.length) return;

  const { data: linhas, error: e2 } = await db
    .from("fila_simulacao")
    .select("nome, visto_em, sinais")
    .is("dono_cm_user_id", null)
    .is("atribuicao_status", null)
    .gte("criado_em", new Date(Date.now() - 24 * 3_600_000).toISOString());
  if (e2) throw new Error(e2.message);
  const leads = (
    (linhas ?? []) as {
      nome: string | null;
      visto_em: string;
      sinais: { queueId?: number | null } | null;
    }[]
  ).filter((l) => ehLead(l.nome, l.sinais?.queueId));

  const { data: cfg, error: e3 } = await db
    .from("fila_atribuicao_config")
    .select("alerta_em")
    .eq("id", 1)
    .single();
  if (e3) throw new Error(e3.message);
  const chegadas = leads.map((l) => l.visto_em);
  if (!deveAvisar(chegadas, cfg.alerta_em, Date.now())) return;

  const { data: aparelhos, error: e4 } = await db
    .from("fila_alerta_aparelhos")
    .select("endpoint, p256dh, auth");
  if (e4) throw new Error(e4.message);
  if (!aparelhos?.length) return;

  // Marca antes de enviar: melhor perder um aviso do que repetir a cada evento.
  await db
    .from("fila_atribuicao_config")
    .update({ alerta_em: new Date().toISOString() })
    .eq("id", 1);
  const r = await enviarPush(aparelhos as Sub[], [
    {
      title: "Fila de Leads sem vendedor",
      body: textoAviso(leads.length),
      url: "/fila-leads",
      tag: "fila-vazia",
    },
  ]);
  if (r.expired.length) await db.from("fila_alerta_aparelhos").delete().in("endpoint", r.expired);
  if (!r.sent) throw new Error("nenhum aparelho recebeu o aviso");
}
