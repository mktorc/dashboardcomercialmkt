/**
 * Base de Conhecimento automática: reescreve o "Roteiro de objeções" a partir das conversas dos últimos 60 dias
 * (crm_objecoes) e atualiza o arquivo que já está na pasta COMERCIAL do Drive. A sincronização da Base
 * transforma o arquivo em artigo.
 *
 * A conta de serviço não cria arquivo no Drive de outra pessoa (sem cota): o arquivo precisa existir na pasta
 * e a pasta precisa estar compartilhada com a conta de serviço como Editor. Ele é achado pelo nome.
 * Uso: npx tsx scripts/roteiro-objecoes.ts [--dry-run]
 * Precisa de SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e GOOGLE_SERVICE_ACCOUNT_JSON (base64).
 */
import { Readable } from "stream";
import { createClient } from "@supabase/supabase-js";
import { JWT } from "google-auth-library";
import { drive as makeDrive } from "@googleapis/drive";
import { DICA_OBJECAO, NOME_CATEGORIA } from "@/lib/objecoes";

const PASTA_COMERCIAL = "1XfSGyp53hxJrMHHTdcL-vtaFiYlN_Q2D";
const NOME_ARQUIVO = "Roteiro de objeções - Comercial";
const seco = process.argv.includes("--dry-run");

type O = {
  ticket_id: string;
  categoria: string;
  fala_cliente: string | null;
  resposta_vendedor: string | null;
  contornou: string | null;
  resultado: string | null;
  sugestao: string | null;
  finalizado_em: string | null;
};

const db = createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, {
  auth: { persistSession: false },
});
const desde = new Date(Date.now() - 60 * 864e5);
const { data, error } = await db
  .from("crm_objecoes")
  .select(
    "ticket_id, categoria, fala_cliente, resposta_vendedor, contornou, resultado, sugestao, finalizado_em",
  )
  .gte("finalizado_em", desde.toISOString())
  .order("finalizado_em", { ascending: false })
  .limit(10_000);
if (error) throw error;
const { data: res } = await db.rpc("objecoes_reservas", {
  de: desde.toISOString(),
  ate: new Date().toISOString(),
});
const reservou = new Set(((res ?? []) as { ticket_id: string }[]).map((r) => r.ticket_id));
const lista = data as O[];

const porCat = new Map<string, O[]>();
for (const o of lista)
  if (o.categoria !== "outro") porCat.set(o.categoria, [...(porCat.get(o.categoria) ?? []), o]);
const perdidas = (os: O[]) =>
  new Set(
    os
      .filter(
        (o) => o.resultado === "perdeu" && o.contornou !== "sim" && !reservou.has(o.ticket_id),
      )
      .map((o) => o.ticket_id),
  ).size;
const cats = [...porCat.entries()].sort(
  (a, b) => perdidas(b[1]) - perdidas(a[1]) || b[1].length - a[1].length,
);

const dia = (d: Date) => d.toLocaleDateString("pt-BR");
const linhas: string[] = [
  "# Roteiro de objeções: como responder ao cliente",
  "",
  `Atualizado automaticamente em ${dia(new Date())}, com ${lista.length} objeções das conversas de cotação de ${dia(desde)} a ${dia(new Date())}. Ordem: as que mais derrubam venda primeiro. "O que funcionou" são respostas reais de colegas; valores e regras citados precisam ser conferidos nas Regras Operacionais.`,
  "",
];
for (const [cat, os] of cats) {
  const sim = os.filter((o) => o.contornou === "sim");
  const boas = sim
    .filter((o) => o.fala_cliente && o.resposta_vendedor)
    .sort(
      (a, b) =>
        Number(reservou.has(b.ticket_id)) - Number(reservou.has(a.ticket_id)) ||
        Number(b.resultado === "fechou") - Number(a.resultado === "fechou"),
    )
    .slice(0, 3);
  const sugestoes = [
    ...new Set(os.filter((o) => o.contornou !== "sim" && o.sugestao).map((o) => o.sugestao!)),
  ].slice(0, 3);
  linhas.push(
    `## ${NOME_CATEGORIA[cat] ?? cat}`,
    "",
    `${os.length} vezes; ${Math.round((sim.length / os.length) * 100)}% contornadas; ${perdidas(os)} cotações perdidas com a objeção de pé.`,
    "",
  );
  if (DICA_OBJECAO[cat]) linhas.push(`**Regra:** ${DICA_OBJECAO[cat]}`, "");
  if (os[0]?.fala_cliente)
    linhas.push(
      `**O cliente diz:** ${os
        .slice(0, 3)
        .map((o) => `"${o.fala_cliente}"`)
        .join(", ")}.`,
      "",
    );
  if (boas.length) {
    linhas.push("**O que funcionou:**", "");
    for (const o of boas)
      linhas.push(
        `- Cliente: "${o.fala_cliente}" → ${o.resposta_vendedor}${reservou.has(o.ticket_id) ? " (virou reserva)" : o.resultado === "fechou" ? " (fechou)" : ""}`,
      );
    linhas.push("");
  }
  if (sugestoes.length) {
    linhas.push("**O que fazer quando não deu certo:**", "");
    for (const s of sugestoes) linhas.push(`- ${s}`);
    linhas.push("");
  }
}
const texto = linhas.join("\n");
if (seco) {
  console.log(texto);
  process.exit(0);
}

const c = JSON.parse(
  Buffer.from(process.env["GOOGLE_SERVICE_ACCOUNT_JSON"]!, "base64").toString("utf8"),
);
const drive = makeDrive({
  version: "v3",
  auth: new JWT({
    email: c.client_email,
    key: c.private_key,
    scopes: ["https://www.googleapis.com/auth/drive"],
  }),
});
const achado = await drive.files.list({
  q: `'${PASTA_COMERCIAL}' in parents and name contains '${NOME_ARQUIVO}' and trashed = false`,
  fields: "files(id, name, mimeType)",
  supportsAllDrives: true,
  includeItemsFromAllDrives: true,
});
const arq = achado.data.files?.[0];
if (!arq?.id) {
  console.error(
    `Coloque um arquivo "${NOME_ARQUIVO}.md" na pasta COMERCIAL e compartilhe a pasta com ${c.client_email} como Editor.`,
  );
  process.exit(1);
}
await drive.files.update({
  fileId: arq.id,
  supportsAllDrives: true,
  media: {
    mimeType:
      arq.mimeType === "application/vnd.google-apps.document" ? "text/plain" : "text/markdown",
    body: Readable.from([texto]),
  },
});
console.log(`atualizado: ${arq.name} (${lista.length} objeções)`);
