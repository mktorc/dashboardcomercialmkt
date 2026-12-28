// Fila de Leads em tempo real, a partir do webhook do ClickMassa (Eventos PUSH).
// Substitui a varredura do GitHub Actions, cujo agendamento atrasa horas neste repositório.
// Lê o ClickMassa; grava lá só a transferência (cmTransferir) e, com nota_dica ligada, a nota interna da dica.
//
// - Contato criado/atualizado: quando a autodistribuição (ou outro caminho) põe o contato na carteira
//   de um vendedor da fila, o ClickMassa avisa com "UpdateContact". Registra o lead na fila
//   (fila_autodistribuido barra duplicidade, inclusive o que a IA já distribuiu).
// - Novo atendimento: se for lead novo esperando sem dono, grava na simulação quem a fila escolheria.
// - Qualquer evento de atendimento com dono: completa o dono real na simulação.
import {
  clickMassaBase,
  clickMassaTokenInvalido,
  getClickMassaToken,
} from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  canalDoTicket,
  primeiroVendedorInstagram,
  vendedorPeloNumeroDigitado,
} from "@/lib/fila-canal.server";
import {
  registrarCarteirasRecentes,
  type Contato as ContatoCarteira,
  type ResultadoAutodist,
} from "@/lib/sync/fila-autodistribuicao.server";
import {
  ehLead,
  lerVendedores,
  sugerir,
  type ResultadoSimulacao,
  type Ticket,
} from "@/lib/sync/fila-atribuicao.server";
import { avisarFilaVazia } from "@/lib/sync/fila-alerta.server";
import { notaDatasPendentes, notaDicaAposTransferir } from "@/lib/sync/fila-nota-dica.server";
import { toRow } from "@/lib/sync/clickmassa-opportunities.server";
import { formasDoNumero } from "@/lib/fila-dois-canais";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

// Carteira criada há até 2 h conta como lead novo (o aviso chega em segundos; folga para atrasos).
const JANELA_CARTEIRA_MS = 2 * 3_600_000;

// Login guardado enquanto a instância da Vercel estiver quente (o token de usuário vale ~8 h).
let tokenCache: { token: string; ate: number } | null = null;
async function token(): Promise<string> {
  if (tokenCache && tokenCache.ate > Date.now()) return tokenCache.token;
  const t = await getClickMassaToken();
  tokenCache = { token: t, ate: Date.now() + 4 * 3_600_000 };
  return t;
}

