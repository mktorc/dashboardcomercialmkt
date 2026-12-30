import { describe, expect, it } from "vitest";
import {
  diariasDoDia,
  itensDaLeitura,
  juntarDiarias,
  juntarPlanos,
  lerDiarias,
  planejar,
  tarifasDaResposta,
  validarItens,
  type TarifaHq,
} from "./hq-precos";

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

describe("lerDiarias", () => {
  // Caso real da Mini Van 8 Seats: 96,76 até 20/02 e 89,47 de 21/02 em diante; a cotação do site é a média de 7 diárias.
  const dia = (n: number) => `2027-02-${n}`;
  const cal = (mudou: Record<number, number> = {}) =>
    Array.from({ length: 14 }, (_, i) => 15 + i).map((n) =>
      tarifa({ id: n, dia: dia(n), daily_rate: mudou[n] ?? (n <= 20 ? 96.76 : 89.47) }),
    );
  const itens = [
    { date: dia(15), tarifa: 95.72 },
    { date: dia(17), tarifa: 93.64 },
    { date: dia(20), tarifa: 90.51 },
  ];
  const lidoEm = (em: string) => new Map(itens.map((x) => [x.date, { em, dias: 7 }]));
  const log = [
    {
      at: "2026-12-30T19:03:01+00:00",
      applied: [15, 16, 21, 22, 23].map((n) => ({ date: dia(n), de: n <= 20 ? 96.76 : 89.47 })),
    },
  ];
  const depois = { 15: 91, 16: 90, 21: 85, 22: 85, 23: 84 };

  it("devolve a diária do dia mesmo com a média de 7 diárias mais baixa", () => {
    expect(lerDiarias(itens, cal(), 3, lidoEm("2026-12-30T10:00:00Z"), [])).toEqual(
      itens.map((x) => ({ date: x.date, hq: 96.76 })),
    );
  });
  it("não desconta de novo o que o botão já mudou; as outras datas do bloco seguem livres", () => {
    const r = lerDiarias(itens, cal(depois), 3, lidoEm("2026-12-30T10:00:00Z"), log);
    expect(r[0]).toMatchObject({ hq: 91, trava: expect.stringContaining("já mudou") });
    expect(r.slice(1)).toEqual([
      { date: dia(17), hq: 96.76 },
      { date: dia(20), hq: 96.76 },
    ]);
  });
  it("libera depois que o site é lido de novo", () => {
    const [r] = lerDiarias(
      [{ date: dia(15), tarifa: 93.33 }],
      cal(depois),
      3,
      lidoEm("2026-12-31T10:00:00Z"),
      log,
    );
    expect(r).toEqual({ date: dia(15), hq: 91 });
  });
  it("trava mudança direta em poucos dias e tela com a tarifa velha depois de o site ser relido", () => {
    const em = "2026-12-30T10:00:00Z";
    const direto = cal({ 17: 92, 18: 92, 19: 92, 20: 92 });
    expect(lerDiarias(itens, direto, 3, lidoEm(em), []).every((x) => x.trava)).toBe(true);
    const velha = lerDiarias(itens, cal(depois), 3, lidoEm("2026-12-31T10:00:00Z"), log);
    expect(velha.every((x) => x.trava)).toBe(true);
  });
  it("trava mudança feita direto no HQ, data sem leitura e data sem tarifa", () => {
    const direto = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [15 + i, 85]));
    expect(
      lerDiarias(itens, cal(direto), 3, lidoEm("2026-12-30T10:00:00Z"), [])[0]!.trava,
    ).toContain("mudou no HQ");
    expect(lerDiarias(itens, cal(), 3, new Map(), [])[0]!.trava).toContain("sem leitura");
    expect(lerDiarias(itens, [], 3, lidoEm("2026-12-30T10:00:00Z"), [])[0]).toMatchObject({
      hq: null,
      motivo: expect.stringContaining("sem tarifa"),
    });
  });
});

describe("diariasDoDia", () => {
  const base = tarifa({
    daily_rate: "89.4700000",
    season: { id: 6, date_start: "2023-05-01", date_end: "2023-06-05", calendar_group_id: null },
  });
  const jan = {
    id: 33,
    date_start: "2027-01-06T00:00:00.000000Z",
    date_end: "2027-01-31T00:00:00.000000Z",
    multiplier: { "3": "1.25" },
  };
  const feb = tarifa({ dia: "2027-02-01", daily_rate: "96.7600000" });
  const datas = ["2027-01-28", "2027-01-31", "2027-02-01"];
  it("temporada = base × fator (também no último dia); calendário = a diária do dia", () => {
    expect(diariasDoDia(datas, [base, feb], [jan], 3).map((x) => x.hq)).toEqual([
      111.84, 111.84, 96.76,
    ]);
  });
  it("sem temporada, com duas ou sem fator: não inventa", () => {
    const sem = { ...jan, multiplier: { "3": "" } };
    for (const t of [[], [jan, jan], [sem]])
      expect(diariasDoDia(["2027-01-28"], [base], t, 3)[0]!.hq).toBeNull();
  });
});

describe("categoria com duas classes no HQ (SUV Executive)", () => {
  const d = "2027-02-09";
  it("diária: igual nas duas vale; diferente ou com trava em uma, fica de fora", () => {
    const a = [{ date: d, hq: 130 }];
    expect(juntarDiarias([a, a])).toEqual(a);
    expect(juntarDiarias([a, [{ date: d, hq: 120 }]])[0]).toMatchObject({
      hq: null,
      motivo: expect.stringContaining("diferentes"),
    });
    expect(juntarDiarias([a, [{ date: d, hq: 130, trava: "x" }]])[0]!.trava).toBe("x");
  });
  it("plano: muda as duas classes ou nenhuma", () => {
    const item = [{ date: d, atual: 62.32, novo: 53 }];
    const t8 = tarifa({ id: 8, vehicle_class_id: 8 });
    const t9 = tarifa({ id: 9, vehicle_class_id: 9 });
    const [ok] = juntarPlanos([planejar(item, [t8, t9], 8), planejar(item, [t8, t9], 9)]);
    expect(ok!.ok && ok!.passos.map((p) => p.rateId)).toEqual([8, 9]);
    expect(juntarPlanos([planejar(item, [t8], 8), planejar(item, [t8], 9)])[0]!.ok).toBe(false);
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

describe("itensDaLeitura: o que a confirmação mostra", () => {
  const lidas = [
    { date: "2027-02-10", hq: 100 },
    { date: "2027-02-11", hq: 80, trava: "já mudou" },
    { date: "2027-02-12", hq: null, motivo: "sem tarifa" },
  ];
  const pct = new Map([
    ["2027-02-10", -10],
    ["2027-02-11", -10],
    ["2027-02-12", -10],
  ]);
  it("aplica o % (e o ajuste do padrão) na diária do HQ; trava e motivo ficam de fora", () => {
    expect(itensDaLeitura(lidas, pct)).toEqual({
      itens: [{ date: "2027-02-10", atual: 100, novo: 90 }],
      fora: [
        { date: "2027-02-11", motivo: "já mudou" },
        { date: "2027-02-12", motivo: "sem tarifa" },
      ],
    });
    expect(itensDaLeitura(lidas, pct, 1.1).itens[0]!.novo).toBe(99);
  });
  it("preço digitado passa pela trava; sem preço, nada", () => {
    expect(itensDaLeitura(lidas, pct, 1, { preco: 95 }).itens.map((x) => x.novo)).toEqual([95, 95]);
    expect(itensDaLeitura(lidas, pct, 1, { preco: null }).itens).toEqual([]);
  });
});
