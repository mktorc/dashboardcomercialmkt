// Cliente nos dois canais: lê o número que ele digita no Instagram e procura o mesmo número no WhatsApp.
// Lê o ClickMassa e só escreve nele para transferir (cmTransferir). Grava em fila_simulacao.sinais, na linha do atendimento do Instagram:
// - telefones: números digitados. Quando um deles chamar no WhatsApp, a fila entrega ao vendedor do Instagram.
// - doisCanais: quando os dois atendimentos estão com vendedores diferentes, transfere o do canal mais
//   novo para o vendedor do primeiro contato (autorizado pela referência do Comercial em 15/12) e
//   deixa o aviso na tela até a volta seguinte.
// Roda no GitHub Actions (scripts/sync/fila-dois-canais.ts), não na Vercel.
// Os logs do Actions são públicos: nenhum erro daqui pode levar nome ou telefone.
import {
  clickMassaBase,
  clickMassaTokenInvalido,
  getClickMassaToken,
} from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { primeiroVendedorInstagram } from "@/lib/fila-canal.server";
import { cmTransferir } from "@/lib/sync/fila-tempo-real.server";
import { formasDoNumero, numerosNoTexto, type AvisoDoisCanais } from "@/lib/fila-dois-canais";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

// Conversa do Instagram aberta há mais que isso deixa de ser relida.
const JANELA_MS = 3 * 86_400_000;

type Sinais = { telefones?: string[]; doisCanais?: AvisoDoisCanais | null } & Record<
  string,
  unknown
>;
type Linha = {
  ticket_id: number;
  contact_id: number;
  telefone: string | null;
  criado_em: string;
  sinais: Sinais | null;
};
type Contato = { id: number; name?: string; number?: string; channel?: string; createdAt: string };
type Atendimento = { id?: number; userId?: number | null; lastMessageCustomerAt?: string | null };

