import { describe, expect, it } from "vitest";
import {
  agruparMudancas,
  deixadasPassar,
  listarMudancas,
  medirTodas,
  mudancasDiretas,
} from "./mudancas-preco";
import { addDays, buildModel, type PacePayload } from "./occupancy-pace";
import type { Avaliacao } from "./resultado-decisoes";

const DIA = "2026-12-01";
const ALVO = "2026-12-31"; // 30 dias depois da mudança
const HOJE = "2026-12-11";

/**
 * Ano passado: 4 carros cedo e 2 entre 30 e 20 dias antes. Agora: 4 cedo + `novas` (preço pago) na data mudada; nas outras datas
 * entram `outras`, que dão o ritmo da categoria.
 */
function modelo(novasAlvo: number[], fAntes = 10, outras = 2) {
  const linhas: PacePayload["linhas"] = [];
  const cal: PacePayload["cal"] = {};
  for (let i = -5; i <= 5; i++) {
    const d = addDays(ALVO, i);
    const ant = addDays(d, -364);
    const novas = i === 0 ? novasAlvo : Array<number>(outras).fill(87);
    linhas.push({
      d: ant,
      c: "SUV",
      f: fAntes,
      a: [90, 90, 90, 90, 25 + i, 25 + i],
      m: Array(6).fill(87),
    });
    linhas.push({
      d,
      c: "SUV",
      f: 10,
      a: [...Array(4).fill(90), ...novas.map(() => 25 + i)],
      m: [87, 87, 87, 87, ...novas],
    });
    cal[d] = cal[ant] = ["Alta", null, null];
  }
  return buildModel({
    versao: 6,
    gerado_em: "",
    hoje: HOJE,
    de: "2024-01-01",
    ate: "2027-05-01",
    categorias: ["SUV"],
    params: { n_evento: 2, n_dow: 3, n_saz: 5, estatistica: "media" },
    cal,
    linhas,
  });
}
const muda = (de: number, para: number, at = `${DIA}T18:00:00Z`) =>
  listarMudancas([{ at, category: "SUV", applied: [{ date: ALVO, de, para }] }]);
const julgar = (novas: number[], de: number, para: number, hoje = HOJE, outras = 2) =>
  agruparMudancas(medirTodas(modelo(novas, 10, outras), muda(de, para), hoje))[0]!;

describe("mudanças aplicadas no HQ", () => {
  it("compara o que entrou com o que o ano parecido vendeu nos mesmos dias, ao preço antigo", () => {
    const g = julgar([70, 70, 70, 70], 100, 80);
    expect(g.previstos).toBeCloseTo(2);
    expect(g.dinheiroPrevisto).toBeCloseTo(174);
    expect(g).toMatchObject({ entraram: 4, dinheiro: 280, veredito: "funcionou", dias: 10 });
  });
  it("menos de 1 carro de diferença é acaso; mais que isso, não funcionou", () => {
    expect(julgar([70, 70], 100, 80).veredito).toBe("empate");
    expect(julgar([95, 95, 95], 100, 95).veredito).toBe("empate"); // 1 carro exato, pago acima da média
    expect(julgar([], 100, 80).veredito).toBe("nao-funcionou");
    expect(julgar([], 100, 115).veredito).toBe("nao-funcionou");
  });
  it("categoria inteira parada no período: não vender não é culpa do preço", () => {
    const g = julgar([], 100, 80, HOJE, 0);
    expect(g.previstos).toBe(0);
    expect(g.veredito).toBe("empate");
  });
  it("antes de 7 dias é cedo, e diz quando sai", () => {
    expect(julgar([70], 100, 80, "2026-12-04")).toMatchObject({
      veredito: "cedo",
      sai: "2026-12-08",
    });
    expect(julgar([70], 100, 80, DIA)).toMatchObject({ dias: 0, entraram: 0, dinheiro: 0 });
  });
  it("frota de antes muito menor: não compara", () => {
    const g = agruparMudancas(medirTodas(modelo([70], 2), muda(100, 80), HOJE))[0]!;
    expect(g.veredito).toBe("sem-comparacao");
  });
  it("mudanças do mesmo dia viram uma; em outro dia, a primeira para ali", () => {
    const l = (at: string, de: number, para: number) => ({
      at,
      category: "SUV",
      applied: [{ date: ALVO, de, para }],
    });
    const ms = listarMudancas([
      l(`${DIA}T15:00:00Z`, 100, 90),
      l(`${DIA}T18:00:00Z`, 90, 85),
      l("2026-12-04T18:00:00Z", 85, 95),
    ]);
    expect(ms).toMatchObject([
      { de: 100, para: 85, trocadaEm: "2026-12-04" },
      { de: 85, para: 95, trocadaEm: null },
    ]);
    expect(agruparMudancas(medirTodas(modelo([70]), [ms[0]!], HOJE))[0]!.veredito).toBe("trocada");
  });
});