async function cmGet<T>(path: string): Promise<T> {
  const r = await fetch(`${clickMassaBase()}${path}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${await token()}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (r.status === 401) {
    tokenCache = null;
    clickMassaTokenInvalido();
  }
  if (!r.ok) throw new Error(`ClickMassa ${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

const ehObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Completa o dono real nas linhas da simulação ainda sem dono. */
/** `quando` = hora real da entrega (entrada na carteira), se conhecida; senão, agora. */
async function completarDono(ticketId: number, userId: number, quando?: string): Promise<void> {
  const { data } = await db
    .from("fila_simulacao")
    .select("criado_em")
    .eq("ticket_id", ticketId)
    .is("dono_cm_user_id", null)
    .maybeSingle();
  if (!data) return;
  const { data: v } = await db
    .from("vendedores")
    .select("nome")
    .eq("cm_user_id", userId)
    .maybeSingle();
  const agora = quando && Number.isFinite(Date.parse(quando)) ? new Date(quando) : new Date();
  await db
    .from("fila_simulacao")
    .update({
      dono_cm_user_id: userId,
      dono_nome: v?.nome ?? String(userId),
      dono_em: agora.toISOString(),
      espera_min: Math.max(0, Math.round((agora.getTime() - Date.parse(data.criado_em)) / 60_000)),
    })
    .eq("ticket_id", ticketId)
    .is("dono_cm_user_id", null);
}

async function eventoContato(contato: Record<string, unknown>): Promise<void> {
  const id = Number(contato["id"]);
  if (!Number.isFinite(id)) return;
  // A entrega ao vendedor não gera aviso de atendimento (o "Atendimento atualizado" fica desligado
  // pelo volume), mas gera "Contato atualizado": completa aqui o dono real na simulação.
  // O aviso pode não trazer as carteiras com a data de entrada: lê o contato completo.
  const c = await cmGet<ContatoCarteira>(`/contacts/${id}`);
  const { data: semDono } = await db
    .from("fila_simulacao")
    .select("ticket_id")
    .eq("contact_id", id)
    .is("dono_cm_user_id", null);
  for (const s of (semDono ?? []) as { ticket_id: number }[]) {
    const t = await cmGet<Ticket>(`/tickets/${s.ticket_id}`);
    if (!t.userId) continue;
    const entrega = c.wallets?.find((w) => w.id === Number(t.userId))?.ContactWallet?.createdAt;
    await completarDono(s.ticket_id, Number(t.userId), entrega);
  }
  const corte = Date.now() - JANELA_CARTEIRA_MS;
  if (!(c.wallets ?? []).some((w) => Date.parse(w.ContactWallet?.createdAt ?? "") >= corte)) return;
  const { data: vends } = await db.from("vendedores").select("nome, cm_user_id");
  const nomePorUser = new Map<number, string>(
    ((vends ?? []) as { nome: string; cm_user_id: number }[]).map((v) => [v.cm_user_id, v.nome]),
  );
  const out: ResultadoAutodist = { verificados: 1, registrados: [], jaExistiam: 0, erros: [] };
  await registrarCarteirasRecentes(c, corte, nomePorUser, out);
}

async function eventoNovoAtendimento(t: Ticket): Promise<void> {
  if (t.status !== "pending" || t.userId || t.origem !== "C" || !ehLead(t.contact?.name, t.queueId))
    return;
  const { data: ja } = await db
    .from("fila_simulacao")
    .select("ticket_id")
    .eq("ticket_id", t.id)
    .maybeSingle();
  if (ja) return;
  const c = await cmGet<{
    id: number;
    name?: string;
    number?: string;
    createdAt?: string;
    wallets?: unknown[];
  }>(`/contacts/${t.contactId}`);
  // Contato com carteira fica com o dono da carteira, mesmo se acabou de ser criado e posto à mão
  // (indicação, "segue com o Matheus"): a fila não mexe (decisão do usuário em 04/12).
  if ((c.wallets ?? []).length) return;
  // Cliente com card aberto no funil Sucesso do Cliente já foi lead tratado: não volta ao rodízio
  // (pedido da gestora comercial, 21/12). crm_opportunities chega pelo webhook "Opportunity".
  const { data: cs, error: eCs } = await db
    .from("crm_opportunities")
    .select("opportunity_id")
    .eq("lead_id", `cm-${t.contactId}`)
    .eq("pipeline_name", "Sucesso do Cliente")
    .eq("status", "open")
    .limit(1);
  if (eCs) throw new Error(`funil Sucesso do Cliente: ${eCs.message}`);
  if (cs?.length) return;
  const out: ResultadoSimulacao = {
    janelaHoras: 0,
    pendentesSemDono: 1,
    elegiveis: 1,
    novos: [],
    comDonoAgora: 0,
    erros: [],
  };
  await sugerir([{ t, c }], await lerVendedores(), out);
  if (out.erros.length) throw new Error(out.erros.join("; "));
}

/** Chamado pelo webhook para cada evento autorizado. Erros sobem para a auditoria (webhook_logs). */
export async function filaEventoClickMassa(payload: Record<string, unknown>): Promise<void> {
  try {
    await tratarEvento(payload);
  } finally {
    const r = await filaVarrer();
    if (r.erros.length) console.error("[fila-atribuicao]", r.erros.join("; "));
    const e = await notaDatasPendentes();
    if (e.length) console.error("[fila-nota-datas]", e.join("; "));
  }
}

async function tratarEvento(payload: Record<string, unknown>): Promise<void> {
  const evento = String(payload["event"] ?? "");
  if (/^(NewContact|UpdateContact)$/i.test(evento) && ehObj(payload["contact"])) {
    await eventoContato(payload["contact"]);
    return;
  }
  const t = payload["ticket"];
  if (!ehObj(t) || !Number.isFinite(Number(t["id"]))) return;
  const ticket = t as unknown as Ticket;
  if (ticket.userId) await completarDono(Number(ticket.id), Number(ticket.userId));
  if (/^NewTicket$/i.test(evento)) await eventoNovoAtendimento(ticket);
}

// ---------------------------------------------------------------------------------------------
// Atribuição AUTOMÁTICA (substitui a autodistribuição do chatbot do ClickMassa).
// Chave geral em fila_atribuicao_config.ativo; desligada, nada é transferido.
// O "relógio" são os próprios avisos do webhook (vários por minuto no expediente): a cada aviso,
// tenta uma varredura; a trava no banco garante uma por vez.
// ---------------------------------------------------------------------------------------------

/** ÚNICA escrita no ClickMassa: a mesma chamada do botão "Transferir" do painel deles. */
export async function cmTransferir(ticketId: number, userId: number): Promise<void> {
  const r = await fetch(`${clickMassaBase()}/tickets/${ticketId}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${await token()}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ userId, status: "open", isTransference: true, queueId: 7 }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`transferência HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

type LinhaSim = {
  ticket_id: number;
  contact_id: number;
  nome: string | null;
  telefone: string | null;
  criado_em: string;
  sinais: { queueId?: number | null } | null;
};

export async function filaVarrer(): Promise<{ transferidos: string[]; erros: string[] }> {
  const out = { transferidos: [] as string[], erros: [] as string[] };
  const { data: pegou } = await db.rpc("fila_varredura_iniciar");
  if (pegou !== true) return out; // desligada ou outra varredura em andamento
  try {
    const { data: cfg } = await db
      .from("fila_atribuicao_config")
      .select("silencio_min, ultimo_ticket_id")
      .eq("id", 1)
      .single();
    const silencioMs = (cfg?.silencio_min ?? 5) * 60_000;

    // O webhook só cobre o canal onde foi configurado (Campanha Meta). Os outros canais (ex.: 94, 95,
    // IA Oficial AFS) chegam por duas leituras:
    // 1) A lista de pendentes do ClickMassa (todos os canais, menos os atendimentos já em departamento).
    const corteLista = Date.now() - 6 * 3_600_000;
    const listados: Ticket[] = [];
    for (let page = 1; page <= 8; page++) {
      try {
        const r = await cmGet<{ tickets?: Ticket[]; hasMore?: boolean }>(
          `/tickets/?pageNumber=${page}&showAll=true&status=pending`,
        );
        const lista = r.tickets ?? [];
        listados.push(...lista.filter((t) => Date.parse(t.createdAt) >= corteLista));
        if (!r.hasMore || !lista.length) break;
        if (Math.min(...lista.map((t) => Date.parse(t.createdAt))) < corteLista) break;
      } catch (e) {
        out.erros.push(`lista de pendentes: ${e instanceof Error ? e.message : String(e)}`);
        break;
      }
    }
    for (const t of listados) {
      try {
        await eventoNovoAtendimento(t);
      } catch (e) {
        out.erros.push(`pendente ${t.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // 2) Leitura um a um dos IDs novos (pega os que já estão no departamento Comercial, fora da lista).
    // Os IDs são sequenciais, mas com buracos (IDs de outras contas do ClickMassa). Um buraco abaixo do
    // maior ID que a lista provou existir é pulado; acima dele, pode ser atendimento que ainda não
    // nasceu, então para e tenta de novo depois. (Antes parava em 30 faltas sem avançar e travou em
    // 03/12 diante de um buraco maior: os canais sem webhook ficaram de fora.)
    const ids = listados.map((t) => t.id);
    const maxListado = ids.length ? Math.max(...ids) : 0;
    const vistos = new Set(ids);
    let ultimo = Number(cfg?.ultimo_ticket_id ?? 0);
    // Muito atrás: reancora no pendente mais antigo da janela (nunca volta para trás).
    if (ids.length && maxListado - ultimo > 300) ultimo = Math.max(ultimo, Math.min(...ids) - 1);
    if (ultimo > 0) {
      let faltas = 0;
      for (let id = ultimo + 1, n = 0; n < 80 && faltas < 30; id++, n++) {
        if (vistos.has(id)) {
          ultimo = id;
          continue;
        }
        let t: Ticket | null = null;
        try {
          t = await cmGet<Ticket>(`/tickets/${id}`);
        } catch {
          if (id <= maxListado) ultimo = id;
          else faltas++;
          continue;
        }
        faltas = 0;
        ultimo = id;
        try {
          await eventoNovoAtendimento(t);
        } catch (e) {
          out.erros.push(`leitura ${id}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      await db.from("fila_atribuicao_config").update({ ultimo_ticket_id: ultimo }).eq("id", 1);
    }
    const { data: linhas } = await db
      .from("fila_simulacao")
      .select("ticket_id, contact_id, nome, telefone, criado_em, sinais")
      .is("dono_cm_user_id", null)
      .is("atribuicao_status", null)
      // 24 h (janela do WhatsApp): com 6 h, quem chegava à noite sem vendedor na fila ficava
      // para trás quando o turno abria (28/12: 16 leads das 22:15 à 01:35).
      .gte("criado_em", new Date(Date.now() - 24 * 3_600_000).toISOString())
      .order("criado_em");
    for (const l of (linhas ?? []) as LinhaSim[]) {
      if (!ehLead(l.nome, l.sinais?.queueId)) continue;
      try {
        const t = await cmGet<
          Ticket & { lastMessageCustomerAt?: string | null; updatedAt?: string }
        >(`/tickets/${l.ticket_id}`);
        if (t.userId) {
          await completarDono(l.ticket_id, Number(t.userId));
          continue;
        }
        if (t.status === "closed" || !ehLead(t.contact?.name ?? l.nome, t.queueId)) {
          await db
            .from("fila_simulacao")
            .update({ atribuicao_status: "ignorado", atribuicao_em: new Date().toISOString() })
            .eq("ticket_id", l.ticket_id);
          continue;
        }
        // Mesma regra da autodistribuição: o robô já mandou para o Comercial (fila 7) por
        // inatividade, ou o cliente está 5 min sem responder.
        const ultimaCliente = Number(t.lastMessageCustomerAt) || Date.parse(t.createdAt);
        if (t.queueId !== 7 && Date.now() - ultimaCliente < silencioMs) continue;

        // Lead do Instagram anda o rodízio do Instagram; os demais, o normal.
        const canal = canalDoTicket(t);
        // Quem volta no Instagram, ou já falou lá e agora chama no WhatsApp, vai para o primeiro
        // vendedor, sem gastar a vez de ninguém.
        const anterior =
          canal === "instagram"
            ? await primeiroVendedorInstagram(l.telefone)
            : await vendedorPeloNumeroDigitado(l.telefone);
        let v: { cm_user_id: number; nome: string; motivo?: string } | undefined =
          anterior ?? undefined;
        if (!v) {
          const { data: esc, error: e1 } = await db.rpc("fila_escolher", { p_canal: canal });
          if (e1) throw new Error(e1.message);
          v = (esc ?? [])[0];
        }
        if (!v) continue; // ninguém recebendo nem cobrindo: tenta no próximo aviso

        const { data: marcou } = await db
          .from("fila_simulacao")
          .update({ atribuicao_status: "atribuindo", atribuicao_em: new Date().toISOString() })
          .eq("ticket_id", l.ticket_id)
          .is("atribuicao_status", null)
          .select("ticket_id");
        if (!marcou?.length) continue;
        try {
          await cmTransferir(l.ticket_id, v.cm_user_id);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          await db
            .from("fila_simulacao")
            .update({ atribuicao_status: "erro", atribuicao_erro: msg })
            .eq("ticket_id", l.ticket_id);
          out.erros.push(`ticket ${l.ticket_id}: ${msg}`);
          continue;
        }
        // Dica da objeção do canal como nota interna (só com a chave nota_dica ligada).
        const erroNota = await notaDicaAposTransferir(
          l.ticket_id,
          (t as { whatsapp?: { name?: string | null } | null }).whatsapp?.name ?? null,
          l.contact_id,
        );
        if (erroNota) out.erros.push(`nota ${l.ticket_id}: ${erroNota}`);
        // Cliente que voltou não é lead novo: não entra no histórico nem mexe no rodízio.
        const { error: e2 } = anterior
          ? { error: null }
          : await db.rpc("fila_atribuido", {
              p_cm_user_id: v.cm_user_id,
              p_cm_contact_id: l.contact_id,
              p_nome: l.nome,
              p_telefone: l.telefone,
              p_motivo: v.motivo,
              p_canal: canal,
            });
        const agora = new Date();
        await db
          .from("fila_simulacao")
          .update({
            atribuicao_status: "transferido",
            atribuido_cm_user_id: v.cm_user_id,
            atribuicao_erro: e2?.message ?? null,
            dono_cm_user_id: v.cm_user_id,
            dono_nome: v.nome,
            dono_em: agora.toISOString(),
            espera_min: Math.max(
              0,
              Math.round((agora.getTime() - Date.parse(l.criado_em)) / 60_000),
            ),
          })
          .eq("ticket_id", l.ticket_id);
        out.transferidos.push(`${l.nome ?? l.ticket_id} → ${v.nome}${canal ? ` (${canal})` : ""}`);
      } catch (e) {
        out.erros.push(`ticket ${l.ticket_id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    try {
      await avisarFilaVazia();
    } catch (e) {
      out.erros.push(`aviso de fila vazia: ${e instanceof Error ? e.message : String(e)}`);
    }
    await orcClube(out);
  } finally {
    await db.rpc("fila_varredura_fim");
  }
  return out;
}

// ORC Clube: o Make cria a oportunidade na etapa ORC CLUB com o Matheus de responsável (usuário
// da API), sem atendimento. A fila passa o responsável para o vendedor da vez (pedido de 21/12).
const ORC_CLUBE_ETAPA = 234;
const ORC_CLUBE_RESPONSAVEL_MAKE = 207;
// Antes disso, só testes na etapa: não distribuir.
const ORC_CLUBE_DESDE = "2026-12-21T22:00:00Z";

/** PUT no ClickMassa com os campos simples do próprio registro (o PUT parcial é recusado). */
async function cmPutCompleto(
  path: string,
  atual: Record<string, unknown>,
  mudar: Record<string, unknown>,
) {
  const body: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(atual))
    if (val === null || typeof val !== "object") body[k] = val;
  Object.assign(body, mudar);
  const r = await fetch(`${clickMassaBase()}${path}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${await token()}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`${path} HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

/** Oportunidades novas, lidas direto do ClickMassa (a API não lista): IDs acima do maior conhecido,
 * em lotes de 8 em paralelo enquanto achar alguma (os IDs têm buracos de até ~6). Grava em
 * crm_opportunities, o que já avança o ponto de partida da próxima rodada. */
async function oportunidadesNovas(): Promise<Record<string, unknown>[]> {
  const { data } = await db
    .from("crm_opportunities")
    .select("opportunity_id")
    .order("created_at", { ascending: false })
    .limit(50);
  let max = Math.max(
    0,
    ...((data ?? []) as { opportunity_id: string }[]).map((r) => Number(r.opportunity_id) || 0),
  );
  if (!max) return [];
  const achadas: Record<string, unknown>[] = [];
  for (let lote = 0; lote < 3; lote++) {
    const ids = Array.from({ length: 8 }, (_, i) => max + 1 + i);
    const res = await Promise.all(
      ids.map((id) => cmGet<Record<string, unknown>>(`/opportunity/${id}`).catch(() => null)),
    );
    const novas = res.filter((o): o is Record<string, unknown> => !!o && Number(o["id"]) > 0);
    if (!novas.length) break;
    achadas.push(...novas);
    max = Math.max(...novas.map((o) => Number(o["id"])));
  }
  if (achadas.length)
    await db.from("crm_opportunities").upsert(achadas.map(toRow), { onConflict: "opportunity_id" });
  return achadas;
}

async function orcClube(out: { transferidos: string[]; erros: string[] }): Promise<void> {
  let novas: Record<string, unknown>[] = [];
  try {
    novas = await oportunidadesNovas();
  } catch (e) {
    out.erros.push(`ORC Clube leitura: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Reserva: as que a sincronização de hora em hora trouxe e ainda estão com o Make.
  const { data } = await db
    .from("crm_opportunities")
    .select("opportunity_id")
    .eq("pipeline_step_id", ORC_CLUBE_ETAPA)
    .eq("status", "open")
    .eq("seller_name", "Matheus Henrique")
    .gte("created_at", ORC_CLUBE_DESDE);
  const ids = new Set<string>([
    ...novas
      .filter((o) => Number(o["pipelineStepId"]) === ORC_CLUBE_ETAPA)
      .map((o) => String(o["id"])),
    ...((data ?? []) as { opportunity_id: string }[]).map((r) => r.opportunity_id),
  ]);
  for (const id of ids) {
    try {
      const o = await cmGet<Record<string, unknown>>(`/opportunity/${id}`);
      if (
        Number(o["responsibleId"]) !== ORC_CLUBE_RESPONSAVEL_MAKE ||
        Number(o["pipelineStepId"]) !== ORC_CLUBE_ETAPA ||
        o["status"] !== "open" ||
        Date.parse(String(o["createdAt"])) < Date.parse(ORC_CLUBE_DESDE)
      )
        continue;
      const contactId = Number(o["contactId"]);
      const c = await cmGet<Record<string, unknown> & { wallets?: { id: number }[] }>(
        `/contacts/${contactId}`,
      );
      // Contato já na carteira de um vendedor da fila: fica com ele, sem gastar a vez de ninguém.
      const { data: vends } = await db.from("vendedores").select("cm_user_id, nome");
      const lista = (vends ?? []) as { cm_user_id: number; nome: string }[];
      const dono = lista.find((x) => (c.wallets ?? []).some((w) => w.id === x.cm_user_id));
      let v: { cm_user_id: number; nome: string; motivo?: string } | undefined = dono;
      // Indicado vai para o vendedor de quem indicou, fora do rodízio (pedido de 23/12).
      const doIndicador = dono
        ? undefined
        : await vendedorDoIndicador(String(c["number"] ?? ""), lista);
      v ??= doIndicador;
      if (!v) {
        const { data: esc, error: e1 } = await db.rpc("fila_escolher", { p_canal: null });
        if (e1) throw new Error(e1.message);
        v = (esc ?? [])[0];
      }
      if (!v) return; // ninguém recebendo nem cobrindo: tenta no próximo aviso
      await cmPutCompleto(`/opportunity/${id}`, o, { responsibleId: v.cm_user_id });
      if (!dono) {
        // Mantém outras carteiras que o contato já tenha (de quem não é vendedor da fila).
        const wallets = [...(c.wallets ?? []).map((w) => ({ id: w.id })), { id: v.cm_user_id }];
        try {
          await cmPutCompleto(`/contacts/${contactId}`, c, { wallets });
        } catch (e) {
          out.erros.push(`ORC Clube ${id} carteira: ${e instanceof Error ? e.message : String(e)}`);
        }
        if (!doIndicador) {
          const { error: e2 } = await db.rpc("fila_atribuido", {
            p_cm_user_id: v.cm_user_id,
            p_cm_contact_id: contactId || null,
            p_nome: String(c["name"] ?? o["name"] ?? ""),
            p_telefone: (c["number"] as string | undefined) ?? null,
            p_motivo: v.motivo,
            p_canal: null,
          });
          if (e2) out.erros.push(`ORC Clube ${id} histórico: ${e2.message}`);
        }
      }
      await db.from("crm_opportunities").update({ seller_name: v.nome }).eq("opportunity_id", id);
      out.transferidos.push(
        `${String(c["name"] ?? id)} (ORC Clube${doIndicador ? ", vendedor de quem indicou" : ""}) → ${v.nome}`,
      );
    } catch (e) {
      out.erros.push(`ORC Clube ${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

/** Vendedor da fila de quem indicou: pela carteira do contato dele no ClickMassa, senão pelo
 * dono do último atendimento. Sem achar, devolve undefined e o indicado vai para o rodízio. */
async function vendedorDoIndicador(
  numeroIndicado: string,
  lista: { cm_user_id: number; nome: string }[],
): Promise<{ cm_user_id: number; nome: string } | undefined> {
  const formas = formasDoNumero(numeroIndicado);
  if (!formas.length) return;
  const { data } = await db
    .from("clube_referrals")
    .select("clube_participants(whatsapp)")
    .in("telefone", formas)
    .order("created_at", { ascending: false })
    .limit(1);
  const p = (data?.[0] as { clube_participants?: { whatsapp?: string } } | undefined)
    ?.clube_participants;
  const zap = formasDoNumero(p?.whatsapp);
  if (!zap.length) return;
  const r = await cmGet<{
    contacts?: { id: number; number?: string; wallets?: { id: number }[] }[];
  }>(`/contacts/?searchParam=${(zap[0] ?? "").slice(-8)}&pageNumber=1`);
  const ind = (r.contacts ?? []).find((x) => zap.some((f) => formasDoNumero(x.number).includes(f)));
  if (!ind) return;
  const porCarteira = lista.find((x) => (ind.wallets ?? []).some((w) => w.id === x.cm_user_id));
  if (porCarteira) return porCarteira;
  const t = await cmGet<{ userId?: number }>(`/tickets/${ind.id}/lastTicket`).catch(() => null);
  return lista.find((x) => x.cm_user_id === Number(t?.userId));
}
