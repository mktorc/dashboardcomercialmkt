// Fila de Leads: registra os leads que o ClickMassa entrega pela autodistribuição do chatbot
// (cliente fica 5 min sem responder ao bot → vai direto ao comercial, sem chamar /api/fila/proximo).
// Roda no GitHub Actions (scripts/sync/fila-autodistribuicao.ts), não na Vercel.
//
// Lead novo = atendimento iniciado pelo cliente (origem "C") cujo contato entrou na carteira do
// vendedor dentro da janela. Retorno de cliente que já era da carteira não conta (a carteira é antiga).
// Duplicidade (lead que a IA já distribuiu, ou já registrado antes) é barrada na função SQL.
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ehLead } from "@/lib/sync/fila-atribuicao.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

type Ticket = { id: number; contactId: number; createdAt: string; origem?: string };
type Carteira = { id: number; ContactWallet?: { createdAt: string } };
export type Contato = { id: number; name?: string; number?: string; wallets?: Carteira[] };

export type ResultadoAutodist = {
  verificados: number;
  registrados: {
    nome: string | null;
    vendedor: string;
    quando: string;
    telefone?: string | null;
  }[];
  jaExistiam: number;
  erros: string[];
};

async function cm<T>(token: string, path: string): Promise<T> {
  const r = await fetch(`${clickMassaBase()}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`ClickMassa ${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

export async function registrarAutodistribuidos(opts: {
  janelaHoras: number;
  simular?: boolean;
}): Promise<ResultadoAutodist> {
  const corte = Date.now() - opts.janelaHoras * 3_600_000;
  const out: ResultadoAutodist = { verificados: 0, registrados: [], jaExistiam: 0, erros: [] };

  const { data: vends, error } = await db.from("vendedores").select("nome, cm_user_id");
  if (error) throw new Error(`vendedores: ${error.message}`);
  const nomePorUser = new Map<number, string>(
    (vends as { nome: string; cm_user_id: number }[]).map((v) => [v.cm_user_id, v.nome]),
  );

  const token = await getClickMassaToken();

  // Atendimentos recentes (a listagem vem do mais novo para o mais antigo).
  const tickets = new Map<number, Ticket>();
  for (const status of ["open", "pending", "closed"]) {
    for (let page = 1; page <= 10; page++) {
      const r = await cm<{ tickets?: Ticket[]; hasMore?: boolean }>(
        token,
        `/tickets/?pageNumber=${page}&showAll=true&status=${status}`,
      );
      const lista = r.tickets ?? [];
      for (const t of lista) if (Date.parse(t.createdAt) >= corte) tickets.set(t.id, t);
      const maisAntigo = Math.min(...lista.map((t) => Date.parse(t.createdAt)));
      if (!r.hasMore || !lista.length || maisAntigo < corte) break;
    }
  }

  // A listagem esconde os atendimentos de departamento (ex.: "Comercial", para onde a
  // autodistribuição manda) quando o usuário da integração não é membro dele. Os IDs são
  // sequenciais: lê um a um os que faltam na faixa recente, e segue além do último visível
  // até uma sequência de IDs inexistentes.
  const ids = [...tickets.keys()];
  if (ids.length) {
    const ini = Math.min(...ids);
    let falhasSeguidas = 0;
    for (let id = ini; id < ini + 3000; id++) {
      const max = Math.max(...tickets.keys());
      if (id > max && falhasSeguidas >= 10) break;
      if (tickets.has(id)) continue;
      try {
        const t = await cm<Ticket>(token, `/tickets/${id}`);
        falhasSeguidas = 0;
        if (t?.id && Date.parse(t.createdAt) >= corte) tickets.set(t.id, t);
      } catch {
        falhasSeguidas++;
      }
    }
  }

  // Contatos de atendimentos iniciados pelo cliente. O vendedor vem da carteira, não do
  // atendimento: o atendimento pode ainda estar sem vendedor (pendente) com a carteira já definida.
  const contatos = new Set<number>();
  for (const t of tickets.values()) if (t.origem === "C") contatos.add(t.contactId);

  for (const contactId of contatos) {
    out.verificados++;
    try {
      const c = await cm<Contato>(token, `/contacts/${contactId}`);
      await registrarCarteirasRecentes(c, corte, nomePorUser, out, opts.simular);
    } catch (e) {
      out.erros.push(`contato ${contactId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

/**
 * Registra na fila as carteiras do contato criadas depois de `corte` para vendedores da fila.
 * Usado pela rotina (varredura) e pelo webhook do ClickMassa (evento de contato, em tempo real).
 * Duplicidade (já registrado, ou a IA já distribuiu pelo mesmo telefone) é barrada na função SQL.
 */
export async function registrarCarteirasRecentes(
  c: Contato,
  corte: number,
  nomePorUser: Map<number, string>,
  out: ResultadoAutodist,
  simular?: boolean,
): Promise<void> {
  // Cliente de reserva da equipe ("#7354 18/12 | ... Andressa") não é lead.
  if (!ehLead(c.name, null)) return;
  for (const w of c.wallets ?? []) {
    const quando = w.ContactWallet?.createdAt;
    const vendedor = nomePorUser.get(w.id);
    // Carteira antiga = cliente voltando; não é lead novo. Fora da fila (outro usuário): ignora.
    if (!vendedor || !quando || Date.parse(quando) < corte) continue;
    if (simular) {
      out.registrados.push({ nome: c.name ?? null, vendedor, quando, telefone: c.number ?? null });
      continue;
    }
    const { data, error: e } = await db.rpc("fila_autodistribuido", {
      p_cm_user_id: w.id,
      p_cm_contact_id: c.id,
      p_nome: c.name ?? null,
      p_telefone: c.number ?? null,
      p_quando: quando,
    });
    if (e) throw new Error(e.message);
    if (data === "registrado") out.registrados.push({ nome: c.name ?? null, vendedor, quando });
    else if (data === "ja_existe") out.jaExistiam++;
  }
}
