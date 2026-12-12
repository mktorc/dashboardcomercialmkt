// Busca todas as linhas paginando de 1000 em 1000 (limite padrão do banco).
// A primeira página vai sozinha; se vier cheia, as seguintes são pedidas em lotes paralelos que dobram (4, 8, 16):
// cada pedido leva 1–2 s de ida e volta e o banco responde 16 juntos quase no tempo de 1. Lote fixo de 4 deixava
// a Competitividade (13 páginas de coletas + 23 da nossa tarifa) em dezenas de segundos.
type Page = PromiseLike<{ data: unknown[] | null; error: unknown }>;

const SIZE = 1000;
const PARALELO_INICIAL = 4;
const PARALELO_MAX = 16;

/** `lote`: para tabelas que sempre passam de várias páginas, já pede esse tanto de páginas de uma vez (poupa 2 a 3 idas e voltas). */
export async function fetchAll(
  query: (from: number, to: number) => Page,
  lote?: number,
): Promise<{ data: unknown[]; error: Error | null }> {
  const out: unknown[] = [];
  if (lote) return paginas(query, out, 0, lote);
  const first = await query(0, SIZE - 1);
  if (first.error) return { data: out, error: first.error as Error };
  out.push(...(first.data ?? []));
  if (!first.data || first.data.length < SIZE) return { data: out, error: null };
  return paginas(query, out, 1, PARALELO_INICIAL);
}

async function paginas(
  query: (from: number, to: number) => Page,
  out: unknown[],
  inicio: number,
  inicial: number,
): Promise<{ data: unknown[]; error: Error | null }> {
  for (let page = inicio, n = inicial; ; page += n, n = Math.min(n * 2, PARALELO_MAX)) {
    const lote = await Promise.all(
      Array.from({ length: n }, (_, i) => {
        const from = (page + i) * SIZE;
        return query(from, from + SIZE - 1);
      }),
    );
    for (const { data, error } of lote) {
      if (error) return { data: out, error: error as Error };
      out.push(...(data ?? []));
      if (!data || data.length < SIZE) return { data: out, error: null };
    }
  }
}
