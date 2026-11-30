// Base de Conhecimento: autenticação, sincronização com o Drive e índice de busca.
import { createHash, timingSafeEqual } from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { chunkText } from "./chunk";
import {
  driveClient,
  extractText,
  isMedia,
  isSupported,
  listAllFiles,
  type DriveFile,
  type FileArea,
} from "./drive.server";
import { parseTemplatesMarkdown, TEMPLATES_DOC_RE } from "./templates";
import {
  HybridSearcher,
  parseSynonymLine,
  SINONIMOS_PADRAO,
  type KbChunk,
  type Searcher,
} from "./search";

// As tabelas kb_* (sql-para-gravar/base_conhecimento.sql) ainda não estão em types.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabaseAdmin as any;

export const ok = (body: Record<string, unknown> = {}, status = 200) =>
  Response.json({ ok: true, ...body }, { status });
export const fail = (msg: string, status = 400) => Response.json({ ok: false, msg }, { status });

// ---------------------------------------------------------------------------------------------
// Acesso
// ---------------------------------------------------------------------------------------------

export type KbArea = "comercial" | "cs";
export const KB_AREAS: KbArea[] = ["comercial", "cs"];
export const parseArea = (v: unknown): KbArea | null =>
  v === "comercial" || v === "cs" ? v : null;

type KbUser = { userId: string; admin: boolean; areas: KbArea[] };

/** Usuário logado (Bearer do Supabase) com pelo menos uma área da base (kb-comercial/kb-cs) ou Admin. */
export async function requireKbUser(request: Request): Promise<KbUser | { denied: Response }> {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return { denied: fail("Não autenticado", 401) };
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return { denied: fail("Não autenticado", 401) };
  const { data: acc } = await supabaseAdmin
    .from("user_access")
    .select("modules, is_admin")
    .eq("user_id", data.user.id)
    .maybeSingle();
  const admin = !!acc?.is_admin;
  const areas = admin ? KB_AREAS : KB_AREAS.filter((a) => (acc?.modules ?? []).includes(`kb-${a}`));
  if (!areas.length) return { denied: fail("Acesso negado", 403) };
  return { userId: data.user.id, admin, areas };
}

/** Exige acesso à área pedida (filtro no servidor, não só no front). */
export async function requireArea(
  request: Request,
  areaParam: unknown,
): Promise<(KbUser & { area: KbArea }) | { denied: Response }> {
  const u = await requireKbUser(request);
  if ("denied" in u) return u;
  const area = parseArea(areaParam);
  if (!area) return { denied: fail("Área inválida", 400) };
  if (!u.areas.includes(area)) return { denied: fail("Sem acesso a esta área", 403) };
  return { ...u, area };
}

/** Só Admin (administração da base: arquivos e sincronização). */
export async function requireKbAdmin(request: Request): Promise<KbUser | { denied: Response }> {
  const u = await requireKbUser(request);
  if ("denied" in u) return u;
  if (!u.admin) return { denied: fail("Só administradores", 403) };
  return u;
}

/** Cron: Bearer igual a KB_SYNC_SECRET (ou CRON_SECRET, que é o que o Vercel Cron envia). */
export function isSyncSecret(request: Request): boolean {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return false;
  const h = (s: string) => createHash("sha256").update(s).digest();
  return [process.env["KB_SYNC_SECRET"], process.env["CRON_SECRET"]].some(
    (s) => !!s && timingSafeEqual(h(token), h(s)),
  );
}

// ---------------------------------------------------------------------------------------------
// Limite de requisições do /ask
// ---------------------------------------------------------------------------------------------
const ASK_LIMIT = 20;
const ASK_WINDOW_MIN = 10;

export async function checkAskLimit(userId: string): Promise<boolean> {
  const since = new Date(Date.now() - ASK_WINDOW_MIN * 60_000).toISOString();
  const { count } = await db
    .from("kb_ask_log")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if ((count ?? 0) >= ASK_LIMIT) return false;
  await db.from("kb_ask_log").insert({ user_id: userId });
  return true;
}

