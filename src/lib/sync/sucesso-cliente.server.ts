import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  agoraOrlando,
  campo,
  decidir,
  diaNum,
  HORA_PADRAO,
  hojeOrlando,
  lerDia,
  lerHora,
  momento,
  numDia,
  PRAZOS,
  templatesDevidos,
  type Decisao,
} from "@/lib/sucesso-cliente";
import { enviarAoContato, podeEnviar, resultadoDe } from "@/lib/sync/cs-mensagens.server";

// Automação do funil Sucesso do Cliente. Roda no GitHub Actions depois da sincronização de
// oportunidades (scripts/sync/sucesso-cliente.ts), sem gastar o CPU da Vercel.
// 1) Lê no ClickMassa cada card aberto do funil (as datas são campos do CONTATO).
// 2) Decide a etapa pelas datas (src/lib/sucesso-cliente.ts) e grava a situação em cs_automacao_previa.
// 3) Só com cs_automacao_config.ativo: move de verdade (em modo teste, só os cards de teste).
//    ÚNICA escrita: PUT /opportunity/{id}/status, a mesma da tela, que dispara os fluxos ligados à etapa.

type Obj = Record<string, unknown>;
const ETAPAS_LIDAS = [7, 8, 9, 10, 11, 12, 13];
const HORA_INICIO = 9; // Orlando
const HORA_FIM = 19;
/** Motivo de encerramento "Encerramento (Pesquisa) CS" (GET /closing-reason). */
const MOTIVO_ENCERRAMENTO_PESQUISA_CS = 313;

/**
 * Encerra o último atendimento do contato, com a mesma chamada do botão "Fechar atendimento" do
 * ClickMassa (GET /tickets/{contato}/lastTicket e PUT /tickets/{id}).
 */
