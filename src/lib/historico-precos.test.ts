import { describe, expect, it } from "vitest";
import type { Snapshot } from "./competitiveness";
import { NOS, serieHistorico } from "./historico-precos";

const snap = (o: Partial<Snapshot>): Snapshot => ({
  competitor: "UP Rent a Car",
  category: "Midsize Suv",
  sourceCategory: "SUV MEDIUM",
  location: "MCO",
  collectedAt: "2026-11-10T09:00:00Z",
  pickupAt: "2027-01-10T10:00:00",
  returnAt: "2027-01-17T10:00:00",
  totalPrice: null,
  dailyPrice: 60,
  currency: "USD",
  available: true,
  equivalence: "equivalente",
  ...o,
});

describe("serieHistorico", () => {
  it("usa o modelo mais barato por retirada e a mediana das retiradas do dia", () => {
    const r = serieHistorico(
      [
        snap({ dailyPrice: 60 }),
        snap({ dailyPrice: 50, sourceCategory: "SUV OUTRO" }),
        snap({ dailyPrice: 70, pickupAt: "2027-01-11T10:00:00" }),
        snap({ dailyPrice: 90, pickupAt: "2027-01-12T10:00:00" }),
        snap({ dailyPrice: 10, category: "Luxury" }),
        snap({ dailyPrice: 5, equivalence: "nao_equivalente" }),
      ],
      [],
      { categoria: "Midsize Suv", moeda: "USD" },
    );
    expect(r.dias).toEqual(["2026-11-10"]);
    // retiradas: 50 (mais barato de 10/01), 70, 90 → mediana 70
    expect(r.series.get("UP Rent a Car")!.get("2026-11-10")).toBe(70);
  });

  it("variação pela mediana da primeira e da última semana; menos de 2 semanas não conta", () => {
    const dias = ["2026-11-10", "2026-11-12", "2026-11-25", "2026-12-08", "2026-12-10"];
    const precos = [60, 62, 64, 72, 74];
    const r = serieHistorico(
      dias.map((d, i) => snap({ collectedAt: `${d}T09:00:00Z`, dailyPrice: precos[i]! })),
      [],
      { categoria: "Midsize Suv", moeda: "USD" },
    );
    const v = r.variacao.find((x) => x.nome === "UP Rent a Car")!;
    expect(v.antes).toBe(61);
    expect(v.depois).toBe(73);
    expect(v.pct).toBeCloseTo((73 / 61 - 1) * 100);
    const curto = serieHistorico(
      [snap({}), snap({ collectedAt: "2026-11-15T09:00:00Z", dailyPrice: 80 })],
      [],
      { categoria: "Midsize Suv", moeda: "USD" },
    );
    expect(curto.variacao).toEqual([]);
  });

  it("nossa tarifa: prefere a cotação do site e a leitura mais recente do dia", () => {
    const r = serieHistorico(
      [],
      [
        {
          pickupDate: "2027-01-10",
          collectedAt: "2026-11-10T07:00:00Z",
          rate: 80,
          source: "site_cotacao",
        },
        {
          pickupDate: "2027-01-10",
          collectedAt: "2026-11-10T19:00:00Z",
          rate: 84,
          source: "site_cotacao",
        },
        { pickupDate: "2027-01-10", collectedAt: "2026-11-10T20:00:00Z", rate: 99, source: "hq" },
      ],
      { categoria: "Midsize Suv", moeda: "USD" },
    );
    expect(r.series.get(NOS)!.get("2026-11-10")).toBe(84);
  });
});