describe("aceito na fila e mudado direto no HQ", () => {
  const clique = {
    decided_at: `${DIA}T18:00:00Z`,
    pickup_date_start: ALVO,
    pickup_date_end: ALVO,
    category: "SUV",
    recommended_action: "baixar",
    decision: "aceitou" as const,
    current_rate: 70,
    applied_price: 63,
  };
  const leitura = (rate: number) => [
    {
      pickupDate: ALVO,
      category: "SUV",
      rate,
      source: "hq_temporada",
      collectedAt: `${DIA}T19:00:00Z`,
    },
  ];
  it("entra com o preço do HQ, não com o aceito", () => {
    const l = mudancasDiretas([clique], [], leitura(60.5), [], HOJE);
    expect(listarMudancas(l)).toMatchObject([{ de: 70, para: 60.5, dia: DIA, direta: true }]);
  });
  it("fica de fora se o HQ não andou na direção, se já está no registro ou se foi ignorado", () => {
    expect(mudancasDiretas([clique], [], leitura(70), [], HOJE)).toEqual([]);
    expect(mudancasDiretas([clique], [], leitura(75), [], HOJE)).toEqual([]);
    expect(mudancasDiretas([clique], [], [], [], HOJE)).toEqual([]);
    const log = [
      { at: clique.decided_at, category: "SUV", applied: [{ date: ALVO, de: 70, para: 63 }] },
    ];
    expect(mudancasDiretas([clique], [], leitura(63), log, HOJE)).toEqual([]);
    expect(
      mudancasDiretas([{ ...clique, decision: "ignorou" }], [], leitura(63), [], HOJE),
    ).toEqual([]);
  });
});

describe("o que ficou para trás", () => {
  const av = (grupo: "baixar" | "subir", o: Partial<Avaliacao> = {}) =>
    ({
      s: { snapshotDate: DIA, pickupDate: ALVO, category: "SUV", grupo, tarifa: 100, sugMin: 110 },
      status: "avaliada",
      seguida: "nao",
      resultado: "nao-fechou",
      gapDepois: -20,
      ...o,
    }) as Avaliacao;
  it("baixar ignorado e ainda atrás; subir ignorado e lotou, com o dinheiro perdido", () => {
    expect(deixadasPassar(modelo([]), [av("baixar")], [], HOJE)).toMatchObject([
      { tipo: "vendeu-mal", carros: 6 },
    ]);
    const cheio = deixadasPassar(modelo(Array(6).fill(87)), [av("subir")], [], HOJE);
    expect(cheio).toMatchObject([{ tipo: "lotou-barato", carros: 6 }]);
    expect(cheio[0]!.valor).toBeCloseTo(6 * 10 * 0.87);
  });
  it("fica de fora o que foi mudado no HQ ou seguido", () => {
    expect(deixadasPassar(modelo([]), [av("baixar")], muda(100, 80), HOJE)).toEqual([]);
    expect(deixadasPassar(modelo([]), [av("baixar", { seguida: "sim" })], [], HOJE)).toEqual([]);
  });
});
