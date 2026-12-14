import { describe, expect, it } from "vitest";
import { decidir, type DecisaoEntrada } from "./decisao";
import { contarAcoes, decisoesDaCelula, leituraDoMes, matrizDaFila } from "./decisao-apoio";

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
  it("quadro do mês: avisa só quando reservas e fila apontam para lados opostos", () => {
    const base = { precoAtrasDaProcura: false, frota: 0.8 };
    const baixa = [
      { g: "baixar" as const, n: 5 },
      { g: "subir" as const, n: 2 },
    ];
    const sobe = [{ g: "subir" as const, n: 5 }];
    expect(leituraDoMes({ ...base, varReservas: 0.2, acoes: baixa })?.discorda).toBe(true);
    expect(leituraDoMes({ ...base, varReservas: -0.2, acoes: sobe })?.discorda).toBe(true);
    expect(leituraDoMes({ ...base, varReservas: 0.05, acoes: baixa })).toBeNull();
    expect(leituraDoMes({ ...base, varReservas: -0.2, acoes: baixa })).toBeNull();
    expect(leituraDoMes({ ...base, varReservas: null, acoes: baixa })).toBeNull();
    expect(
      leituraDoMes({ varReservas: 0.2, acoes: sobe, precoAtrasDaProcura: true, frota: 0.95 }),
    ).toEqual({ texto: expect.stringContaining("cobrar pouco"), discorda: false });
  });
  it("matriz com os sinais da própria decisão e a célula devolve as decisões", () => {
    const mx = matrizDaFila(ds);
    const c = mx.cells.find((x) => x.occ === "abaixo" && x.market === "acima")!;
    expect(c.count).toBe(2);
    expect(decisoesDaCelula(ds, c)).toHaveLength(2);
    expect(mx.cells.find((x) => x.occ === "abaixo" && x.market === "sem-dados")!.count).toBe(1);
  });
});
