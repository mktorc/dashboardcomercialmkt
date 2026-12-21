/**
 * Lê as conversas novas do ClickMassa (crm_conversas, gravadas pelo webhook do histórico) e pede ao Gemini as objeções
 * do cliente, como o vendedor respondeu e o resultado. Grava uma linha por objeção em crm_objecoes e o resumo em
 * crm_conversas.analise. Roda no GitHub Actions (fora da CPU da Vercel). Não fala com cliente; do ClickMassa só lê o canal do ticket.
 *
 * Uso: npx tsx scripts/analisar-conversas.ts [--limite=40] [--dry-run] [--tickets=1,2]
 * Precisa de SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e GEMINI_API_KEY; com CLICKMASSA_* busca o canal que faltar.
 */
import { createClient } from "@supabase/supabase-js";
import { CARROS_HQ, CATEGORIAS, montarTranscricao, type Analise } from "@/lib/objecoes";
import { canalDoTicket } from "@/lib/objecoes-canal.server";

const API = "https://generativelanguage.googleapis.com";
const seco = process.argv.includes("--dry-run");
const limite = Number(/--limite=(\d+)/.exec(process.argv.join(" "))?.[1] ?? 40);

const url = process.env["SUPABASE_URL"];
const chave = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const gemini = process.env["GEMINI_API_KEY"];
if (!url || !chave || !gemini) {
  console.error("Faltam SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY ou GEMINI_API_KEY.");
  process.exit(1);
}
const db = createClient(url, chave, { auth: { persistSession: false } });

const SCHEMA = {
  type: "object",
  properties: {
    resumo: { type: "string" },
    interesse: { type: "string", enum: ["cotacao", "reserva_existente", "suporte", "outro"] },
    resultado: {
      type: "string",
      enum: ["fechou", "negociando", "perdeu", "sem_retorno", "outro"],
    },
    nota_atendimento: { type: "integer" },
    objecoes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          categoria: { type: "string", enum: CATEGORIAS.map((c) => c.id) },
          fala_cliente: { type: "string" },
          resposta_vendedor: { type: "string" },
          contornou: { type: "string", enum: ["sim", "parcial", "nao", "sem_resposta"] },
          sugestao: { type: "string" },
          carro_pedido: { type: "string", enum: [...CARROS_HQ] },
          retirada_pedida: { type: "string" },
        },
        required: ["categoria", "fala_cliente", "contornou"],
      },
    },
  },
  required: ["resumo", "interesse", "resultado", "nota_atendimento", "objecoes"],
};

const PROMPT = `Você analisa atendimentos de WhatsApp de uma locadora de carros em Orlando (Orlando Rent Car) que vende para brasileiros.
Leia a conversa entre CLIENTE e VENDEDOR e responda em JSON:
- resumo: 1 frase do que o cliente queria e como terminou.
- interesse: cotacao (quer alugar), reserva_existente (já tem reserva), suporte, ou outro.
- resultado: fechou (reservou/pagou), negociando (ficou de responder), perdeu (desistiu/foi para outra), sem_retorno (sumiu), outro.
- nota_atendimento: 1 a 5 para o vendedor (rapidez, clareza, se respondeu as dúvidas, se conduziu ao fechamento).
- objecoes: cada dúvida, resistência ou motivo de hesitação do CLIENTE que pode impedir a compra. Só o que o cliente disse de fato.
  categorias: ${CATEGORIAS.map((c) => `${c.id} (${c.desc})`).join("; ")}.
  fala_cliente: o trecho do cliente, curto, sem nome/telefone/e-mail.
  resposta_vendedor: como o vendedor respondeu, resumido (vazio se não respondeu).
  contornou: sim, parcial, nao ou sem_resposta.
  sugestao: em 1 frase, a melhor resposta para essa objeção (para treinar a equipe).
  carro_pedido: a categoria que o cliente queria, só se der para saber pela conversa: ${CARROS_HQ.join(", ")} (sedan = Midsize Sedan; SUV médio = Midsize Suv; SUV grande = Fullsize Suv; minivan = Mini Van 8 Seats; Suburban/Tahoe/Yukon = SUV Executive; van 12 lugares = Van 12 Seats). Vazio se não der.
  retirada_pedida: a data de retirada pedida, no formato AAAA-MM-DD, só se aparecer na conversa. Vazio se não.
Se não houver objeção, devolva objecoes vazio. Não invente.
Formato exato da resposta (JSON):
${JSON.stringify(SCHEMA.properties)}

CONVERSA:
`;

