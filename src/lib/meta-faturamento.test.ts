import { describe, expect, it } from "vitest";
import { metaFaturamento } from "./meta-faturamento";
import { addDays, buildModel, type PacePayload, type PaceRow } from "./occupancy-pace";

const BASE = "2026-12-01";
const ALVO = "2026-12-16";

/** Ano anterior: `cedo` reservas antigas + `tarde` nos últimos 15 dias. Hoje: `vendidos` já reservados. */
function meta(frotaAntes: number, cedo: number, tarde: number, frota: number, vendidos: number) {
  const linhas: PaceRow[] = [];
  const cal: PacePayload["cal"] = {};
  const por = (d: string, f: number, a: number[]) => {
    linhas.push({ d, c: "SUV", f, a, m: a.map(() => 100) });
    cal[d] = ["Alta", null, null];
  };
  for (let i = -10; i <= 10; i++) {
    const d = addDays(ALVO, i);
    por(addDays(d, -364), frotaAntes, [...Array(cedo).fill(200), ...Array(tarde).fill(2)]);
    por(d, frota, Array(vendidos).fill(200));
  }
  const model = buildModel({
    versao: 6,
    gerado_em: "",
    hoje: BASE,
    de: "2024-01-01",
    ate: "2027-05-01",
    categorias: ["SUV"],
    params: { n_evento: 2, n_dow: 3, n_saz: 5, estatistica: "media" },
    cal,
    linhas,
  });
  return metaFaturamento(model, model.byKey.get(`${ALVO}|SUV`)!, BASE, 100, 0.9)!;
}

describe("quantos carros faltariam: a menor conta entre % da frota e nº de carros", () => {
  it("frota cresceu: 3 carros de 10 não viram 6 de 20", () => {
    const m = meta(10, 6, 3, 20, 15);
    expect(m.occLivre).toBeCloseTo((15 + 3) / 20); // em % daria 21 de 20
    expect(m.occPrevista).toBe(1); // a previsão continua no %
    expect(m.entra).toBeCloseTo(0.3);
  });
  it("frota encolheu: vale o %, que é o menor", () => {
    const m = meta(20, 10, 6, 10, 8);
    expect(m.occLivre).toBeCloseTo(0.8 + 0.3); // em carros daria 14 de 10
  });
  it("mesma frota: as duas contas dão igual", () => {
    expect(meta(10, 5, 3, 10, 8).occLivre).toBeCloseTo(1.1);
  });
});
