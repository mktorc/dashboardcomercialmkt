import { describe, expect, it } from "vitest";
import { decidir, type DecisaoEntrada } from "./decisao";
import {
  contarAcoes,
  decisoesDaCelula,
  efeitoPickupPorMes,
  efeitoPickupTxt,
  matrizDaFila,
  mercadoNaFila,
} from "./decisao-apoio";

const ent = (o: Partial<DecisaoEntrada>): DecisaoEntrada => ({
  date: "2027-01-10",
  category: "SUV",
  lead: 30,
  frota: 40,
  vagos: 6,
  tarifa: 100,
  occ: "abaixo",
  gapPp: -15,
  gapCarros: -6,
  ritmo: "abaixo",
  ritmoAtual: 1,
  ritmoRef: 3,
  hist: { faixa: { de: 80, ate: 85, datas: 6, revVeic: 50 }, fonte: "mes" },
  evento: false,
  mercado: { n: 4, idadeDias: 1, pct: 15, mediana: 87 },
  ...o,
});
const d = (o: Partial<DecisaoEntrada>) => decidir(ent(o))!;

describe("leituras da decisão para as abas de apoio", () => {
  const ds = [
    d({}),
    d({ date: "2027-01-11", mercado: { n: 4, idadeDias: 1, pct: 25, mediana: 80 } }),
    d({ date: "2027-01-12", occ: "dentro", gapPp: 0, gapCarros: 0 }),
    d({ category: "Van", mercado: { n: 0, idadeDias: null, pct: null, mediana: null } }),
  ];
  it("conta as ações por grupo", () => {
    expect(contarAcoes(ds)).toEqual([
      { g: "baixar", n: 3 },
      { g: "manter", n: 1 },
    ]);
  });
  it("% de mercado por categoria = média do % que a decisão usou", () => {
    const m = mercadoNaFila(ds);
    expect(m.map((x) => x.category)).toEqual(["SUV", "Van"]);
    expect(m[0]!.pctMedio).toBeCloseTo((15 + 25 + 15) / 3);
    expect(m[0]!.datasComMercado).toBe(3);
    expect(m[1]!.pctMedio).toBeNull();
  });
  it("matriz com os sinais da própria decisão e a célula devolve as decisões", () => {
    const mx = matrizDaFila(ds);
    const c = mx.cells.find((x) => x.occ === "abaixo" && x.market === "acima")!;
    expect(c.count).toBe(2);
    expect(decisoesDaCelula(ds, c)).toHaveLength(2);
    expect(mx.cells.find((x) => x.occ === "abaixo" && x.market === "sem-dados")!.count).toBe(1);
  });
  it("efeito do pickup por categoria × mês", () => {
    const pk = { razao: 1.3, otb: 13, otbAnoAnterior: 10 };
    const e = efeitoPickupPorMes([d({ pickupCat: pk }), d({ date: "2027-01-12", pickupCat: pk })]);
    const x = e.get("suv|2027-01")!;
    expect(x).toMatchObject({ datas: 2, contra: 2, favor: 0, sinal: "acima" });
    expect(efeitoPickupTxt(x)).toContain("menos confiante em 2");
    expect(efeitoPickupTxt(undefined)).toContain("nenhuma data");
  });
});
