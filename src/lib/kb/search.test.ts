import { describe, expect, it } from "vitest";
import { expandSynonyms, HybridSearcher, parseSynonymLine, SINONIMOS_PADRAO } from "./search";

const chunk = (id: number, content: string, embedding: number[] | null = null) => ({
  id,
  fileId: `f${id}`,
  idx: 0,
  content,
  name: "doc",
  folder: "x",
  link: null,
  modifiedTime: null,
  embedding,
});

describe("sinônimos da busca", () => {
  it("valor bloqueado no cartão puxa caução", () => {
    expect(expandSynonyms("qual valor fica bloqueado no cartão?", SINONIMOS_PADRAO)).toContain(
      "caucao",
    );
  });
  it("não expande sem termo do grupo", () => {
    expect(expandSynonyms("qual o horário da loja?", SINONIMOS_PADRAO)).toBe("");
  });
  it("lê a linha do time", () => {
    expect(parseSynonymLine("caução, bloqueio ; hold")).toEqual(["caução", "bloqueio", "hold"]);
  });
});

describe("busca híbrida", () => {
  it("acha pelo vetor mesmo sem palavra em comum", () => {
    const s = new HybridSearcher([
      chunk(1, "Sem caução: não cobramos", [1, 0]),
      chunk(2, "Horário", [0, 1]),
    ]);
    const hits = s.searchHybrid({ text: "dinheiro retido", vec: [1, 0] }, 5);
    expect(hits[0]?.id).toBe(1);
    expect(hits.some((h) => h.id === 2)).toBe(false);
  });
  it("sem vetor, cai na busca por palavras com os termos extras", () => {
    const s = new HybridSearcher([chunk(1, "Sem caução"), chunk(2, "Horário")]);
    expect(s.searchHybrid({ text: "bloqueado", extra: "caucao" }, 5)[0]?.id).toBe(1);
  });
});
