import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hojeOrlando } from "@/lib/sucesso-cliente";

// Pesquisa de satisfação do COMERCIAL. Roda no GitHub Actions a cada 15 min
// (scripts/sync/pesquisa-comercial.ts), sem gastar o CPU da Vercel.
// Card do funil Comercial foi para Ganho → encerra a conversa do cliente com o motivo 312
// "Encerramento (Pesquisa) Comercial", como o vendedor faz na tela; o encerramento dispara o fluxo
// 70/78 "Avaliação Comercial" (nota 1–5 → n8n).
// Só encerra conversa ABERTA na fila Comercial. Já no CS ou encerrada: não mexe (lista no painel).
// ÚNICA escrita: PUT /tickets/{id} (o mesmo do botão "Fechar atendimento").

type Obj = Record<string, unknown>;
const MOTIVO_PESQUISA_COMERCIAL = 312;
const FILA_COMERCIAL = 7;
const ETAPA_MAX_COMERCIAL = 6; // etapas 1–6 são do funil Comercial
const DIAS_OLHAR = 3; // ganhos atualizados nos últimos N dias (o webhook grava na hora)
const FINAIS = new Set(["enviada", "ja_transferida", "ja_encerrada", "sem_conversa"]);

type Cfg = {
  ativo: boolean;
  modo_teste: boolean;
  teste_opportunity_ids: number[];
  ligado_em: string | null;
};

type Situacao =
  "enviada" | "simulada" | "ja_transferida" | "ja_encerrada" | "sem_conversa" | "erro";

