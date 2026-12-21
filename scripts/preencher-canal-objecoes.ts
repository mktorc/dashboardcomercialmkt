/**
 * Preenche o canal das objeções que vieram sem ele (conversas do backup do ClickMassa).
 * Só lê o ClickMassa (GET /tickets/{id}); grava só crm_objecoes.canal.
 * Uso: npx tsx scripts/preencher-canal-objecoes.ts [--dry-run]
 */
import { createClient } from "@supabase/supabase-js";
import { canalDoTicket } from "@/lib/objecoes-canal.server";

const seco = process.argv.includes("--dry-run");
const db = createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, {
  auth: { persistSession: false },
});
const { data, error } = await db
  .from("crm_objecoes")
  .select("ticket_id")
  .is("canal", null)
  .limit(10_000);
if (error) throw error;
const tickets = [...new Set(data.map((r) => r.ticket_id as string))];
console.log(`${tickets.length} tickets sem canal`);
let ok = 0;
for (const id of tickets) {
  const canal = await canalDoTicket(id);
  if (!canal) continue;
  if (!seco) {
    const { error: e } = await db
      .from("crm_objecoes")
      .update({ canal })
      .eq("ticket_id", id)
      .is("canal", null);
    if (e) throw e;
  }
  ok++;
}
console.log(`${ok} de ${tickets.length} preenchidos${seco ? " (dry-run)" : ""}`);
