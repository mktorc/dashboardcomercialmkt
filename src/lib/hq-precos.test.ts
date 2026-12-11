import { describe, expect, it } from "vitest";
import { planejar, tarifasDaResposta, validarItens, type TarifaHq } from "./hq-precos";

// Formato real de GET /car-rental/rates?include_rate_calendar=1 (Midsize Sedan = classe 3, 09/02/2027 = season 60).
const tarifa = (o: Partial<TarifaHq> & { dia?: string } = {}): TarifaHq => ({
  id: 1689,
  season_id: 60,
  vehicle_class_id: 3,
  rate_type_id: null,
  daily_rate: "62.3200000",
  locations: null,
  tour_operators: null,
  season: {
    id: 60,
    date_start: `${o.dia ?? "2027-02-09"}T00:00:00.000000Z`,
    date_end: `${o.dia ?? "2027-02-09"}T00:00:00.000000Z`,
    calendar_group_id: 1,
  },
  ...o,
});

describe("validarItens", () => {
  it("arredonda centavos e recusa data passada, repetida ou valor inválido", () => {
    expect(
      validarItens([{ date: "2027-02-09", atual: 62.32, novo: 53.004 }], "2026-12-11"),
    ).toEqual([{ date: "2027-02-09", atual: 62.32, novo: 53 }]);
    expect(() => validarItens([], "2026-12-11")).toThrow();
    expect(() => validarItens([{ date: "2026-12-10", atual: 1, novo: 1 }], "2026-12-11")).toThrow(
      "já passou",
    );
    const d = { date: "2027-02-09", atual: 62, novo: 53 };
    expect(() => validarItens([d, d], "2026-12-11")).toThrow("repetida");
    expect(() =>
      validarItens([{ date: "2027-02-09", atual: 62, novo: 0 }], "2026-12-11"),
    ).toThrow();
  });
});

describe("planejar", () => {
  const item = { date: "2027-02-09", atual: 62.32, novo: 53 };
  it("acha a tarifa do dia e da categoria no calendário", () => {
    expect(planejar([item], [tarifa()], 3)).toEqual([
      { date: "2027-02-09", ok: true, rateId: 1689, seasonId: 60, hqAtual: 62.32, novo: 53 },
    ]);
  });
  it("ignora outra categoria, tipo de tarifa e temporada que não é dia do calendário", () => {
    const outras = [
      tarifa({ vehicle_class_id: 4 }),
      tarifa({ rate_type_id: 2 }),
      tarifa({
        season: {
          id: 51,
          date_start: "2027-02-01T00:00:00Z",
          date_end: "2027-02-28T00:00:00Z",
          calendar_group_id: null,
        },
      }),
    ];
    const [p] = planejar([item], outras, 3);
    expect(p!.ok).toBe(false);
  });
  it("não mexe se a tarifa do HQ não é a que o painel mostrou", () => {
    const [p] = planejar([item], [tarifa({ daily_rate: "70.0000000" })], 3);
    expect(p).toMatchObject({ ok: false });
    expect(!p!.ok && p!.motivo).toContain("US$ 70.00");
  });
  it("trava mudança acima de 30%, valor igual, duas tarifas no dia e tarifa com local", () => {
    expect(planejar([{ ...item, novo: 40 }], [tarifa()], 3)[0]!.ok).toBe(false);
    expect(planejar([{ ...item, novo: 62.32 }], [tarifa()], 3)[0]!.ok).toBe(false);
    expect(planejar([item], [tarifa(), tarifa({ id: 9 })], 3)[0]!.ok).toBe(false);
    expect(planejar([item], [tarifa({ locations: [1] })], 3)[0]!.ok).toBe(false);
  });
  it("cada data com o seu resultado", () => {
    const r = planejar(
      [item, { date: "2027-02-10", atual: 62.32, novo: 53 }],
      [tarifa(), tarifa({ id: 1700, season_id: 61, dia: "2027-02-10" })],
      3,
    );
    expect(r.map((x) => x.ok)).toEqual([true, true]);
    expect(r[1]).toMatchObject({ rateId: 1700, seasonId: 61 });
  });
});

describe("tarifasDaResposta", () => {
  it("aceita lista direta, data e data.data", () => {
    expect(tarifasDaResposta([tarifa()])).toHaveLength(1);
    expect(tarifasDaResposta({ data: [tarifa()] })).toHaveLength(1);
    expect(tarifasDaResposta({ data: { data: [tarifa()] } })).toHaveLength(1);
    expect(tarifasDaResposta({ success: false })).toEqual([]);
  });
});
