import { recordSyncRun } from "@/lib/sync-runs";
import { fetchAll } from "@/lib/fetch-all";
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { campo, lerDia } from "@/lib/sucesso-cliente";
import {
  removeMissingTasks,
  toTaskRow,
  type SyncResult,
} from "@/lib/sync/clickmassa-contacts.server";

// Sincroniza oportunidades do ClickMassa buscando GET /opportunity/:id
// (a API não tem listagem). Varre uma faixa de IDs e faz upsert em crm_opportunities.
// Padrão sem from/to: (maior ID salvo - 1500) até +400, mais as abertas fora da faixa.
// budgetMs: tempo máximo de leitura (na Vercel, 120s por causa do limite de 300s da função;
// no GitHub Actions pode ser maior).
// Usada pela rota /api/public/sync/clickmassa-opportunities e por scripts/sync/clickmassa.ts.

const res = (body: Record<string, unknown>, init?: { status: number }): SyncResult => ({
  status: init?.status ?? 200,
  body,
});

type Obj = Record<string, unknown>;
const s = (v: unknown) => (v == null || String(v).trim() === "" ? null : String(v).trim());
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Obj) : {});

export function toRow(p: Obj) {
  const tc = obj(p["tasksCount"]);
  const stepId =
    p["pipelineStepId"] != null && Number.isFinite(Number(p["pipelineStepId"]))
      ? Number(p["pipelineStepId"])
      : null;
  return {
    opportunity_id: String(p["id"]),
    lead_id: p["contactId"] ? `cm-${p["contactId"]}` : null,
    name: s(p["name"]) ?? s(obj(p["contact"])["name"]),
    stage_name: s(obj(p["pipelineStep"])["name"]),
    pipeline_step_id: stepId,
    pipeline_name: stepId == null ? null : stepId <= 6 ? "Comercial" : "Sucesso do Cliente",
    status: s(p["status"]),
    seller_name: s(obj(p["responsible"])["name"]) ?? s(obj(p["user"])["name"]),
    value: num(p["value"]),
    pending_tasks:
      num(tc["countSchendule"]) + num(tc["countDelayed"]) + num(tc["countRequiredPending"]),
    delayed_tasks: num(tc["countDelayed"]),
    total_tasks:
      num(tc["countSchendule"]) +
      num(tc["countDelayed"]) +
      num(tc["countRequiredPending"]) +
      num(tc["countComplete"]),
    created_at: s(p["createdAt"]) ?? new Date().toISOString(),
    updated_at: s(p["updatedAt"]) ?? new Date().toISOString(),
  };
}

/** Datas da viagem do contato (campos do vendedor), só para o funil Comercial e só quando há data de entrega. */
export function propostaDatas(p: Obj, hoje = new Date().toISOString().slice(0, 10)) {
  const stepId = Number(p["pipelineStepId"]);
  if (!Number.isFinite(stepId) || stepId > 6) return null;
  const cf = obj(obj(p["contact"])["customFields"]);
  const entregaRaw = campo(cf, "data e hora de entrega");
  if (!entregaRaw) return null;
  const retornoRaw = campo(cf, "data e hora de retorno");
  // Texto sem ano ("21/12"): a primeira ocorrência a partir do dia em que a oportunidade foi criada.
  const base = (s(p["createdAt"]) ?? hoje).slice(0, 10);
  const entrega = lerDia(entregaRaw, base);
  return {
    opportunity_id: String(p["id"]),
    lead_id: p["contactId"] ? `cm-${p["contactId"]}` : null,
    status: s(p["status"]),
    stage_name: s(obj(p["pipelineStep"])["name"]),
    pipeline_step_id: stepId,
    categoria: campo(cf, "categoria") ?? campo(cf, "categoria do veículo"),
    local_entrega: campo(cf, "local de entrega"),
    local_retorno: campo(cf, "local de retorno"),
    entrega,
    retorno: lerDia(retornoRaw, entrega ?? base),
    entrega_raw: entregaRaw,
    retorno_raw: retornoRaw,
    opp_created_at: s(p["createdAt"]),
    opp_updated_at: s(p["updatedAt"]),
    last_seen_at: new Date().toISOString(),
  };
}