let sessao: { token: string; ate: number } | null = null;
async function cm<T>(path: string): Promise<T> {
  if (!sessao || sessao.ate < Date.now())
    sessao = { token: await getClickMassaToken(), ate: Date.now() + 4 * 3_600_000 };
  const r = await fetch(`${clickMassaBase()}${path}`, {
    headers: { Authorization: `Bearer ${sessao.token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (r.status === 401) {
    sessao = null;
    clickMassaTokenInvalido();
  }
  if (!r.ok) throw new Error(`ClickMassa ${path.split("/")[1]}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

/** `lidas`: última mensagem do cliente já lida por contato; evita reler conversa parada. */
export async function varrerDoisCanais(lidas: Map<number, string>) {
  const out = {
    conversas: 0,
    lidas: 0,
    comNumero: 0,
    avisos: 0,
    transferidos: 0,
    erros: [] as string[],
  };
  const { data, error } = await db
    .from("fila_simulacao")
    .select("ticket_id, contact_id, telefone, criado_em, sinais")
    .gte("criado_em", new Date(Date.now() - JANELA_MS).toISOString())
    .order("criado_em", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`fila_simulacao: ${error.message}`);
  const { data: vends, error: e2 } = await db.from("vendedores").select("cm_user_id, nome");
  if (e2) throw new Error(`vendedores: ${e2.message}`);
  const nomePorUser = new Map<number, string>(
    (vends as { cm_user_id: number; nome: string }[]).map((v) => [v.cm_user_id, v.nome]),
  );

  // Atendimento mais recente de cada contato do Instagram (id de 16 dígitos ou mais, não é telefone).
  const conversas = new Map<number, Linha>();
  for (const l of data as Linha[])
    if ((l.telefone ?? "").replace(/\D/g, "").length >= 16 && !conversas.has(l.contact_id))
      conversas.set(l.contact_id, l);

  for (const l of conversas.values()) {
    out.conversas++;
    try {
      const t = await cm<Atendimento>(`/tickets/${l.ticket_id}`);
      const marca = String(t.lastMessageCustomerAt ?? "");
      const antes = l.sinais ?? {};
      let telefones = antes.telefones ?? [];
      if (lidas.get(l.contact_id) !== marca) {
        const m = await cm<{ messages?: { fromMe?: boolean; body?: string | null }[] }>(
          `/messages/${l.ticket_id}?pageNumber=1&contactId=${l.contact_id}`,
        );
        const novos = (m.messages ?? [])
          .filter((x) => !x.fromMe)
          .flatMap((x) => numerosNoTexto(x.body));
        telefones = [...new Set([...telefones, ...novos])];
        out.lidas++;
      }
      let doisCanais: Awaited<ReturnType<typeof compararCanais>> = null;
      if (telefones.length) {
        out.comNumero++;
        doisCanais = await compararCanais(l, t, telefones, nomePorUser);
        if (doisCanais) {
          out.avisos++;
          const { ticketId, userId } = doisCanais.alvo;
          await cmTransferir(ticketId, userId);
          out.transferidos++;
        }
      }
      const depois = {
        ...antes,
        ...(telefones.length && {
          telefones,
          doisCanais: doisCanais && { ...doisCanais, alvo: undefined },
        }),
      };
      if (JSON.stringify(depois) !== JSON.stringify(antes)) {
        const { error: e } = await db
          .from("fila_simulacao")
          .update({ sinais: depois })
          .eq("ticket_id", l.ticket_id);
        if (e) throw new Error(`fila_simulacao: ${e.message}`);
      }
      // Só depois de gravar: se algo falhou, a próxima volta lê de novo.
      lidas.set(l.contact_id, marca);
    } catch (e) {
      out.erros.push(e instanceof Error ? e.message : String(e));
    }
  }
  return out;
}

/**
 * Aviso se o mesmo cliente está com vendedores diferentes: fica com quem ele falou primeiro (decisão
 * do usuário em 14/12). Refeito a cada volta, então some sozinho depois da transferência.
 */
async function compararCanais(
  l: Linha,
  instagram: Atendimento,
  telefones: string[],
  nomePorUser: Map<number, string>,
): Promise<(AvisoDoisCanais & { alvo: { ticketId: number; userId: number } }) | null> {
  const primeiro = await primeiroVendedorInstagram(l.telefone);
  if (!primeiro) return null;
  for (const n of telefones) {
    // Busca pelos 8 últimos dígitos, porque o ClickMassa pode guardar o número sem o 9.
    const r = await cm<{ contacts?: Contato[] }>(
      `/contacts/?searchParam=${n.slice(-8)}&pageNumber=1`,
    );
    const c = (r.contacts ?? []).find(
      (x) => x.id !== l.contact_id && formasDoNumero(x.number).includes(n),
    );
    if (!c) continue;
    const whats = await cm<Atendimento>(`/tickets/${c.id}/lastTicket`);
    const comWhats = nomePorUser.get(Number(whats.userId));
    if (!comWhats) continue; // ainda sem dono, ou com alguém de fora da fila
    const ig = await cm<Contato>(`/contacts/${l.contact_id}`);
    const whatsPrimeiro = Date.parse(c.createdAt) < Date.parse(ig.createdAt);
    const comInstagram = nomePorUser.get(Number(instagram.userId)) ?? primeiro.nome;
    const aviso: AvisoDoisCanais = whatsPrimeiro
      ? { dono: comWhats, com: comInstagram, canal: "Instagram", nome: ig.name ?? null }
      : { dono: primeiro.nome, com: comWhats, canal: "WhatsApp", nome: c.name ?? null };
    if (aviso.dono === aviso.com) return null;
    // Atendimento do canal mais novo vai para o vendedor do primeiro contato.
    const alvo = whatsPrimeiro
      ? { ticketId: l.ticket_id, userId: Number(whats.userId) }
      : { ticketId: Number(whats.id), userId: primeiro.cm_user_id };
    if (!alvo.ticketId) return null;
    return { ...aviso, alvo };
  }
  return null;
}
