import { describe, expect, it } from "vitest";
import { agruparBlocos, decidir, type DecisaoEntrada } from "./decisao";
import { levaA, SECOES_DOC, semAcento, trecho } from "./documentacao";
import { EXEMPLO } from "./documentacao-exemplo";
import { lerDecisao } from "./leitura-decisao";

const acao = (o: Partial<DecisaoEntrada>) => decidir({ ...EXEMPLO, ...o })!.acao;
const meta = (razao: number) => {
  const m = EXEMPLO.meta!;
  return {
    ...m,
    revPrevista: m.revMeta * razao,
    razao,
    sinal:
      razao >= 1.05 ? ("passa" as const) : razao >= 0.95 ? ("alvo" as const) : ("abaixo" as const),
  };
};

describe("documentação: ligações", () => {
  it("toda seção parte de seções que existem e vêm antes dela", () => {
    const ids = SECOES_DOC.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    SECOES_DOC.forEach((s, i) => {
      for (const p of s.parteDe) expect(ids.indexOf(p), `${s.id} parte de ${p}`).toBeLessThan(i);
      for (const p of s.parteDe) expect(ids).toContain(p);
    });
    expect(levaA("meta")).toContain("decisao");
  });
  it("busca sem acento devolve o trecho original", () => {
    expect(semAcento("Ocupação").length).toBe("Ocupação".length);
    expect(trecho("O sinal de Ocupação conta", "ocupacao")!.achado).toBe("Ocupação");
    expect(trecho("abc", "x")).toBeNull();
  });
});

describe("documentação: o que está escrito é o que a regra faz", () => {
  it("o exemplo: 15% pedido, limitado pela meta", () => {
    const l = lerDecisao(agruparBlocos([decidir(EXEMPLO)!])[0]!);
    expect(l.titulo).toBe("Baixar 9%");
    expect(l.detalhes.find((x) => x.nome === "Por que este %")!.texto).toContain("pediria 15%");
  });
  it("quadro da decisão: atrás com previsto no alvo mantém; no ritmo mantém; à frente sobe", () => {
    expect(acao({ meta: meta(0.96) })).toBe("manter");
    expect(acao({ occ: "dentro", gapPp: 0, gapCarros: 0, epoca: null })).toBe("manter");
    const frente = { occ: "acima" as const, gapPp: 12, gapCarros: 3 };
    expect(acao(frente)).toBe("subir");
    expect(acao({ ...frente, meta: meta(1.2) })).toBe("subir");
    expect(acao({ ...frente, vagos: 0 })).toBe("manter");
  });
  it("no ritmo, faturando menos: sobe só quando a falta vem da diária, até a do melhor ano", () => {
    // Melhor ano: US$ 134 por carro com 93% de ocupação = US$ 144 por carro alugado; hoje o cliente paga US$ 126.
    const base: Partial<DecisaoEntrada> = {
      occ: "dentro",
      gapPp: -2,
      gapCarros: 0,
      epoca: null,
      frota: 10,
      vagos: 3,
      tarifa: 150,
      hist: { faixa: null, fonte: null },
      mercado: { n: 4, pct: -10, mediana: 167, idadeDias: 0 },
    };
    const m = (o: Partial<NonNullable<DecisaoEntrada["meta"]>> = {}) => ({
      ...meta(0.83),
      revMeta: 134,
      occMeta: 0.93,
      occPrevista: 0.85,
      frota: 10,
      diariaPaga: 126,
      ...o,
    });
    const d = (o: Partial<DecisaoEntrada> = {}) =>
      decidir({ ...EXEMPLO, ...base, meta: m(), ...o })!;
    expect(d()).toMatchObject({ acao: "subir-pouco", sugerido: { min: 162 } }); // 8% de 150
    expect(d().confianca.nivel).not.toBe("baixa");
    // Perto da diária do melhor ano: sobe só até ela (US$ 136 × 1,06 = 144).
    expect(d({ meta: m({ diariaPaga: 135.9 }) }).sugerido!.min).toBe(159);
    const caso = (o: Partial<DecisaoEntrada>) => [d(o).acao, d(o).noRitmo?.caso];
    expect(caso({ meta: m({ occPrevista: 0.7 }) })).toEqual(["manter", "menos-carros"]);
    expect(caso({ meta: m({ diariaPaga: 142 }) })).toEqual(["manter", "diaria-ok"]);
    expect(caso({ vagos: 0 })).toEqual(["manter", "esgotada"]);
    expect(caso({ mercado: { n: 4, pct: 10, mediana: 136, idadeDias: 0 } })).toEqual([
      "manter",
      "mercado",
    ]);
    expect(caso({ meta: { ...m(), razao: 0.97, sinal: "alvo" } })).toEqual(["manter", undefined]);
    // O cartão diz o motivo, e nunca "não há motivo para mexer" com o previsto abaixo da meta.
    const ler = (o: Partial<DecisaoEntrada>) => lerDecisao(agruparBlocos([d(o)])[0]!);
    expect(ler({}).conclusao).toMatch(
      /mais barato: o cliente paga US\$ 126 por dia, e em 2026 pagou US\$ 144/,
    );
    expect(ler({ meta: m({ occPrevista: 0.7 }) }).conclusao).toContain("2 carros a menos");
  });
  it("atraso grande: baixa no preço do mercado, revisa canais se já somos mais baratos", () => {
    const merc = (pct: number, n = 4) => ({ n, pct, mediana: 62, idadeDias: 0 });
    expect(acao({ mercado: merc(0) })).toBe("baixar");
    expect(acao({ mercado: merc(-12) })).toBe("acao-comercial");
    expect(acao({ mercado: merc(-12, 2) })).toBe("baixar");
  });
  it("dia isolado e mudança recente seguram, com qualquer atraso", () => {
    expect(acao({ viz: { raio: 2, n: 4, abaixo: 1, ruim: false, datas: [] } })).toBe("manter");
    expect(acao({ mudancaRecente: { pct: -6, em: null } })).toBe("manter");
  });
});
