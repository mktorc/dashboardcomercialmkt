import { describe, expect, it } from "vitest";
import type { PaceRow } from "./occupancy-pace";
import { analisarPatio, diariaMedia, padroesPatio, totalPatio } from "./dinheiro-patio";

/** Data com `vendidas` diárias de uma frota de 10, todas a `preco`. */
const row = (d: string, vendidas: number, preco: number, c = "Midsize Suv"): PaceRow => ({
  d,
  c,
  f: 10,
  a: Array.from({ length: vendidas }, () => 30),
  m: Array.from({ length: vendidas }, () => preco),
});
const cal = {} as Record<string, [string, string | null, number | null]>;
const payload = (linhas: PaceRow[]) => ({ linhas, cal, hoje: "2026-12-10" });
/** 10 datas normais de maio: 8 de 10 carros a US$ 60. */
const normais = (ano: string) =>
  Array.from({ length: 10 }, (_, i) => row(`${ano}-05-${String(i + 1).padStart(2, "0")}`, 8, 60));

describe("analisarPatio", () => {
  it("acha a data vazia com diária acima do normal e calcula a perda líquida", () => {
    const vazia = row("2025-05-20", 4, 70); // 40% contra 80%, US$ 70 contra 60
    const r = analisarPatio(payload([...normais("2025"), vazia]));
    expect(r).toHaveLength(1);
    const d = r[0]!;
    expect(d.occ).toBeCloseTo(0.4);
    expect(d.occNormal).toBeCloseTo(0.8);
    expect(d.vagos).toBeCloseTo(4);
    // otimista: (4 + 4) × 60 − 4 × 70 = 200; conservador: (4 + 2) × 60 − 280 = 80
    expect(d.perda.max).toBeCloseTo(200);
    expect(d.perda.min).toBeCloseTo(80);
  });

  it("não acusa data vazia com preço normal, nem data com preço alto que vendeu bem", () => {
    const r = analisarPatio(
      payload([...normais("2025"), row("2025-05-20", 4, 60), row("2025-05-21", 8, 75)]),
    );
    expect(r).toEqual([]);
  });

  it("não conta quando baixar o preço renderia menos (conta líquida)", () => {
    // 7 de 10 a US$ 200: mesmo enchendo a US$ 60, renderia menos
    const r = analisarPatio(payload([...normais("2025"), row("2025-05-20", 6, 200)]));
    expect(r).toEqual([]);
  });

  it("ignora datas futuras, eventos e poucas comparáveis", () => {
    const poucas = [row("2025-07-01", 8, 60), row("2025-07-02", 2, 90)];
    expect(analisarPatio(payload(poucas))).toEqual([]);
    const futura = row("2027-05-20", 4, 70);
    expect(analisarPatio(payload([...normais("2025"), futura]))).toEqual([]);
  });
});

describe("padrões e total", () => {
  it("só repete o que aconteceu em 2 anos ou mais", () => {
    const ds = analisarPatio(
      payload([
        ...normais("2024"),
        ...normais("2025"),
        row("2024-05-20", 4, 70),
        row("2025-05-21", 4, 70),
        row("2025-06-21", 4, 70, "Luxury"),
      ]),
    );
    const p = padroesPatio(ds);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({
      category: "Midsize Suv",
      mes: 5,
      anos: ["2024", "2025"],
      datas: 2,
    });
    expect(totalPatio(ds).datas).toBe(2);
  });

  it("diária média ignora diárias sem preço", () => {
    expect(diariaMedia({ d: "2025-01-01", c: "X", f: 1, a: [1, 2], m: [0, 50] })).toBe(50);
    expect(diariaMedia({ d: "2025-01-01", c: "X", f: 1, a: [1] })).toBeNull();
  });
});
