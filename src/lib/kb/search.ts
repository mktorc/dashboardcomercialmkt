// Busca da Base de Conhecimento. Interface isolada: para trocar por embeddings depois,
// basta outra implementação de Searcher (o resto do código só usa search()).

export type KbChunk = {
  id: number;
  fileId: string;
  idx: number;
  content: string;
  name: string;
  folder: string;
  link: string | null;
  modifiedTime: string | null;
  /** Vetor normalizado do trecho (busca por significado); null enquanto não foi calculado. */
  embedding?: number[] | null;
};

export type KbHit = KbChunk & { score: number };

export interface Searcher {
  search(query: string, k: number): KbHit[];
  /** Busca híbrida: palavras (com termos extras) + significado (vetor da pergunta), por RRF. */
  searchHybrid(q: { text: string; extra?: string; vec?: number[] | null }, k: number): KbHit[];
}

const STOP = new Set(
  (
    "a o e de da do das dos em no na nos nas um uma uns umas para pra por com sem que se ao aos " +
    "as os é ou mais como mas foi ser tem ter qual quais onde quando quem isso essa esse este esta " +
    "the of and to in is for on it eu voce vc nos me minha meu sua seu ja nao sim ha"
  ).split(" "),
);

/** Minúsculas, sem acento, só letras/números; descarta palavras vazias. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** BM25 (Okapi) em memória. Nome do arquivo e pasta entram no texto indexado. */
export class Bm25Searcher implements Searcher {
  private docs: { chunk: KbChunk; tf: Map<string, number>; len: number }[] = [];
  private df = new Map<string, number>();
  private avgLen = 1;

  constructor(
    chunks: KbChunk[],
    private k1 = 1.2,
    private b = 0.75,
  ) {
    let total = 0;
    for (const chunk of chunks) {
      const toks = tokenize(`${chunk.name} ${chunk.folder} ${chunk.content}`);
      const tf = new Map<string, number>();
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      this.docs.push({ chunk, tf, len: toks.length });
      total += toks.length;
    }
    this.avgLen = this.docs.length ? total / this.docs.length || 1 : 1;
  }

  search(query: string, k: number): KbHit[] {
    const terms = [...new Set(tokenize(query))];
    if (!terms.length || !this.docs.length) return [];
    const n = this.docs.length;
    const idf = new Map(
      terms.map((t) => {
        const df = this.df.get(t) ?? 0;
        return [t, Math.log(1 + (n - df + 0.5) / (df + 0.5))];
      }),
    );
    const hits: KbHit[] = [];
    for (const d of this.docs) {
      let score = 0;
      for (const t of terms) {
        const f = d.tf.get(t);
        if (!f) continue;
        score +=
          (idf.get(t) ?? 0) *
          ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avgLen)));
      }
      if (score > 0) hits.push({ ...d.chunk, score });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, k);
  }

  searchHybrid(q: { text: string; extra?: string; vec?: number[] | null }, k: number): KbHit[] {
    return this.search(`${q.text} ${q.extra ?? ""}`, k);
  }
}

// ---------------------------------------------------------------------------------------------
// Sinônimos: o cliente fala "valor bloqueado no cartão", o documento diz "caução".
// Cada grupo é uma lista de expressões equivalentes; se a pergunta contém uma, as outras entram
// na busca. Os grupos fixos ficam aqui; o time cadastra mais na administração (kb_sinonimos).
// ---------------------------------------------------------------------------------------------
export const SINONIMOS_PADRAO: string[][] = [
  [
    "caução",
    "caucao",
    "bloqueio",
    "bloqueado",
    "bloquear",
    "valor bloqueado",
    "pré-autorização",
    "pre autorizacao",
    "depósito",
    "deposito",
    "garantia",
    "segurar valor",
    "retido",
    "retenção",
  ],
  [
    "franquia",
    "sinistro",
    "batida",
    "bater o carro",
    "acidente",
    "colisão",
    "dano",
    "avaria",
    "arranhão",
    "amassado",
  ],
  ["seguro", "proteção", "protecao", "cobertura", "cobre"],
  ["sinal", "entrada", "adiantamento", "pagamento antecipado", "reserva paga"],
  ["cadeirinha", "assento infantil", "booster", "bebê conforto", "cadeira de criança"],
  ["pedágio", "pedagio", "toll", "sunpass", "e-pass", "epass"],
  ["devolução", "devolver", "entrega do carro", "drop off", "dropoff", "retorno"],
  ["retirada", "retirar", "pegar o carro", "pick up", "pickup", "buscar o carro"],
  ["cancelamento", "cancelar", "desistir", "reembolso", "estorno", "devolver o dinheiro"],
  ["combustível", "combustivel", "gasolina", "tanque", "abastecer"],
  ["motorista adicional", "condutor adicional", "segundo motorista", "outro motorista"],
  [
    "habilitação",
    "habilitacao",
    "cnh",
    "carteira de motorista",
    "licença",
    "pid",
    "permissão internacional",
  ],
  ["aeroporto", "mco", "terminal", "voo", "chegada"],
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Expressões dos grupos que batem com a pergunta (sem repetir o que ela já diz). */
export function expandSynonyms(query: string, groups: string[][]): string {
  const q = ` ${norm(query)} `;
  const out = new Set<string>();
  for (const g of groups) {
    const terms = g.map(norm).filter(Boolean);
    if (!terms.some((t) => q.includes(` ${t} `))) continue;
    for (const t of terms) if (!q.includes(` ${t} `)) out.add(t);
  }
  return [...out].join(" ");
}

/** Linha "a, b, c" (ou uma por linha) → grupo de expressões. */
export const parseSynonymLine = (line: string) =>
  line
    .split(/[,;\n]/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1);

function cosine(a: number[], b: number[]): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i]! * b[i]!;
  return s; // vetores já normalizados
}

/** BM25 + vetores, unidos por Reciprocal Rank Fusion (não precisa calibrar escalas). */
export class HybridSearcher extends Bm25Searcher {
  constructor(private chunks: KbChunk[]) {
    super(chunks);
  }

  override searchHybrid(
    q: { text: string; extra?: string; vec?: number[] | null },
    k: number,
  ): KbHit[] {
    const pool = Math.max(k * 3, 20);
    const words = this.search(`${q.text} ${q.extra ?? ""}`, pool);
    const RRF = 60;
    const fused = new Map<number, { chunk: KbChunk; score: number }>();
    words.forEach((h, i) => fused.set(h.id, { chunk: h, score: 1 / (RRF + i) }));
    if (q.vec?.length) {
      const sem = this.chunks
        .filter((c) => c.embedding?.length)
        .map((c) => ({ c, s: cosine(q.vec!, c.embedding!) }))
        .filter((x) => x.s >= MIN_SIMILARITY)
        .sort((a, b) => b.s - a.s)
        .slice(0, pool);
      sem.forEach(({ c }, i) => {
        const cur = fused.get(c.id);
        // Peso igual ao das palavras: um trecho achado pelos dois sobe para o topo.
        if (cur) cur.score += 1 / (RRF + i);
        else fused.set(c.id, { chunk: c, score: 1 / (RRF + i) });
      });
    }
    return [...fused.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
      .map(({ chunk, score }) => ({ ...chunk, score }));
  }
}

/** Abaixo disso o trecho não tem a ver com a pergunta (gemini-embedding-001, 768 dimensões). */
const MIN_SIMILARITY = 0.55;
