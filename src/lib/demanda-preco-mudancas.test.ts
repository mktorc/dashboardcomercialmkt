import { describe, expect, it } from "vitest";
import { desdeQuando, juntarMudancas, type ReservaRow } from "./demanda-preco";

const r = (id: string, total: number, webhook_at: string | null = null) =>
  ({ reservation_id: id, total_amount: total, webhook_at }) as ReservaRow;

describe("Demanda & Preço: só as reservas que mudaram", () => {
  it("troca a mudada no lugar, acrescenta a nova e não duplica", () => {
    const base = [r("1", 10), r("2", 20), r("3", 30)];
    const j = juntarMudancas(base, [r("2", 25), r("4", 40)]);
    expect(j.map((x) => [x.reservation_id, x.total_amount])).toEqual([
      ["1", 10],
      ["2", 25],
      ["3", 30],
      ["4", 40],
    ]);
    expect(juntarMudancas(base, [])).toEqual(base);
  });
  it("busca a partir de 5 min antes da última mudança da base", () => {
    expect(
      desdeQuando([
        r("1", 1),
        r("2", 1, "2026-12-14T18:10:00+00:00"),
        r("3", 1, "2026-12-14T17:00:00+00:00"),
      ]),
    ).toBe("2026-12-14T18:05:00.000Z");
    expect(desdeQuando([r("1", 1)])).toBe("1970-01-01T00:00:00.000Z");
  });
});