function userIdDoToken(token: string): number | null {
  try {
    const p = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as Obj;
    const n = Number(p["id"]);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export async function rodarPesquisaComercial(): Promise<{ ok: boolean; resumo: Obj }> {
  const db = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
  const { data: cfgRow, error: cfgErr } = await db
    .from("com_pesquisa_config")
    .select("*")
    .eq("id", 1)
    .single();
  if (cfgErr || !cfgRow)
    return {
      ok: false,
      resumo: {
        erro: `com_pesquisa_config: ${cfgErr?.message ?? "sem linha"} (rode sql-para-gravar/pesquisa_comercial_automacao.sql)`,
      },
    };
  const cfg = cfgRow as Cfg;
  const testes = new Set((cfg.teste_opportunity_ids ?? []).map(String));
  const hoje = hojeOrlando();
  const corte = cfg.ligado_em ?? hoje; // desligada: simula como se ligasse hoje

  // Já decididos (não olha de novo) e já simulados (não repete o registro).
  const finais = new Set<string>();
  const simulados = new Set<string>();
  const desde = new Date(Date.now() - 30 * 86400_000).toISOString();
  {
    const { data, error } = await db
      .from("com_pesquisa_log")
      .select("opportunity_id, situacao")
      .gte("criado_em", desde);
    if (error) return { ok: false, resumo: { erro: `com_pesquisa_log: ${error.message}` } };
    for (const r of data ?? []) {
      if (FINAIS.has(r.situacao)) finais.add(String(r.opportunity_id));
      if (r.situacao === "simulada") simulados.add(String(r.opportunity_id));
    }
  }

  // Candidatos: ganhos do Comercial que o webhook gravou nos últimos dias + cards de teste.
  const ids = new Set<string>(testes);
  {
    const { data, error } = await db
      .from("crm_opportunities")
      .select("opportunity_id")
      .eq("status", "won")
      .lte("pipeline_step_id", ETAPA_MAX_COMERCIAL)
      .gte("updated_at", new Date(Date.now() - DIAS_OLHAR * 86400_000).toISOString())
      .limit(1000);
    if (error) return { ok: false, resumo: { erro: `crm_opportunities: ${error.message}` } };
    (data ?? []).forEach((r) => ids.add(String(r.opportunity_id)));
  }
  // Card de teste: sempre olha de novo (dá para repetir o teste).
  for (const id of finais) if (!testes.has(id)) ids.delete(id);

  const base = clickMassaBase();
  const token = await getClickMassaToken();
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const get = async (path: string): Promise<{ status: number; body: Obj | null }> => {
    for (let t = 0; t < 3; t++) {
      try {
        const r = await fetch(`${base}${path}`, { headers, signal: AbortSignal.timeout(15_000) });
        if (r.ok)
          return { status: r.status, body: (await r.json().catch(() => null)) as Obj | null };
        if (r.status === 404 || r.status === 400) return { status: r.status, body: null };
      } catch {
        /* tenta de novo */
      }
      await new Promise((res) => setTimeout(res, 500 * 2 ** t));
    }
    return { status: 0, body: null };
  };

  const contagem: Record<string, number> = {};
  let erros = 0;
  let lidos = 0;
  for (const id of ids) {
    const op = await get(`/opportunity/${id}`);
    if (!op.body) {
      if (op.status === 0) erros++;
      continue;
    }
    lidos++;
    const o = op.body;
    const teste = testes.has(id);
    if (o["status"] !== "won" || Number(o["pipelineStepId"]) > ETAPA_MAX_COMERCIAL) continue;
    const ganhoEm = String(o["pipelineUpdatedAt"] ?? o["closeDate"] ?? "").slice(0, 10);
    if (!teste && (!/^\d{4}-\d{2}-\d{2}$/.test(ganhoEm) || ganhoEm < corte)) continue;

    const contactId = Number(o["contactId"]);
    const pode = cfg.ativo && (!cfg.modo_teste || teste);
    let situacao: Situacao;
    let motivo: string | null = null;
    let ticketId: number | null = null;

    const tk = await get(`/tickets/${contactId}/lastTicket`);
    const t = tk.body;
    if (tk.status === 0) {
      situacao = "erro";
      motivo = "não foi possível ler a conversa";
    } else if (!t || t["id"] == null) {
      situacao = "sem_conversa";
      motivo = "contato sem conversa";
    } else {
      ticketId = Number(t["id"]);
      const aberta = t["status"] === "open" || t["status"] === "pending";
      const fila = t["queueId"] == null ? null : Number(t["queueId"]);
      if (!aberta) {
        situacao = "ja_encerrada";
        motivo =
          Number(t["closingReasonId"]) === MOTIVO_PESQUISA_COMERCIAL
            ? "o vendedor já encerrou com a pesquisa"
            : `conversa já encerrada (motivo ${t["closingReasonId"] ?? "—"})`;
      } else if (fila !== FILA_COMERCIAL) {
        situacao = "ja_transferida";
        motivo =
          fila === 8
            ? "conversa já no Sucesso do Cliente"
            : `conversa na fila ${fila ?? "sem fila"}`;
      } else if (!pode) {
        situacao = "simulada";
        motivo = "encerraria com a pesquisa (automação desligada ou em teste)";
      } else {
        const put = await fetch(`${base}/tickets/${ticketId}`, {
          method: "PUT",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "closed",
            userId: userIdDoToken(token),
            reason: MOTIVO_PESQUISA_COMERCIAL,
            queueId: 8, // ganho: a resposta da pesquisa cai no Sucesso do Cliente, não na IA do Comercial
            startTicket: false,
          }),
          signal: AbortSignal.timeout(20_000),
        }).catch((e: unknown) => e as Error);
        let ok = !(put instanceof Error) && put.ok;
        if (!ok) {
          // Confere antes de chamar de erro (tempo esgotado pode ter encerrado mesmo assim).
          const again = await get(`/tickets/${contactId}/lastTicket`);
          ok = Number(again.body?.["id"]) === ticketId && again.body?.["status"] === "closed";
        }
        if (ok) situacao = "enviada";
        else {
          situacao = "erro";
          motivo =
            put instanceof Error
              ? put.message
              : `encerrar HTTP ${put.status}: ${(await put.text().catch(() => "")).slice(0, 200)}`;
        }
      }
    }

    contagem[situacao] = (contagem[situacao] ?? 0) + 1;
    if (situacao === "erro") erros++;
    if (situacao === "simulada" && simulados.has(id)) continue;
    // Fora do teste, com a automação desligada, só registra o que faria (não marca como decidido
    // os que dependem do momento: conversa aberta pode ser encerrada depois).
    // Card de teste: a situação nova substitui a anterior (o índice único só aceita uma final).
    if (teste && FINAIS.has(situacao))
      await db
        .from("com_pesquisa_log")
        .delete()
        .eq("opportunity_id", id)
        .in("situacao", [...FINAIS]);
    const { error: logErr } = await db.from("com_pesquisa_log").insert({
      opportunity_id: id,
      nome: String(o["name"] ?? ""),
      vendedor:
        String(((o["responsible"] ?? o["user"]) as Obj | undefined)?.["name"] ?? "") || null,
      contact_id: contactId,
      ticket_id: ticketId,
      ganho_em: /^\d{4}-\d{2}-\d{2}$/.test(ganhoEm) ? ganhoEm : null,
      situacao,
      motivo,
      modo:
        situacao === "simulada"
          ? "simulacao"
          : pode && cfg.modo_teste
            ? "teste"
            : pode
              ? "real"
              : "simulacao",
    });
    if (logErr && !/duplicate/i.test(logErr.message))
      return { ok: false, resumo: { erro: `com_pesquisa_log (card ${id}): ${logErr.message}` } };
  }

  const resumo = {
    hoje,
    corte,
    ativo: cfg.ativo,
    modo_teste: cfg.modo_teste,
    candidatos: ids.size,
    lidos,
    erros,
    ...contagem,
  };
  await db
    .from("com_pesquisa_config")
    .update({ ultima_execucao: new Date().toISOString(), ultimo_resumo: resumo })
    .eq("id", 1);
  return { ok: erros === 0, resumo };
}
