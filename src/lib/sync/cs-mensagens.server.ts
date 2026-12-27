import { randomUUID } from "crypto";
import { readFile } from "fs/promises";
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { MSG_NPS5, notaCinco, nps5Devida, primeiroNome, TEXTO_NPS5 } from "@/lib/sucesso-cliente";

// Mensagens da automação do Sucesso do Cliente (pedido do CS em 22/12/2026), com as mesmas chamadas
// da tela do ClickMassa: atendimento aberto → POST /messages/{id}; senão abre um no departamento
// Sucesso do Cliente (8) com POST /tickets já levando a mensagem.

type Obj = Record<string, unknown>;
type Ctx = { base: string; headers: Record<string, string>; token: string };
const FILA_CS = 8;
/** Trava própria das mensagens: true = só os cards de teste (cs_automacao_config.teste_opportunity_ids). */
export const MENSAGENS_SO_TESTE = false;
const tempo = (ms = 20_000) => ({ signal: AbortSignal.timeout(ms) });

/** Pode mandar a este card agora? Com a trava, só cards de teste; sem ela, segue a automação do CS. */
export const podeEnviar = (
  cfg: { ativo: boolean; modo_teste: boolean },
  testes: Set<string>,
  id: string,
) => (MENSAGENS_SO_TESTE ? testes.has(id) : cfg.ativo && (!cfg.modo_teste || testes.has(id)));

/** Envio que estourou o tempo pode ter saído: conta como feito (melhor não mandar duas vezes). */
const INCERTO = "INCERTO: tempo esgotado no envio, pode ter saído";
/** Canal Campanha Hispana: atende em espanhol e as mensagens só existem em português (22/12). */
const CONEXAO_HISPANA = 93;
/** Contatos sem card no funil que também recebem a mensagem da nota 5 (teste da Thayanne, 22/12). */
const CONTATOS_TESTE_NPS5 = [276965];
/** Arte "vale prêmios" (a mesma dos templates do CS), anexada com o texto da nota 5 na legenda. */
export const FOTO_NPS5 = "scripts/sync/imagens/orc-clube-vale-premios.jpg";
/** true = foto só para CONTATOS_TESTE_NPS5; os clientes seguem recebendo só o texto. */
export const FOTO_NPS5_SO_TESTE = true;
const PULADO_ESPANHOL = "pulado: canal hispano (mensagem só em português)";
export const resultadoDe = (erro: string | null) =>
  erro && erro !== INCERTO && erro !== PULADO_ESPANHOL ? "erro" : "ok";

const userIdDoToken = (token: string) => {
  const id = Number(
    (JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString() || "{}") as Obj)[
      "id"
    ],
  );
  return Number.isFinite(id) ? id : null;
};

/** Template aprovado com esse nome na conexão (cada conexão tem o seu hsmId). */
const cacheTemplates = new Map<string, Obj[]>();
async function acharTemplate(c: Ctx, nome: string, whatsappId: number): Promise<Obj | null> {
  if (!cacheTemplates.has(c.base)) {
    const todos: Obj[] = [];
    for (let p = 1; p <= 40; p++) {
      const r = await fetch(`${c.base}/templates?pageNumber=${p}`, {
        headers: c.headers,
        ...tempo(),
      });
      if (!r.ok) throw new Error(`templates HTTP ${r.status}`);
      const d = (await r.json()) as { templates?: Obj[]; hasMore?: boolean };
      todos.push(...(d.templates ?? []));
      if (!d.hasMore) break;
    }
    cacheTemplates.set(c.base, todos);
  }
  return (
    cacheTemplates
      .get(c.base)!
      .find(
        (t) => t["name"] === nome && t["whatsappId"] === whatsappId && t["status"] === "APPROVED",
      ) ?? null
  );
}

