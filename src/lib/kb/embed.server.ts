// Busca por significado da Base de Conhecimento: vetores do Gemini (gemini-embedding-001).
// Os trechos ganham vetor na sincronização (fillMissingEmbeddings); a pergunta, na hora do chat.
// Tudo é I/O de rede: quase nada de CPU na Vercel.

const API = "https://generativelanguage.googleapis.com/v1beta";
export const EMBED_MODEL = "gemini-embedding-001";
export const EMBED_DIM = 768;

type Task = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

function normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => Math.round((x / n) * 1e5) / 1e5);
}

/**
 * Vetores normalizados, em lotes de 10 (o plano gratuito limita tokens e requisições por minuto;
 * trechos têm ~2.400 caracteres): em 429 espera o tempo que o Google indica e tenta de novo (até 3 vezes).
 */
export async function embedTexts(
  apiKey: string,
  texts: string[],
  task: Task,
  signal?: AbortSignal,
): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 10) {
    const body = JSON.stringify({
      requests: texts.slice(i, i + 10).map((t) => ({
        model: `models/${EMBED_MODEL}`,
        content: { parts: [{ text: t.slice(0, 8000) }] },
        taskType: task,
        outputDimensionality: EMBED_DIM,
      })),
    });
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${API}/models/${EMBED_MODEL}:batchEmbedContents`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body,
        ...(signal ? { signal } : {}),
      });
      if (res.ok) {
        const data = (await res.json()) as { embeddings: { values: number[] }[] };
        out.push(...data.embeddings.map((e) => normalize(e.values)));
        break;
      }
      const text = await res.text();
      if (res.status !== 429 || attempt >= 3 || signal)
        throw new Error(`Embedding ${res.status}: ${text.slice(0, 200)}`);
      const secs = Number(/"retryDelay":\s*"([\d.]+)s"/.exec(text)?.[1] ?? 60);
      await new Promise((r) => setTimeout(r, Math.min(secs + 1, 65) * 1000));
    }
  }
  return out;
}

/** Vetor da pergunta; null se o Gemini demorar ou falhar (a busca por palavras segue sozinha). */
export async function embedQuery(apiKey: string, text: string, timeoutMs = 4000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return (await embedTexts(apiKey, [text], "RETRIEVAL_QUERY", ctl.signal))[0] ?? null;
  } catch (e) {
    console.warn("[kb] vetor da pergunta indisponível:", e instanceof Error ? e.message : e);
    return null;
  } finally {
    clearTimeout(t);
  }
}
