import { describe, expect, it } from "vitest";
import type { Decisao } from "./decisao";
import { mesDecisao, ritmoDe } from "./mesa-mes";
import type { PriorityRow } from "./prioridades";

const linha = (date: string, gap: number | null, vacant: number): PriorityRow =>
  ({
    date,
    category: "MVAR",
    lead: 30,
    gap,
    vacant,
    capacity: 10,
    atual: 0.8,
    esperada: 0.7,
  }) as PriorityRow;
const dec = (
  date: string,
  acao: Decisao["acao"],
  occ: Decisao["occ"],
  receitaPotencial = 0,
): Decisao =>
  ({
    date,
    category: "MVAR",
    lead: 30,
    acao,
    occ,
    tarifa: 100,
    carros: 0,
    receita: 0,
    receitaRisco: 0,
    receitaPotencial,
    captura: null,
    confianca: { nivel: "alta", motivos: [] },
  }) as unknown as Decisao;

describe("mês data a data na Dinheiro na mesa", () => {
  it("sem decisão, o ritmo vem do gap contra a esperada", () => {
    expect(ritmoDe(12)).toBe("rapido");
    expect(ritmoDe(3)).toBe("normal");
    expect(ritmoDe(-9)).toBe("devagar");
    expect(ritmoDe(null)).toBeNull();
  });
  it("ritmo e dinheiro na mesa seguem a fila: Manter não deixa nada na mesa", () => {
    const linhas = [
      linha("2027-01-01", 15, 2),
      linha("2027-01-02", 12, 3),
      linha("2027-01-03", 14, 5),
      linha("2027-01-04", -12, 6),
    ];
    const acoes: Record<string, Decisao> = {
      "2027-01-01": dec("2027-01-01", "subir", "acima", 60),
      "2027-01-02": dec("2027-01-02", "subir", "acima", 40),
      // gap +14 na Gestão, mas a fila lê ocupação dentro e manda Manter: no ritmo, nada na mesa
      "2027-01-03": dec("2027-01-03", "manter", "dentro", 0),
      "2027-01-04": dec("2027-01-04", "manter", "abaixo", 0),
    };
    const m = mesDecisao({ linhas, decide: (r) => acoes[r.date]! });
    expect(m.dias.map((d) => d.ritmo)).toEqual(["rapido", "rapido", "normal", "devagar"]);
    expect(m.dias.map((d) => d.mesa)).toEqual([60, 40, null, null]);
    expect(m.mesaTotal).toBe(100);
    expect(m.blocos.map((b) => [b.de, b.ate, b.acao, b.mesa])).toEqual([
      ["2027-01-01", "2027-01-02", "subir", 100],
      ["2027-01-03", "2027-01-03", "manter", 0],
      ["2027-01-04", "2027-01-04", "manter", 0],
    ]);
  });
});