// ---------------------------------------------------------------------------------------------
// Sincronização
// ---------------------------------------------------------------------------------------------
const TIME_BUDGET_MS = 200_000; // a função tem 300 s; para antes e o resto fica para a próxima
// Vídeo (e PDF escaneado) pode levar ~2 min no Gemini: só começa se ainda sobrar tempo.
const MEDIA_START_MS = 100_000;
// Arquivos lidos ao mesmo tempo (vídeos vão para o Gemini em paralelo).
const SYNC_PARALLEL = 5;
// Geração dos artigos: não começa arquivo novo depois disto (cada um leva ~10-40 s no Gemini).
const ARTICLES_DEADLINE_MS = 200_000;
// Corte duro das chamadas ao Gemini: dá tempo de gravar gen/, articles.json e o status antes dos 300 s.
const HARD_STOP_MS = 275_000;

type FileRow = {
  file_id: string;
  modified_time: string | null;
  status: string;
  area: string;
  category: string;
};

export async function runSync(origem: "manual" | "cron") {
  const started = Date.now();
  const { data: run } = await db.from("kb_sync_runs").insert({ origem }).select("id").single();
  const stats = {
    encontrados: 0,
    indexados: 0,
    sem_mudanca: 0,
    ignorados: 0,
    erros: 0,
    removidos: 0,
    pendentes: 0,
    tipos_ignorados: {} as Record<string, number>,
  };
  let status = "ok";
  try {
    const files = await listAllFiles();
    stats.encontrados = files.length;

    const { data: existing } = await db
      .from("kb_files")
      .select("file_id, modified_time, status, area, category")
      .limit(100_000);
    const known = new Map<string, FileRow>(
      ((existing ?? []) as FileRow[]).map((r) => [r.file_id, r]),
    );

    // Arquivos que saíram das pastas (ou foram apagados): remove do índice.
    const seen = new Set(files.map((f) => f.id));
    const gone = [...known.keys()].filter((id) => !seen.has(id));
    if (gone.length) {
      await db.from("kb_files").delete().in("file_id", gone);
      stats.removidos = gone.length;
    }

    // Documentos primeiro, vídeos e imagens por último (são os mais lentos).
    files.sort((a, b) => Number(isMedia(a)) - Number(isMedia(b)));
    const todo: DriveFile[] = [];
    for (const f of files) {
      const prev = known.get(f.id);
      const unchanged =
        prev &&
        prev.status !== "erro" &&
        !(prev.status === "ignorado" && isSupported(f)) &&
        prev.modified_time &&
        f.modifiedTime &&
        new Date(prev.modified_time).getTime() === new Date(f.modifiedTime).getTime();
      if (unchanged) {
        // Arquivo mudou de pasta/área sem ser editado: só atualiza a classificação.
        if (prev.area !== f.area || prev.category !== f.category)
          await db
            .from("kb_files")
            .update({ area: f.area, category: f.category, folder: f.folder })
            .eq("file_id", f.id);
        if (prev.status === "ignorado") stats.ignorados++;
        else stats.sem_mudanca++;
        continue;
      }
      todo.push(f);
    }

    // Vários arquivos ao mesmo tempo: um vídeo leva 1-2 min no Gemini, e um por vez não caberia
    // no tempo da função. Cada "trabalhador" pega o próximo da fila enquanto houver tempo.
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const f = todo[next++]!;
        const elapsed = Date.now() - started;
        const slow = isMedia(f) || f.mimeType === "application/pdf";
        if (elapsed > TIME_BUDGET_MS || (slow && elapsed > MEDIA_START_MS)) {
          stats.pendentes++;
          continue;
        }
        if (!isSupported(f)) {
          console.log(`[kb] ignorado (${f.mimeType}): ${f.folder} / ${f.name}`);
          stats.ignorados++;
          stats.tipos_ignorados[f.mimeType] = (stats.tipos_ignorados[f.mimeType] ?? 0) + 1;
          await saveFile(f, "ignorado", `Tipo não suportado: ${f.mimeType}`, []);
          continue;
        }
        try {
          const chunks = chunkText(await extractText(f));
          await saveFile(f, chunks.length ? "indexado" : "vazio", null, chunks);
          stats.indexados++;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.error(`[kb] erro em ${f.name}: ${msg}`);
          await saveFile(f, "erro", msg.slice(0, 1600), []);
          stats.erros++;
        }
      }
    };
    await Promise.all(Array.from({ length: SYNC_PARALLEL }, worker));
    // Busca por significado: vetor para os trechos novos (segundos; falha não derruba a sync).
    (stats as Record<string, unknown>)["vetores"] = await fillMissingEmbeddings().catch((e) => {
      console.error("[kb] vetores falharam", e);
      return `erro: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200);
    });
    await syncTemplates(files);
    // Artigos: arquivo novo/alterado (inclusive pasta nova) vira artigo; o resto é reaproveitado.
    const { regenerateArticles } = await import("./articles-gen.server");
    const gen = await regenerateArticles(
      db,
      started + ARTICLES_DEADLINE_MS,
      started + HARD_STOP_MS,
    );
    (stats as Record<string, unknown>)["artigos"] = gen;
    // Erro na geração (quase sempre Gemini sobrecarregado) também pede nova rodada.
    if (stats.pendentes || gen.pendentes || gen.erros) status = "parcial";
  } catch (e) {
    status = "erro";
    (stats as Record<string, unknown>)["erro"] = e instanceof Error ? e.message : String(e);
    console.error("[kb] sync falhou", e);
  }
  if (run?.id)
    await db
      .from("kb_sync_runs")
      .update({ status, stats, finished_at: new Date().toISOString() })
      .eq("id", run.id);
  invalidateIndex();
  return { status, stats };
}

/**
 * Documento "Templates de mensagem" (Google Docs) em cada área: cada título vira um template com
 * o texto abaixo dele. Grava templates-<area>.json no bucket "kb"; sem documento, grava lista vazia.
 */
async function syncTemplates(files: DriveFile[]) {
  const byArea = new Map<FileArea, DriveFile[]>();
  for (const f of files)
    if (f.mimeType === "application/vnd.google-apps.document" && TEMPLATES_DOC_RE.test(f.name))
      byArea.set(f.area, [...(byArea.get(f.area) ?? []), f]);
  const storage = db.storage.from("kb");
  for (const area of ["comercial", "cs", "compartilhado"] as FileArea[]) {
    const docs = byArea.get(area) ?? [];
    const templates = [];
    for (const d of docs) {
      try {
        const res = await driveClient().files.export(
          { fileId: d.id, mimeType: "text/markdown" },
          { responseType: "text" },
        );
        for (const t of parseTemplatesMarkdown(String(res.data ?? "")))
          templates.push({ ...t, source: { name: d.name, link: d.webViewLink } });
      } catch (e) {
        console.error(`[kb] templates: falha ao ler ${d.name}`, e);
      }
    }
    await storage.upload(
      `templates-${area}.json`,
      new Blob([JSON.stringify({ updatedAt: new Date().toISOString(), templates })], {
        type: "application/json",
      }),
      { upsert: true, contentType: "application/json" },
    );
  }
}

async function saveFile(f: DriveFile, status: string, detail: string | null, chunks: string[]) {
  const { error } = await db.from("kb_files").upsert({
    file_id: f.id,
    name: f.name,
    folder: f.folder,
    area: f.area,
    category: f.category,
    web_view_link: f.webViewLink,
    mime_type: f.mimeType,
    modified_time: f.modifiedTime,
    status,
    detail,
    chunks: chunks.length,
    indexed_at: new Date().toISOString(),
  });
  if (error) throw new Error(`Falha ao gravar arquivo: ${error.message}`);
  await db.from("kb_chunks").delete().eq("file_id", f.id);
  for (let i = 0; i < chunks.length; i += 200) {
    const rows = chunks
      .slice(i, i + 200)
      .map((content, j) => ({ file_id: f.id, idx: i + j, content }));
    const { error: e2 } = await db.from("kb_chunks").insert(rows);
    if (e2) throw new Error(`Falha ao gravar trechos: ${e2.message}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Índice em memória por área (recarrega quando houver sincronização mais nova).
// Cada área enxerga somente os arquivos da pasta dela.
// ---------------------------------------------------------------------------------------------
let cache: { version: string; chunks: (KbChunk & { area: FileArea })[] } | null = null;
const searchers = new Map<KbArea, { version: string; searcher: Searcher }>();

function invalidateIndex() {
  cache = null;
  searchers.clear();
  articleIndex = null;
}

export async function indexVersion(): Promise<string> {
  const { data } = await db
    .from("kb_sync_runs")
    .select("id, finished_at")
    .not("finished_at", "is", null)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? `${data.id}:${data.finished_at}` : "vazio";
}

async function loadChunks(version: string) {
  if (cache?.version === version) return cache.chunks;
  const { data: files } = await db
    .from("kb_files")
    .select("file_id, name, folder, web_view_link, modified_time, area")
    .eq("status", "indexado")
    .limit(100_000);
  const meta = new Map<
    string,
    { name: string; folder: string; link: string | null; mod: string | null; area: FileArea }
  >(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (files ?? []).map((f: any) => [
      f.file_id,
      {
        name: f.name,
        folder: f.folder,
        link: f.web_view_link,
        mod: f.modified_time,
        area: f.area ?? "compartilhado",
      },
    ]),
  );
  const chunks: (KbChunk & { area: FileArea })[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("kb_chunks")
      .select("id, file_id, idx, content, embedding")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const c of data ?? []) {
      const m = meta.get(c.file_id);
      if (!m) continue;
      chunks.push({
        id: c.id,
        fileId: c.file_id,
        idx: c.idx,
        content: c.content,
        name: m.name,
        folder: m.folder,
        link: m.link,
        modifiedTime: m.mod,
        area: m.area,
        embedding: Array.isArray(c.embedding) ? c.embedding : null,
      });
    }
    if (!data || data.length < PAGE) break;
  }
  cache = { version, chunks };
  return chunks;
}

export async function getSearcher(area: KbArea): Promise<Searcher> {
  const version = await indexVersion();
  const hit = searchers.get(area);
  if (hit?.version === version) return hit.searcher;
  // Isolamento estrito: cada área só enxerga os arquivos da própria pasta do Drive.
  const chunks = (await loadChunks(version)).filter((c) => c.area === area);
  const searcher = new HybridSearcher(chunks);
  searchers.set(area, { version, searcher });
  return searcher;
}

/**
 * Calcula o vetor dos trechos que ainda não têm (novos ou de arquivo alterado).
 * Nome e pasta do arquivo entram no texto, como na busca por palavras.
 */
export async function fillMissingEmbeddings(limit = 2000): Promise<number> {
  const apiKey = process.env["GEMINI_API_KEY"];
  if (!apiKey) return 0;
  const { data: rows, error } = await db
    .from("kb_chunks")
    .select("id, file_id, content")
    .is("embedding", null)
    .order("id")
    .limit(limit);
  if (error) throw new Error(error.message);
  if (!rows?.length) return 0;
  const ids = [...new Set(rows.map((r: { file_id: string }) => r.file_id))];
  const { data: files } = await db
    .from("kb_files")
    .select("file_id, name, folder")
    .in("file_id", ids);
  const meta = new Map<string, { name: string; folder: string }>(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (files ?? []).map((f: any) => [f.file_id, f]),
  );
  const { embedTexts } = await import("./embed.server");
  const vecs = await embedTexts(
    apiKey,
    rows.map((r: { file_id: string; content: string }) => {
      const m = meta.get(r.file_id);
      return m ? `${m.folder} / ${m.name}\n\n${r.content}` : r.content;
    }),
    "RETRIEVAL_DOCUMENT",
  );
  for (let i = 0; i < rows.length; i += 20)
    await Promise.all(
      rows.slice(i, i + 20).map((r: { id: number }, j: number) =>
        db
          .from("kb_chunks")
          .update({ embedding: vecs[i + j] })
          .eq("id", r.id),
      ),
    );
  invalidateIndex();
  return rows.length;
}

// ---------------------------------------------------------------------------------------------
// Sinônimos da busca: grupos fixos (search.ts) + os cadastrados pelo time (kb_sinonimos).
// ---------------------------------------------------------------------------------------------
let synCache: { at: number; groups: string[][] } | null = null;

export function invalidateSynonyms() {
  synCache = null;
}

export async function synonymGroups(): Promise<string[][]> {
  if (synCache && Date.now() - synCache.at < 60_000) return synCache.groups;
  const { data, error } = await db.from("kb_sinonimos").select("termos").limit(1000);
  if (error) console.warn("[kb] kb_sinonimos indisponível:", error.message);
  const custom = ((data ?? []) as { termos: string }[])
    .map((r) => parseSynonymLine(r.termos))
    .filter((g) => g.length > 1);
  const groups = [...SINONIMOS_PADRAO, ...custom];
  synCache = { at: Date.now(), groups };
  return groups;
}

// ---------------------------------------------------------------------------------------------
// Índice leve dos artigos (id → áreas), para contar por área e validar votos/visualizações.
// ---------------------------------------------------------------------------------------------
let articleIndex: { at: number; areasById: Map<string, string[]> } | null = null;

type ArticleLite = { id: string; areas: string[]; sources: string[] };
const fileIdOfLink = (link: string) => /\/d\/([\w-]{10,})/.exec(link)?.[1] ?? null;

/**
 * Áreas reais de cada artigo, pela pasta do Drive dos arquivos de origem (kb_files.area), e não
 * pelo campo "areas" do articles.json. Só aparece numa área o artigo cujas fontes estão TODAS na
 * pasta daquela área; fontes de pastas diferentes (ou fora das pastas) deixam o artigo oculto.
 * Fontes ainda não indexadas são ignoradas; sem nenhuma fonte conhecida, vale o campo "areas".
 */
export async function resolveArticleAreas(
  articles: ArticleLite[],
  sources: Record<string, { link: string }>,
): Promise<Map<string, string[]>> {
  const { data } = await db.from("kb_files").select("file_id, area").limit(100_000);
  const areaByFile = new Map<string, string>(
    (data ?? []).map((f: { file_id: string; area: string }) => [f.file_id, f.area]),
  );
  const out = new Map<string, string[]>();
  for (const a of articles) {
    const found = a.sources
      .map((s) => areaByFile.get(fileIdOfLink(sources[s]?.link ?? "") ?? ""))
      .filter((x): x is string => !!x);
    if (!found.length) {
      out.set(a.id, a.areas);
      continue;
    }
    const uniq = new Set(found);
    out.set(
      a.id,
      uniq.size === 1 && (found[0] === "comercial" || found[0] === "cs") ? [found[0]] : [],
    );
  }
  return out;
}

export async function articleAreas(): Promise<Map<string, string[]>> {
  if (articleIndex && Date.now() - articleIndex.at < 10 * 60_000) return articleIndex.areasById;
  const { data } = await db.storage.from("kb").download("articles.json");
  let areasById = new Map<string, string[]>();
  if (data) {
    const json = JSON.parse(await data.text()) as {
      sources: Record<string, { link: string }>;
      articles: ArticleLite[];
    };
    areasById = await resolveArticleAreas(json.articles, json.sources);
  }
  articleIndex = { at: Date.now(), areasById };
  return areasById;
}