async function analisar(transcricao: string): Promise<Analise> {
  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: PROMPT + transcricao }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      // Sem responseSchema: com ele o Gemini passava de 90 s por conversa. O formato vai no texto do pedido.
      thinkingConfig: { thinkingBudget: 512 },
    },
  });
  // Dois modelos, uma tentativa cada, 45 s no máximo: a troca em cadeia da Base de Conhecimento
  // (até 8 modelos × 2 tentativas) prendia uma conversa por mais de 10 minutos.
  const modelos = [process.env["GEMINI_MODEL"] || "gemini-3.5-flash-lite", "gemini-3.5-flash"];
  let res = new Response("sem modelo", { status: 503 });
  for (const model of modelos) {
    // 429 = limite por minuto da chave (não é por dia): espera e tenta de novo no mesmo modelo.
    for (let t = 0; t < 4; t++) {
      res = await fetch(`${API}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": gemini! },
        body,
        signal: AbortSignal.timeout(45_000),
      }).catch(() => new Response("timeout", { status: 503 }));
      if (res.status !== 429) break;
      await new Promise((r) => setTimeout(r, 30_000 * (t + 1)));
    }
    if (res.ok) break;
  }
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const out = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const raw = (out.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  // Sem schema na API: confere o mínimo aqui (categoria fora da lista vira "outro").
  const a = JSON.parse(raw) as Analise;
  if (!a || typeof a.resultado !== "string")
    throw new Error(`resposta fora do formato: ${raw.slice(0, 200)}`);
  const ids = new Set<string>(CATEGORIAS.map((c) => c.id));
  a.objecoes = (Array.isArray(a.objecoes) ? a.objecoes : [])
    .filter((o) => o && o.fala_cliente)
    .map((o) => ({ ...o, categoria: ids.has(o.categoria) ? o.categoria : "outro" }));
  return a;
}

// --tickets=1,2,3 reanalisa só esses (ex.: depois de mudar as categorias).
const soTickets = /--tickets=([\d,]+)/.exec(process.argv.join(" "))?.[1]?.split(",");
const base = db.from("crm_conversas").select("ticket_id, vendedor, payload");
const { data: conversas, error } = await (
  soTickets ? base.in("ticket_id", soTickets) : base.is("analisado_em", null)
)
  // Mais novas primeiro: o backup antigo (47 mil conversas) não segura as que chegam pelo webhook.
  .order("recebido_em", { ascending: false })
  .limit(limite);
if (error) throw error;
console.log(`${conversas.length} conversas para analisar`);

let ok = 0;
let falhas = 0;
// 4 conversas por vez: uma chamada lenta do Gemini não segura a fila inteira.
async function processar(c: (typeof conversas)[number]) {
  const t = montarTranscricao(c.payload);
  const inicio = Date.now();
  try {
    // Conversa sem fala do cliente com texto (só áudio/figurinha ou só mensagem do vendedor): nada para analisar.
    const analise: Analise | null = t.falasCliente === 0 ? null : await analisar(t.texto);
    if (seco) {
      console.log(
        c.ticket_id,
        c.vendedor,
        `${Date.now() - inicio} ms`,
        JSON.stringify(analise, null, 1),
      );
      return;
    }
    // Conversa do backup vem sem canal: pergunta ao ClickMassa só se houver objeção para gravar.
    const canal = t.canal ?? (analise?.objecoes.length ? await canalDoTicket(c.ticket_id) : null);
    const linhas = (analise?.objecoes ?? []).map((o) => ({
      ticket_id: c.ticket_id,
      vendedor: c.vendedor,
      canal,
      finalizado_em: t.finalizadoEm,
      categoria: o.categoria,
      fala_cliente: o.fala_cliente,
      resposta_vendedor: o.resposta_vendedor ?? null,
      contornou: o.contornou,
      resultado: analise!.resultado,
      sugestao: o.sugestao ?? null,
      carro_pedido: (CARROS_HQ as readonly string[]).includes(o.carro_pedido ?? "")
        ? o.carro_pedido
        : null,
      retirada_pedida: /^\d{4}-\d{2}-\d{2}$/.test(o.retirada_pedida ?? "")
        ? o.retirada_pedida
        : null,
    }));
    // Reanálise do mesmo ticket (reaberto): troca as objeções antigas.
    await db.from("crm_objecoes").delete().eq("ticket_id", c.ticket_id);
    if (linhas.length) {
      const { error: e } = await db.from("crm_objecoes").insert(linhas);
      if (e) throw e;
    }
    const { error: e2 } = await db
      .from("crm_conversas")
      .update({
        analise: analise ?? { pulada: "sem texto do cliente" },
        analisado_em: new Date().toISOString(),
      })
      .eq("ticket_id", c.ticket_id);
    if (e2) throw e2;
    ok++;
    console.log(
      `ticket ${c.ticket_id}: ${analise?.objecoes.length ?? 0} objeções (${Date.now() - inicio} ms)`,
    );
  } catch (e) {
    // Falha de uma conversa não para as outras; ela fica sem analisado_em e entra na próxima rodada.
    falhas++;
    console.error(`ticket ${c.ticket_id}:`, e instanceof Error ? e.message : e);
  }
}
for (let i = 0; i < conversas.length; i += 4)
  await Promise.all(conversas.slice(i, i + 4).map(processar));
console.log(`analisadas: ${ok}, falhas: ${falhas}`);
if (falhas && !ok) process.exit(1);