async function encerrarAtendimento(
  base: string,
  headers: Record<string, string>,
  token: string,
  contactId: number,
): Promise<{ resultado: "encerrado" | "sem_aberto" | "erro"; erro: string | null }> {
  try {
    const r = await fetch(`${base}/tickets/${contactId}/lastTicket`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (r.status === 404) return { resultado: "sem_aberto", erro: "contato sem atendimento" };
    if (!r.ok) return { resultado: "erro", erro: `lastTicket HTTP ${r.status}` };
    const t = (await r.json()) as Obj;
    if (t["id"] == null) return { resultado: "sem_aberto", erro: "contato sem atendimento" };
    if (t["status"] !== "open" && t["status"] !== "pending")
      return { resultado: "sem_aberto", erro: `atendimento ${t["id"]} já ${t["status"]}` };
    // userId: o usuário da integração (o mesmo do login), como a tela manda o usuário logado.
    const userId = Number(
      (JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString() || "{}") as Obj)[
        "id"
      ],
    );
    const put = await fetch(`${base}/tickets/${t["id"]}`, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "closed",
        userId: Number.isFinite(userId) ? userId : null,
        reason: MOTIVO_ENCERRAMENTO_PESQUISA_CS,
        queueId: 8, // Sucesso do Cliente: a resposta do cliente volta para cá, não para a IA do Comercial
        startTicket: false,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (put.ok) return { resultado: "encerrado", erro: null };
    // Confere antes de chamar de erro (tempo esgotado pode ter encerrado mesmo assim).
    const again = await fetch(`${base}/tickets/${contactId}/lastTicket`, { headers });
    const t2 = again.ok ? ((await again.json()) as Obj) : null;
    if (t2 && t2["id"] === t["id"] && t2["status"] === "closed")
      return { resultado: "encerrado", erro: null };
    return {
      resultado: "erro",
      erro: `encerrar HTTP ${put.status}: ${(await put.text().catch(() => "")).slice(0, 200)}`,
    };
  } catch (e) {
    return { resultado: "erro", erro: e instanceof Error ? e.message : String(e) };
  }
}

type Cfg = {
  ativo: boolean;
  modo_teste: boolean;
  teste_opportunity_ids: number[];
  ligado_em: string | null;
  previa_dias_antes: number;
  ganho_dias_apos_retorno: number;
};

export async function rodarAutomacaoSucessoCliente(): Promise<{ ok: boolean; resumo: Obj }> {
  const db = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
  const { data: cfgRow, error: cfgErr } = await db
    .from("cs_automacao_config")
    .select("*")
    .eq("id", 1)
    .single();
  if (cfgErr || !cfgRow)
    return {
      ok: false,
      resumo: {
        erro: `cs_automacao_config: ${cfgErr?.message ?? "sem linha"} (rode sql-para-gravar/sucesso_cliente_automacao.sql)`,
      },
    };
  const cfg = cfgRow as Cfg;
  const testes = new Set((cfg.teste_opportunity_ids ?? []).map(String));
  const hoje = hojeOrlando();
  const agora = agoraOrlando();
  const corte = cfg.ligado_em ?? hoje; // desligada: simula como se ligasse hoje
  // A coluna ganho_dias_apos_retorno guarda, desde 09/12, os dias depois de entrar em Concluída.
  const regras = {
    previaDiasAntes: cfg.previa_dias_antes,
    ganhoDiasAposConcluida: cfg.ganho_dias_apos_retorno,
  };

  // Candidatos: abertos do funil no banco (sync de hora em hora) + cards de teste.
  const ids = new Set<string>(testes);
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("crm_opportunities")
      .select("opportunity_id")
      .eq("status", "open")
      .in("pipeline_step_id", ETAPAS_LIDAS)
      .order("opportunity_id")
      .range(from, from + 999);
    if (error) return { ok: false, resumo: { erro: error.message } };
    (data ?? []).forEach((r) => ids.add(String(r.opportunity_id)));
    if ((data ?? []).length < 1000) break;
  }
  // Ganhos recentes em Concluída: só para o template de 10 dias depois da devolução.
  {
    const { data, error } = await db
      .from("crm_opportunities")
      .select("opportunity_id")
      .eq("status", "won")
      .eq("pipeline_step_id", 13)
      .gte("updated_at", new Date(Date.now() - 20 * 86_400_000).toISOString());
    if (error) return { ok: false, resumo: { erro: error.message } };
    (data ?? []).forEach((r) => ids.add(String(r.opportunity_id)));
  }

  const base = clickMassaBase();
  const token = await getClickMassaToken();
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };

  // Leitura ao vivo (estado de agora, não o do banco).
  const lidos: Obj[] = [];
  let falhasLeitura = 0;
  const fila = [...ids];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (fila.length) {
        const id = fila.shift()!;
        let ok = false;
        for (let t = 0; t < 3 && !ok; t++) {
          try {
            const r = await fetch(`${base}/opportunity/${id}`, {
              headers,
              signal: AbortSignal.timeout(15_000),
            });
            if (r.status === 404 || r.status === 400) ok = true;
            else if (r.ok) {
              const o = (await r.json()) as Obj;
              if (o["id"] != null) lidos.push(o);
              ok = true;
            } else await new Promise((res) => setTimeout(res, 500 * 2 ** t));
          } catch {
            await new Promise((res) => setTimeout(res, 500 * 2 ** t));
          }
        }
        if (!ok) falhasLeitura++;
      }
    }),
  );
  if (lidos.length === 0)
    return { ok: false, resumo: { erro: "nenhum card lido do ClickMassa", falhasLeitura } };

  // As datas são do contato: com dois cards abertos no funil, não dá para saber de qual viagem são.
  const abertosPorContato = new Map<string, number>();
  for (const o of lidos)
    if (o["status"] === "open" && ETAPAS_LIDAS.includes(Number(o["pipelineStepId"])))
      abertosPorContato.set(
        String(o["contactId"]),
        (abertosPorContato.get(String(o["contactId"])) ?? 0) + 1,
      );

  // Movimentos já feitos (nunca repete o mesmo destino, mesmo que a equipe puxe o card de volta),
  // com o momento (relógio de Orlando) em que a automação levou cada card para Concluída.
  const feitos = new Set<string>();
  const entrouConcluidaPorNos = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("cs_automacao_log")
      .select("opportunity_id, para_etapa, para_status, criado_em")
      .eq("resultado", "ok")
      .range(from, from + 999);
    if (error) return { ok: false, resumo: { erro: `cs_automacao_log: ${error.message}` } };
    (data ?? []).forEach((r) => {
      feitos.add(`${r.opportunity_id}|${r.para_etapa}|${r.para_status}`);
      if (r.para_etapa === 13 && r.para_status === "open")
        entrouConcluidaPorNos.set(String(r.opportunity_id), agoraOrlando(new Date(r.criado_em)));
    });
    if ((data ?? []).length < 1000) break;
  }
  /** Entrada em Concluída: a hora do nosso movimento; se foi a equipe, o dia do ClickMassa (meio-dia). */
  const entrouConcluida = (o: Obj): number | null => {
    if (Number(o["pipelineStepId"]) !== 13) return null;
    const nosso = entrouConcluidaPorNos.get(String(o["id"]));
    if (nosso != null) return nosso;
    const dia = String(o["pipelineUpdatedAt"] ?? "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(dia) ? momento(dia, 12 * 60) : null;
  };

  type Linha = { o: Obj; d: Decisao; entregaRaw: string | null; retornoRaw: string | null };
  const linhas: Linha[] = lidos.map((o) => {
    const cf = ((o["contact"] as Obj | undefined)?.["customFields"] ?? {}) as Obj;
    const entregaRaw = campo(cf, "data e hora de entrega");
    const retornoRaw = campo(cf, "data e hora de retorno");
    const d = decidir(
      {
        etapa: Number(o["pipelineStepId"]),
        status: String(o["status"]),
        criadoEm: String(o["createdAt"] ?? new Date().toISOString()),
        entregaRaw,
        retornoRaw,
        duplicado: (abertosPorContato.get(String(o["contactId"])) ?? 0) > 1,
        teste: testes.has(String(o["id"])),
        entrouConcluidaEm: entrouConcluida(o),
      },
      agora,
      corte,
      regras,
    );
    return { o, d, entregaRaw, retornoRaw };
  });

  // Mover dispara o fluxo do ClickMassa na hora (e a Espera em dias conta dali): só de dia em Orlando.
  // A simulação roda toda hora.
  const horaOrlando = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
  const horarioComercial = horaOrlando >= HORA_INICIO && horaOrlando < HORA_FIM;
  let movidos = 0;
  let errosMover = 0;
  for (const l of linhas) {
    if (l.d.situacao !== "mover") continue;
    const id = String(l.o["id"]);
    const chave = `${id}|${l.d.etapaAlvo}|${l.d.statusAlvo}`;
    if (feitos.has(chave)) {
      l.d = {
        ...l.d,
        situacao: "em_dia",
        motivo: "já movido antes pela automação (a equipe mudou depois)",
      };
      continue;
    }
    const real = cfg.ativo && (!cfg.modo_teste || testes.has(id)) && horarioComercial;
    if (!real) continue;
    let erro: string | null = null;
    try {
      const r = await fetch(`${base}/opportunity/${id}/status`, {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ status: l.d.statusAlvo, pipelineStepId: l.d.etapaAlvo }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!r.ok) erro = `HTTP ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`;
    } catch (e) {
      erro = e instanceof Error ? e.message : String(e);
    }
    // Tempo esgotado não quer dizer que não moveu: confere o card antes de chamar de erro
    // (senão a próxima execução moveria de novo e o fluxo dispararia duas vezes).
    if (erro) {
      try {
        const r = await fetch(`${base}/opportunity/${id}`, {
          headers,
          signal: AbortSignal.timeout(15_000),
        });
        const o = r.ok ? ((await r.json()) as Obj) : null;
        if (o && Number(o["pipelineStepId"]) === l.d.etapaAlvo && o["status"] === l.d.statusAlvo)
          erro = null;
      } catch {
        /* fica como erro */
      }
    }
    if (erro) errosMover++;
    else movidos++;
    const { error: logErr } = await db.from("cs_automacao_log").insert({
      opportunity_id: id,
      nome: String(l.o["name"] ?? ""),
      de_etapa: Number(l.o["pipelineStepId"]),
      para_etapa: l.d.etapaAlvo,
      para_status: l.d.statusAlvo,
      entrega: l.d.entrega,
      retorno: l.d.retorno,
      modo: cfg.modo_teste ? "teste" : "real",
      resultado: erro ? "erro" : "ok",
      erro,
    });
    // Sem o registro, a próxima execução moveria de novo: para tudo.
    if (logErr)
      return {
        ok: false,
        resumo: {
          erro: `cs_automacao_log (card ${id} ${erro ? "não movido" : "MOVIDO"}): ${logErr.message}`,
          movidos,
        },
      };
    if (!erro) {
      if (l.d.etapaAlvo === 13 && l.d.statusAlvo === "open") feitos.add(chave);
      l.d = { ...l.d, situacao: "em_dia", motivo: `movido agora (de ${l.o["pipelineStepId"]})` };
    }
  }

  // 1 dia depois de Concluída → encerra o atendimento com "Encerramento (Pesquisa) CS", como a equipe faz na
  // oportunidade: é o encerramento que dispara a pesquisa de satisfação (fluxo 72/79).
  // Só nos cards que a própria automação levou para Concluída, uma vez por card. Atendimento já
  // fechado: não faz nada (a pesquisa já saiu quando a equipe encerrou).
  let encerrados = 0;
  let semAtendimentoAberto = 0;
  let errosEncerrar = 0;
  for (const l of linhas) {
    const id = String(l.o["id"]);
    if (!feitos.has(`${id}|13|open`) || feitos.has(`${id}|13|encerrado`)) continue;
    // Ainda aberto em Concluída (se a equipe tirou de lá, não encerra) e 1 dia depois de a
    // automação levá-lo para lá (a pesquisa de satisfação sai no dia seguinte, como no fluxo).
    const emConcluida = l.o["status"] === "open" && Number(l.o["pipelineStepId"]) === 13;
    const entrou = entrouConcluidaPorNos.get(id);
    if (!emConcluida || entrou == null) continue;
    if (agora < entrou + PRAZOS.satisfacaoHorasDepoisConcluida * 60) continue;
    if (!(cfg.ativo && (!cfg.modo_teste || testes.has(id)) && horarioComercial)) continue;
    const r = await encerrarAtendimento(base, headers, token, Number(l.o["contactId"]));
    if (r.resultado === "sem_aberto") {
      semAtendimentoAberto++;
    } else if (r.resultado === "erro") errosEncerrar++;
    else encerrados++;
    const { error: logErr } = await db.from("cs_automacao_log").insert({
      opportunity_id: id,
      nome: String(l.o["name"] ?? ""),
      de_etapa: 13,
      para_etapa: 13,
      para_status: "encerrado",
      entrega: l.d.entrega,
      retorno: l.d.retorno,
      modo: cfg.modo_teste ? "teste" : "real",
      // Sem atendimento aberto também conta como feito (não tenta de novo toda hora).
      resultado: r.resultado === "erro" ? "erro" : "ok",
      erro: r.resultado === "erro" ? r.erro : r.resultado === "sem_aberto" ? r.erro : null,
    });
    if (logErr)
      return {
        ok: false,
        resumo: { erro: `cs_automacao_log (encerramento do card ${id}): ${logErr.message}` },
      };
  }

  // Templates do CS (22/12): 72 h depois da entrega (cs_72h_chegada) e 10 dias depois da devolução
  // (cs_10d_finalizar). Uma vez por card, de dia em Orlando. Contato com outro card aberto no funil
  // fica de fora (as datas do contato podem ser da outra viagem).
  const msgFeitas = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("cs_automacao_log")
      .select("opportunity_id, para_status")
      .like("para_status", "msg_%")
      .eq("resultado", "ok")
      .range(from, from + 999);
    if (error) return { ok: false, resumo: { erro: `cs_automacao_log: ${error.message}` } };
    (data ?? []).forEach((r) => msgFeitas.add(`${r.opportunity_id}|${r.para_status}`));
    if ((data ?? []).length < 1000) break;
  }
  let mensagens = 0;
  let errosMensagem = 0;
  for (const l of linhas) {
    const id = String(l.o["id"]);
    const etapa = Number(l.o["pipelineStepId"]);
    const aberto = l.o["status"] === "open";
    const ganho = l.o["status"] === "won" && etapa === 13;
    if (!(aberto && etapa >= 8 && etapa <= 13) && !ganho) continue;
    if ((abertosPorContato.get(String(l.o["contactId"])) ?? 0) > (aberto ? 1 : 0)) continue;
    if (!l.entregaRaw) continue;
    const criado = String(l.o["createdAt"] ?? "").slice(0, 10) || hoje;
    const ent = lerDia(l.entregaRaw, numDia(diaNum(criado) - 7));
    if (!ent) continue;
    const ret = l.retornoRaw ? lerDia(l.retornoRaw, ent) : null;
    if (ret && (diaNum(ret) < diaNum(ent) || diaNum(ret) - diaNum(ent) > 120)) continue;
    const devidos = templatesDevidos(
      agora,
      momento(ent, lerHora(l.entregaRaw) ?? HORA_PADRAO),
      ret ? momento(ret, lerHora(l.retornoRaw) ?? HORA_PADRAO) : null,
    );
    for (const tpl of devidos) {
      if (msgFeitas.has(`${id}|msg_${tpl}`)) continue;
      if (!podeEnviar(cfg, testes, id) || !horarioComercial) continue;
      const contato = l.o["contact"] as Obj | undefined;
      const erro = await enviarAoContato(
        { base, headers, token },
        Number(l.o["contactId"]),
        String(contato?.["name"] ?? l.o["name"] ?? ""),
        { template: tpl },
        String(contato?.["number"] ?? ""),
      );
      if (resultadoDe(erro) === "erro") errosMensagem++;
      else mensagens++;
      const { error: logErr } = await db.from("cs_automacao_log").insert({
        opportunity_id: id,
        nome: String(l.o["name"] ?? ""),
        de_etapa: etapa,
        para_etapa: etapa,
        para_status: `msg_${tpl}`,
        entrega: ent,
        retorno: ret,
        modo: cfg.modo_teste ? "teste" : "real",
        resultado: resultadoDe(erro),
        erro,
      });
      if (logErr)
        return {
          ok: false,
          resumo: { erro: `cs_automacao_log (mensagem ${tpl} do card ${id}): ${logErr.message}` },
        };
    }
  }

  // Foto de agora para a tela (substitui a anterior).
  const agoraIso = new Date().toISOString();
  const previa = linhas
    .filter((l) => l.d.situacao !== "fora")
    .map((l) => ({
      opportunity_id: String(l.o["id"]),
      lead_id: l.o["contactId"] ? `cm-${l.o["contactId"]}` : null,
      nome: String(l.o["name"] ?? (l.o["contact"] as Obj | undefined)?.["name"] ?? ""),
      etapa_atual: Number(l.o["pipelineStepId"]),
      etapa_alvo: l.d.etapaAlvo,
      status_alvo: l.d.statusAlvo,
      entrega: l.d.entrega,
      retorno: l.d.retorno,
      entrega_raw: l.entregaRaw,
      retorno_raw: l.retornoRaw,
      situacao: l.d.situacao,
      motivo: l.d.motivo,
      atualizado_em: agoraIso,
    }));
  for (let i = 0; i < previa.length; i += 500) {
    const { error } = await db
      .from("cs_automacao_previa")
      .upsert(previa.slice(i, i + 500), { onConflict: "opportunity_id" });
    if (error) return { ok: false, resumo: { erro: `cs_automacao_previa: ${error.message}` } };
  }
  await db.from("cs_automacao_previa").delete().lt("atualizado_em", agoraIso);

  const contagem: Record<string, number> = {};
  linhas.forEach((l) => (contagem[l.d.situacao] = (contagem[l.d.situacao] ?? 0) + 1));
  const resumo = {
    hoje,
    corte,
    ativo: cfg.ativo,
    modo_teste: cfg.modo_teste,
    horarioComercial,
    lidos: lidos.length,
    falhasLeitura,
    movidos,
    errosMover,
    encerrados,
    semAtendimentoAberto,
    errosEncerrar,
    mensagens,
    errosMensagem,
    ...contagem,
  };
  await db
    .from("cs_automacao_config")
    .update({ ultima_execucao: agoraIso, ultimo_resumo: resumo })
    .eq("id", 1);
  return { ok: errosMover === 0 && errosEncerrar === 0 && errosMensagem === 0, resumo };
}
