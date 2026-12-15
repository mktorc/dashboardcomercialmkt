// Tempo de primeira resposta por atendimento (ticket) do ClickMassa.
// A API não entrega esse tempo pronto: lemos as mensagens do ticket (da mais nova para a mais
// antiga, 30 por página) e medimos da 1ª mensagem do cliente até a 1ª do vendedor depois dela.
// O template automático de abertura sai com o usuário do vendedor, por isso a conta começa no
// cliente, e não na 1ª mensagem do ticket.
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";

type Obj = Record<string, unknown>;
type Msg = { msgCreatedAt: string; fromMe: boolean; userId: number | null };

const HORA = 3_600_000;

/** Da 1ª mensagem do cliente à 1ª resposta de um vendedor depois dela. */
export function medirResposta(msgs: Msg[]) {
  const ordem = [...msgs].sort((a, b) => a.msgCreatedAt.localeCompare(b.msgCreatedAt));
  const cliente = ordem.find((m) => !m.fromMe);
  if (!cliente) return null;
  const resposta = ordem.find(
    (m) => m.fromMe && m.userId != null && m.msgCreatedAt > cliente.msgCreatedAt,
  );
  return {
    cliente_at: cliente.msgCreatedAt,
    resposta_at: resposta?.msgCreatedAt ?? null,
    user_id: resposta?.userId ?? null,
    segundos: resposta
      ? Math.round((Date.parse(resposta.msgCreatedAt) - Date.parse(cliente.msgCreatedAt)) / 1000)
      : null,
  };
}

export async function syncPrimeiraResposta({ horas = 48, gravar = true } = {}) {
  const base = clickMassaBase();
  const token = await getClickMassaToken();
  const get = async (path: string) => {
    const r = await fetch(`${base}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) throw new Error(`GET ${path}: HTTP ${r.status}`);
    return (await r.json()) as Obj;
  };

  const nomes = new Map<number, string>();
  for (const u of ((await get("/users"))["users"] as Obj[]) ?? [])
    nomes.set(Number(u["id"]), String(u["name"] ?? ""));

  // Tickets mexidos nas últimas `horas` (fechados vêm do mais recente para o mais antigo).
  const corte = new Date(Date.now() - horas * HORA).toISOString();
  const tickets: Obj[] = [];
  for (const status of ["open", "pending", "closed"]) {
    for (let pg = 1; pg <= 200; pg++) {
      const d = await get(`/tickets/?showAll=true&status=${status}&pageNumber=${pg}`);
      const lista = (d["tickets"] as Obj[]) ?? [];
      tickets.push(...lista.filter((t) => String(t["updatedAt"]) >= corte));
      const ultimo = lista[lista.length - 1];
      if (!d["hasMore"] || !ultimo || String(ultimo["updatedAt"]) < corte) break;
    }
  }
  const alvo = tickets.filter((t) => !t["isGroup"] && String(t["createdAt"]) >= corte);

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Já respondidos não mudam: não relê.
  const { data: prontos } = await supabaseAdmin
    .from("crm_primeira_resposta")
    .select("ticket_id")
    .in(
      "ticket_id",
      alvo.map((t) => Number(t["id"])),
    )
    .not("resposta_at", "is", null);
  const pular = new Set((prontos ?? []).map((p) => p.ticket_id));

  const linhas = [];
  for (const t of alvo) {
    const id = Number(t["id"]);
    if (pular.has(id)) continue;
    const msgs: Msg[] = [];
    let cursor = "";
    for (let pg = 0; pg < 30; pg++) {
      const d = await get(
        `/messages/${id}?contactId=${t["contactId"]}&pageNumber=1${cursor ? `&beforeCreatedAt=${encodeURIComponent(cursor)}&historyTicketId=${id}` : ""}`,
      );
      // Só as mensagens deste ticket (a rota também traz o histórico de tickets antigos do contato).
      for (const m of (d["messages"] as Obj[]) ?? [])
        if (Number(m["ticketId"]) === id)
          msgs.push({
            msgCreatedAt: String(m["msgCreatedAt"]),
            fromMe: m["fromMe"] === true,
            userId: m["userId"] == null ? null : Number(m["userId"]),
          });
      cursor = String((d["nextCursor"] as Obj | undefined)?.["beforeCreatedAt"] ?? "");
      if (!d["hasMore"] || !cursor || cursor < String(t["createdAt"])) break;
    }
    const r = medirResposta(msgs);
    if (!r) continue;
    linhas.push({
      ticket_id: id,
      contact_id: Number(t["contactId"]),
      ...r,
      // Quem respondeu; sem resposta ainda, o dono do atendimento (para cobrar de alguém).
      seller_name: nomes.get(r.user_id ?? Number(t["userId"])) ?? null,
      ticket_created_at: String(t["createdAt"]),
      updated_at: new Date().toISOString(),
    });
  }

  if (gravar && linhas.length) {
    const { error } = await supabaseAdmin
      .from("crm_primeira_resposta")
      .upsert(linhas, { onConflict: "ticket_id" });
    if (error) throw error;
  }
  return { tickets: alvo.length, pulados: pular.size, medidos: linhas.length, linhas };
}