export async function syncClickMassaOpportunities(opts: {
  from?: number;
  to?: number;
  budgetMs?: number;
  /** Também lê as tarefas de cada oportunidade aberta (GET /tasks?opportunityId=) e atualiza
   * crm_tasks. Sem isso, as tarefas só se atualizavam pela sincronização de contatos (lista
   * completa de 150 MB, que o agendador do GitHub roda ~1x/dia): concluídas e remarcadas depois
   * dela seguiam "atrasadas" no gráfico. Só no GitHub Actions (dobra as requisições). */
  withTasks?: boolean;
}): Promise<SyncResult> {
  const base = clickMassaBase();
  let token: string;
  try {
    token = await getClickMassaToken();
  } catch (e) {
    return res({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }

  let from = opts.from || 0;
  let to = opts.to || 0;
  if (!from || !to) {
    const { data } = await supabaseAdmin
      .from("crm_opportunities")
      .select("opportunity_id")
      .order("created_at", { ascending: false })
      .limit(50);
    const max = Math.max(0, ...(data ?? []).map((r) => Number(r.opportunity_id) || 0));
    from = from || Math.max(1, max - 1500);
    to = to || max + 400;
  }
  if (to - from > 5000) return res({ error: "Faixa máxima: 5000 IDs" }, { status: 400 });

  const rows: ReturnType<typeof toRow>[] = [];
  // Origem do Lead: o contato da oportunidade traz leadOriginId; o nome vem de /lead-origin
  const originNames = new Map<number, string>();
  try {
    const lo = await fetch(`${base}/lead-origin`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
    if (lo.ok)
      for (const o of (await lo.json()) as Obj[])
        originNames.set(Number(o["id"]), String(o["name"]).trim());
  } catch {
    /* segue sem origem */
  }
  const originByLead = new Map<string, string>();
  const userNames = new Map<string, string>();
  if (opts.withTasks) {
    try {
      const u = await fetch(`${base}/users`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      });
      if (u.ok)
        for (const x of ((await u.json()) as Obj)["users"] as Obj[])
          userNames.set(String(x["id"]), String(x["name"] ?? ""));
    } catch {
      /* segue sem nome do responsável */
    }
  }
  const taskRows: ReturnType<typeof toTaskRow>[] = [];
  const tasksReadFor: string[] = []; // oportunidades cujas tarefas foram lidas por inteiro
  let taskErrors = 0;
  let errors = 0;
  const errorReasons: Record<string, number> = {}; // motivo → contagem, para diagnóstico
  const noteError = (k: string) => (errorReasons[k] = (errorReasons[k] ?? 0) + 1);
  const notFound: string[] = []; // excluídas no ClickMassa
  const propostas: NonNullable<ReturnType<typeof propostaDatas>>[] = [];
  // Do mais novo ao mais antigo: se o tempo acabar, o que fica sem varrer é o mais antigo
  const ids = Array.from({ length: to - from + 1 }, (_, i) => to - i);
  // Oportunidades abertas fora da faixa: criar/concluir tarefa não muda o updatedAt nem o id,
  // então sem isto a contagem de tarefas delas fica diferente do ClickMassa. Entram depois da
  // faixa, em ordem aleatória, para que execuções seguidas cubram todas dentro do orçamento.
  if (!opts.from) {
    const { data: open } = await fetchAll((a, b) =>
      supabaseAdmin
        .from("crm_opportunities")
        .select("opportunity_id")
        .eq("status", "open")
        .order("opportunity_id")
        .range(a, b),
    );
    const extra = (open as { opportunity_id: string }[])
      .map((r) => Number(r.opportunity_id))
      .filter((n) => Number.isFinite(n) && n > 0 && n < from);
    for (let i = extra.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [extra[i], extra[j]] = [extra[j]!, extra[i]!];
    }
    ids.push(...extra);
  }
  // Orçamento de tempo: para antes do limite da função (300s) e ainda grava o que leu
  // 120s de leitura deixa folga para os upserts e para o limite de 300s da função
  const deadline = Date.now() + (opts.budgetMs ?? 120_000);
  let skipped = 0;
  let authFailed = false;
  const readTasks = async (oppId: string) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(`${base}/tasks?opportunityId=${oppId}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          signal: AbortSignal.timeout(15_000),
        });
        if (r.ok) {
          const list = (await r.json()) as unknown;
          if (!Array.isArray(list)) break;
          // Confere o filtro: se a API ignorar o parâmetro, devolveria tarefas de outras.
          if (list.some((t) => String((t as Obj)["opportunityId"]) !== oppId)) break;
          taskRows.push(...list.map((t) => toTaskRow(t as Obj, userNames)));
          tasksReadFor.push(oppId);
          return;
        }
        if (r.status === 401 || r.status === 403) break;
      } catch {
        /* retenta */
      }
      await new Promise((res) => setTimeout(res, 500 * 2 ** attempt));
    }
    taskErrors++;
  };
  const worker = async () => {
    while (ids.length) {
      if (Date.now() > deadline) {
        skipped += ids.length;
        ids.length = 0;
        break;
      }
      const id = ids.shift()!;
      // Retenta falhas temporárias (limite de requisições / erro do servidor)
      let ok = false;
      for (let attempt = 0; attempt < 4 && !ok; attempt++) {
        try {
          const r = await fetch(`${base}/opportunity/${id}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            signal: AbortSignal.timeout(15_000),
          });
          if (r.status === 404 || r.status === 400) {
            notFound.push(String(id));
            ok = true;
            break;
          }
          if (r.status === 401 || r.status === 403) {
            // Token recusado: retentar não resolve e só gasta o orçamento. Para tudo e
            // guarda a mensagem da API para diagnóstico.
            const body = (await r.text().catch(() => "")).slice(0, 200);
            noteError(`HTTP ${r.status}: ${body}`);
            authFailed = true;
            skipped += ids.length;
            ids.length = 0;
            break;
          }
          if (!r.ok) {
            noteError(`HTTP ${r.status}`);
            await new Promise((res) => setTimeout(res, 500 * 2 ** attempt));
            continue;
          }
          const p = (await r.json()) as Obj;
          if (p["id"] != null) {
            rows.push(toRow(p));
            const pd = propostaDatas(p);
            if (pd) propostas.push(pd);
            if (opts.withTasks && s(p["status"]) === "open") await readTasks(String(p["id"]));
            const oid = Number(obj(p["contact"])["leadOriginId"]);
            const name = originNames.get(oid);
            if (p["contactId"] && name) originByLead.set(`cm-${p["contactId"]}`, name);
          }
          ok = true;
        } catch (e) {
          noteError(e instanceof Error ? e.name : "erro");
          await new Promise((res) => setTimeout(res, 500 * 2 ** attempt));
        }
      }
      if (!ok) errors++;
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));

  // Nada lido com sucesso: não é sucesso e NUNCA apaga (404 em tudo = URL/token errado, não
  // "excluídas"). O workflow fica vermelho e o último sucesso não avança.
  if (authFailed || (rows.length === 0 && (errors > 0 || notFound.length > 0)))
    return res(
      {
        ok: false,
        ...(authFailed
          ? {
              error:
                "ClickMassa recusou o token (401/403): confira CLICKMASSA_EMAIL/CLICKMASSA_PASSWORD na Vercel",
            }
          : {}),
        from,
        to,
        found: 0,
        errors,
        skipped,
        notFound: notFound.length,
        errorReasons,
      },
      { status: 502 },
    );

  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabaseAdmin
      .from("crm_opportunities")
      .upsert(rows.slice(i, i + 500), { onConflict: "opportunity_id" });
    if (error) return res({ error: error.message }, { status: 500 });
  }
  // Datas da viagem das propostas (procura futura por data). Tabela à parte e erro não derruba o sync:
  // sem sql-para-gravar/crm_proposta_datas.sql rodado, só registra o motivo no resultado.
  let propostasGravadas = 0;
  let propostasErro: string | null = null;
  for (let i = 0; i < propostas.length && !propostasErro; i += 500) {
    const { error } = await (supabaseAdmin as unknown as SupabaseClient)
      .from("crm_proposta_datas")
      .upsert(propostas.slice(i, i + 500), { onConflict: "opportunity_id" });
    if (error) propostasErro = error.message;
    else propostasGravadas += Math.min(500, propostas.length - i);
  }
  // Grava a Origem do Lead nos leads do ClickMassa
  const byOrigin = new Map<string, string[]>();
  originByLead.forEach((name, lead) => byOrigin.set(name, [...(byOrigin.get(name) ?? []), lead]));
  let originsUpdated = 0;
  for (const [name, leads] of byOrigin) {
    for (let i = 0; i < leads.length; i += 300) {
      const { error } = await supabaseAdmin
        .from("crm_leads")
        .update({ lead_origin: name })
        .in("lead_id", leads.slice(i, i + 300));
      if (!error) originsUpdated += Math.min(300, leads.length - i);
    }
  }
  // Remove oportunidades que foram excluídas no ClickMassa
  for (let i = 0; i < notFound.length; i += 500) {
    await supabaseAdmin
      .from("crm_opportunities")
      .delete()
      .in("opportunity_id", notFound.slice(i, i + 500));
  }
  // Tarefas das oportunidades abertas: grava e apaga as que sumiram (excluídas) só nas
  // oportunidades lidas por inteiro. Sem nome de usuário (falha em /users), não sobrescreve.
  let tasksSynced = 0;
  let tasksRemoved = 0;
  if (opts.withTasks && taskRows.length > 0) {
    const upsertRows = userNames.size
      ? taskRows
      : taskRows.map(({ user_name: _omit, ...rest }) => rest);
    for (let i = 0; i < upsertRows.length; i += 1000) {
      const { error } = await supabaseAdmin
        .from("crm_tasks")
        .upsert(upsertRows.slice(i, i + 1000) as never, { onConflict: "task_id" });
      if (error) return res({ error: `crm_tasks: ${error.message}` }, { status: 500 });
    }
    tasksSynced = taskRows.length;
    tasksRemoved = await removeMissingTasks(new Set(taskRows.map((t) => t.task_id)), tasksReadFor);
  }
  await recordSyncRun("clickmassa-opportunities");
  return res({
    ok: true,
    from,
    to,
    found: rows.length,
    originsUpdated,
    removed: notFound.length,
    propostasDatas: propostasErro ? { erro: propostasErro } : propostasGravadas,
    ...(opts.withTasks
      ? { tasksSynced, tasksRemoved, tasksReadFor: tasksReadFor.length, taskErrors }
      : {}),
    errors,
    skipped,
    errorReasons,
  });
}