/** Lê a foto do repositório; null se não der (a mensagem então sai só com o texto). */
async function lerFoto(caminho: string): Promise<Blob | null> {
  try {
    return new Blob([new Uint8Array(await readFile(caminho))], { type: "image/jpeg" });
  } catch (e) {
    console.warn("foto não lida:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Corpo multipart com a foto em "medias" (padrão Whaticket/Izing). O ClickMassa não documenta;
 * confirmado em 27/12/2026 com um envio real ao contato de teste.
 */
export function corpoComFoto(foto: Blob, legenda: string): FormData {
  const f = new FormData();
  f.append("read", "1");
  f.append("fromMe", "true");
  f.append("idFront", randomUUID());
  f.append("body", legenda);
  f.append("medias", foto, "orc-clube.jpg");
  return f;
}

/** Envia um template (com o primeiro nome em {{1}}) ou um texto livre ao contato. */
export async function enviarAoContato(
  c: Ctx,
  contactId: number,
  nomeContato: string,
  m: { template: string } | { texto: string; foto?: string },
  numero?: string | null,
): Promise<string | null> {
  let enviando = false;
  try {
    const r = await fetch(`${c.base}/tickets/${contactId}/lastTicket`, {
      headers: c.headers,
      ...tempo(),
    });
    if (!r.ok) return `lastTicket HTTP ${r.status}`;
    const t = ((await r.json()) ?? {}) as Obj;
    const whatsappId = Number(t["whatsappId"]);
    if (!t["id"] || !Number.isFinite(whatsappId))
      return "contato sem atendimento anterior (sem conexão)";
    if (whatsappId === CONEXAO_HISPANA) return PULADO_ESPANHOL;

    const nome = primeiroNome(nomeContato);
    let msg: Obj = { read: 1, fromMe: true, mediaUrl: "", idFront: randomUUID() };
    if ("template" in m) {
      const tpl = await acharTemplate(c, m.template, whatsappId);
      if (!tpl) return `template ${m.template} não aprovado na conexão ${whatsappId}`;
      const corpo = ((tpl["components"] as Obj[]) ?? []).find((x) => x["type"] === "BODY");
      msg = {
        ...msg,
        body: String(corpo?.["text"] ?? "").replace("{{1}}", nome),
        templateId: tpl["hsmId"],
        params: [nome],
        templateMediaId: tpl["templateMediaId"] ?? null,
        typeTemplate: tpl["templateType"] ?? null,
      };
    } else msg = { ...msg, body: m.texto };

    const foto = "foto" in m && m.foto ? await lerFoto(m.foto) : null;
    const postFoto = async (ticketId: unknown, legenda: string) => {
      const p = await fetch(`${c.base}/messages/${ticketId}`, {
        method: "POST",
        headers: c.headers, // sem Content-Type: o fetch põe o boundary do multipart
        body: corpoComFoto(foto!, legenda),
        signal: AbortSignal.timeout(60_000),
      });
      if (!p.ok) console.warn(`foto recusada: HTTP ${p.status}`, (await p.text()).slice(0, 200));
      return p.ok;
    };

    enviando = true;
    const post = async (ticketId: unknown) => {
      const p = await fetch(`${c.base}/messages/${ticketId}`, {
        method: "POST",
        headers: { ...c.headers, "Content-Type": "application/json" },
        body: JSON.stringify(msg),
        signal: AbortSignal.timeout(60_000),
      });
      return p.ok
        ? null
        : `messages HTTP ${p.status}: ${(await p.text().catch(() => "")).slice(0, 200)}`;
    };
    if (t["status"] === "open" || t["status"] === "pending") {
      // Foto com o texto na legenda; se o ClickMassa recusar, sai só o texto, como antes.
      if (foto && (await postFoto(t["id"], String(msg["body"])))) return null;
      return await post(t["id"]);
    }

    const novo = await fetch(`${c.base}/tickets`, {
      method: "POST",
      headers: { ...c.headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId,
        number: (t["contact"] as Obj | undefined)?.["number"] ?? numero,
        isActiveDemand: true,
        channel: t["channel"] ?? "waba",
        status: "open",
        whatsappId,
        queueId: FILA_CS,
        userId: userIdDoToken(c.token),
        templateCustomMedia: null,
        ...msg,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (novo.ok) {
      // O atendimento novo já nasce com o texto; a foto vai em seguida, sem legenda. O texto já
      // saiu: falha na foto não vira erro (senão a próxima rodada mandaria tudo de novo).
      if (foto) {
        try {
          const criado = (await novo.json()) as Obj;
          const id = criado["id"] ?? (criado["ticket"] as Obj | undefined)?.["id"];
          if (id) await postFoto(id, "");
          else console.warn("foto não enviada: POST /tickets não devolveu o id");
        } catch (e) {
          console.warn("foto não enviada:", e instanceof Error ? e.message : e);
        }
      }
      return null;
    }
    // 409: já há atendimento aberto (aberto entre a leitura e agora); manda nele.
    const txt = await novo.text().catch(() => "");
    if (novo.status === 409) {
      try {
        const err = JSON.parse((JSON.parse(txt) as Obj)["error"] as string) as Obj;
        if (err["id"]) return await post(err["id"]);
      } catch {
        /* cai no erro abaixo */
      }
    }
    return `tickets HTTP ${novo.status}: ${txt.slice(0, 200)}`;
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError" && enviando) return INCERTO;
    return e instanceof Error ? e.message : String(e);
  }
}

export async function ctxClickMassa(): Promise<Ctx> {
  const token = await getClickMassaToken();
  return {
    base: clickMassaBase(),
    token,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  };
}

/**
 * Nota 5 na pesquisa → 23 h depois, mensagem do ORC Clube (texto livre: a janela ainda está aberta).
 * Roda a cada 15 min (a janela entre 23 h e 24 h é curta). Candidatos: cards em Reserva concluída
 * (abertos ou ganhos) mexidos nos últimos 7 dias. Uma vez por card. Ver MENSAGENS_SO_TESTE.
 */
export async function rodarNps5(): Promise<{ ok: boolean; resumo: Obj }> {
  const db = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
  const { data: cfg } = await db
    .from("cs_automacao_config")
    .select("ativo, modo_teste, teste_opportunity_ids")
    .eq("id", 1)
    .single();
  if (!cfg) return { ok: false, resumo: { erro: "cs_automacao_config sem linha" } };
  const testes = new Set(((cfg.teste_opportunity_ids as number[]) ?? []).map(String));

  const desde = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data: cards, error } = await db
    .from("crm_opportunities")
    .select("opportunity_id")
    .eq("pipeline_step_id", 13)
    .in("status", ["open", "won"])
    .gte("updated_at", desde);
  if (error) return { ok: false, resumo: { erro: error.message } };
  const ids = new Set([
    ...(cards ?? []).map((r) => String(r.opportunity_id)),
    ...testes,
    ...CONTATOS_TESTE_NPS5.map((x) => `contato-${x}`),
  ]);

  const { data: feitosRows, error: feitosErr } = await db
    .from("cs_automacao_log")
    .select("opportunity_id")
    .eq("para_status", `msg_${MSG_NPS5}`)
    .eq("resultado", "ok");
  if (feitosErr) return { ok: false, resumo: { erro: `cs_automacao_log: ${feitosErr.message}` } };
  const feitos = new Set((feitosRows ?? []).map((r) => String(r.opportunity_id)));

  const c = await ctxClickMassa();
  const contatosVistos = new Set<string>();
  let lidos = 0;
  let enviados = 0;
  let erros = 0;
  for (const id of ids) {
    if (feitos.has(id)) continue;
    const contatoTeste = id.startsWith("contato-") ? id.slice(8) : null;
    const r = await fetch(
      contatoTeste ? `${c.base}/contacts/${contatoTeste}` : `${c.base}/opportunity/${id}`,
      { headers: c.headers, ...tempo() },
    );
    if (!r.ok) continue;
    const lido = (await r.json()) as Obj;
    // Contato de teste sem card: monta o mesmo formato do card.
    const o: Obj = contatoTeste
      ? { contactId: lido["id"], contact: lido, name: lido["name"], pipelineStepId: null }
      : lido;
    const contactId = Number(o["contactId"]);
    if (!contactId || contatosVistos.has(String(contactId))) continue;
    contatosVistos.add(String(contactId));
    const lt = await fetch(`${c.base}/tickets/${contactId}/lastTicket`, {
      headers: c.headers,
      ...tempo(),
    });
    if (!lt.ok) continue;
    const t = ((await lt.json()) ?? {}) as Obj;
    if (!t["id"]) continue;
    const h = await fetch(`${c.base}/messages/${t["id"]}?contactId=${contactId}&pageNumber=1`, {
      headers: c.headers,
      ...tempo(),
    });
    if (!h.ok) continue;
    lidos++;
    const n = notaCinco(((await h.json()) as { messages?: Obj[] }).messages ?? []);
    if (!n || !nps5Devida(Date.now(), n)) continue;
    if (!contatoTeste && !podeEnviar(cfg, testes, id)) continue;
    const nome = String((o["contact"] as Obj | undefined)?.["name"] ?? o["name"] ?? "");
    const erro = await enviarAoContato(
      c,
      contactId,
      nome,
      {
        texto: TEXTO_NPS5(primeiroNome(nome)),
        ...(!FOTO_NPS5_SO_TESTE || contatoTeste ? { foto: FOTO_NPS5 } : {}),
      },
      String((o["contact"] as Obj | undefined)?.["number"] ?? ""),
    );
    if (resultadoDe(erro) === "erro") erros++;
    else enviados++;
    const { error: logErr } = await db.from("cs_automacao_log").insert({
      opportunity_id: id,
      nome: String(o["name"] ?? ""),
      de_etapa: o["pipelineStepId"] == null ? null : Number(o["pipelineStepId"]),
      para_etapa: 13,
      para_status: `msg_${MSG_NPS5}`,
      modo: cfg.modo_teste ? "teste" : "real",
      resultado: resultadoDe(erro),
      erro,
    });
    // Sem o registro, a próxima rodada mandaria de novo: para tudo.
    if (logErr)
      return { ok: false, resumo: { erro: `cs_automacao_log (card ${id}): ${logErr.message}` } };
  }
  return { ok: erros === 0, resumo: { candidatos: ids.size, lidos, enviados, erros } };
}

/** Teste manual da foto: manda a mensagem da nota 5 agora, só aos contatos de teste, sem log. */
export async function testarFotoNps5(): Promise<Obj[]> {
  const c = await ctxClickMassa();
  const out: Obj[] = [];
  for (const id of CONTATOS_TESTE_NPS5) {
    const r = await fetch(`${c.base}/contacts/${id}`, { headers: c.headers, ...tempo() });
    if (!r.ok) {
      out.push({ id, erro: `contacts HTTP ${r.status}` });
      continue;
    }
    const contato = (await r.json()) as Obj;
    const nome = String(contato["name"] ?? "");
    const erro = await enviarAoContato(
      c,
      id,
      nome,
      { texto: TEXTO_NPS5(primeiroNome(nome)), foto: FOTO_NPS5 },
      String(contato["number"] ?? ""),
    );
    out.push({ id, erro });
  }
  return out;
}
