import { unirCategorias } from "./occupancy-pace";
import { describe, expect, test } from "vitest";
import {
  alertasFalta,
  carrosParaMeta,
  cenarios,
  antecedencia,
  contaCenario,
  melhorMes,
  proximoCarro,
  decidir,
  diasEsgotados,
  resumoAno,
  distribuir,
  faturamentoComFrota,
  esgotado,
  reservaMedia,
  realizado,
  frotaAtual,
  historico,
  lerMes,
  projetar,
  retorno,
} from "./planejamento-frota";
import type { PaceRow } from "./occupancy-pace";

// Janeiro com 31 dias, 2 carros. `vendidos` carros rodando por dia (a), cada diária a `diaria`.
const jan = (ano: number, diaria: number, vendidos = 2, c = "SUV", f = 2): PaceRow[] =>
  Array.from({ length: 31 }, (_, i) => ({
    d: `${ano}-01-${String(i + 1).padStart(2, "0")}`,
    c,
    f,
    a: Array(vendidos).fill(1),
    m: Array(vendidos).fill(diaria),
  }));

const linear = { linear: true, precoPct: 0, elasticidade: 0 };
const ajustado = { linear: false, precoPct: 0, elasticidade: 0 };

describe("planejamento de frota", () => {
  const linhas = [...jan(2024, 50), ...jan(2025, 150), ...jan(2026, 100)];
  const h = historico(linhas, "retirada");
  const ref = cenarios(h, "SUV", "retirada", "2026-12-15");
  const pv = (d: number) => (d * 2 * 31) / 2;

  test("faturamento por veículo = receita do mês ÷ frota média", () => {
    const m = lerMes(h, "SUV", 2025, 1);
    expect(m.frota).toBe(2);
    expect(m.porVeiculo).toBe(pv(150));
    expect(m.ocupacao).toBe(1);
  });

  test("cenários mês a mês guardam valor e ano", () => {
    expect(ref.pior[0]).toEqual({ pv: pv(50), ano: 2024 });
    expect(ref.ultimo[0]).toEqual({ pv: pv(100), ano: 2026 });
    expect(ref.melhor[0]).toEqual({ pv: pv(150), ano: 2025 });
    expect(ref.pior[1]!.pv).toBeNull();
  });

  test("lotado = 90% da frota alugada", () => {
    const dia = (alugados: number, f: number) => ({
      d: "2026-01-01",
      c: "SUV",
      f,
      a: Array(alugados).fill(1),
    });
    expect(esgotado(dia(9, 10))).toBe(true);
    expect(esgotado(dia(8, 10))).toBe(false);
    expect(esgotado(dia(2, 3))).toBe(false);
    expect(esgotado(dia(3, 3))).toBe(true);
  });

  test("SUV Executive 7 e 8 lugares viram uma categoria: frota e diárias somadas no mesmo dia", () => {
    const p = unirCategorias({
      hoje: "2026-01-01",
      categorias: ["SUV Executive 7 Seats", "SUV Executive 8 Seats", "SUV"],
      linhas: [
        ...jan(2026, 100, 1, "SUV Executive 7 Seats", 2),
        ...jan(2026, 200, 2, "SUV Executive 8 Seats", 3),
      ],
    } as never);
    expect(p.categorias).toEqual(["SUV Executive", "SUV"]);
    expect(p.linhas).toHaveLength(31);
    expect(p.linhas[0]).toMatchObject({
      c: "SUV Executive",
      f: 5,
      a: [1, 1, 1],
      m: [100, 200, 200],
    });
  });

  test("reserva média do mês: ano fechado mais recente; mês aberto fica de fora", () => {
    const r = (pick: string, v: number, d: number) => ({
      created_at: "2024-01-01",
      pick_up_at: pick,
      car_category: "SUV",
      rack_rate: v,
      total_amount: v * 2,
      rental_days: d,
    });
    const m = reservaMedia(
      [
        r("2025-01-05", 100, 2),
        r("2026-01-05", 300, 3),
        r("2026-01-20", 500, 5),
        r("2026-12-02", 9, 1),
      ],
      "retirada",
      true,
      ["SUV"],
      "2026-12-16",
    );
    expect(m[0]).toEqual({ ano: 2026, ticket: 800, dias: 4 });
    expect(m[11]).toBeNull();
  });

  test("já garantido por retirada com total price: reservas retiradas no ano do plano", () => {
    const rs = [
      {
        created_at: "2026-11-01",
        pick_up_at: "2027-02-03",
        car_category: "SUV",
        rack_rate: 1,
        total_amount: 500,
      },
      {
        created_at: "2026-11-01",
        pick_up_at: "2026-12-03",
        car_category: "SUV",
        rack_rate: 1,
        total_amount: 900,
      },
    ];
    expect(realizado([], "retirada", rs, ["SUV"], true)[1]).toBe(500);
  });

  test("projeção com frota escolhida: 5 ou 10 carros em janeiro, linear; total price por retirada", () => {
    const cinco = faturamentoComFrota(h, "SUV", ref, 2, [5, ...Array(11).fill(2)], true);
    expect(cinco.pior[0]).toBe(pv(50) * 5);
    expect(faturamentoComFrota(h, "SUV", ref, 2, [10, ...Array(11).fill(2)], true).melhor[0]).toBe(
      pv(150) * 10,
    );
    expect(cinco.pior[1]).toBe(0);
    const ht = historico(
      linhas,
      "retirada",
      [
        {
          created_at: "2024-12-01",
          pick_up_at: "2025-01-10",
          car_category: "SUV",
          rack_rate: 1,
          total_amount: 620,
        },
      ],
      true,
    );
    expect(lerMes(ht, "SUV", 2025, 1).receita).toBe(620);
  });

  test("linear: carro a mais rende a média; mês de entrada depois de janeiro não conta janeiro", () => {
    expect(projetar(h, "SUV", ref, 2, { extra: 1, entrada: 1 }, linear).ano.pior).toBe(pv(50) * 3);
    expect(projetar(h, "SUV", ref, 2, { extra: 1, entrada: 2 }, linear).ano.pior).toBe(pv(50) * 2);
  });

  test("ajustado: esgotou todo dia → 1º carro cheio, 2º 80%; sem esgotar → nada", () => {
    expect(projetar(h, "SUV", ref, 2, { extra: 2, entrada: 1 }, ajustado).ano.pior).toBeCloseTo(
      pv(50) * 3.8,
    );
    const meio = historico(jan(2026, 100, 2, "SUV", 6), "retirada");
    const r2 = cenarios(meio, "SUV", "retirada", "2026-12-15");
    expect(projetar(meio, "SUV", r2, 2, { extra: 1, entrada: 1 }, ajustado).ano.ultimo).toBeCloseTo(
      projetar(meio, "SUV", r2, 2).ano.ultimo,
    );
  });

  test("preço com elasticidade", () => {
    const p = projetar(h, "SUV", ref, 2, undefined, {
      linear: true,
      precoPct: 10,
      elasticidade: -0.5,
    });
    expect(p.ano.pior).toBeCloseTo(pv(50) * 2 * 1.1 * 0.95);
  });

  test("retorno do carro", () => {
    const r = retorno(24000, { preco: 30000, revendaPct: 50, anosUso: 3, custoMes: 500 });
    expect(r.lucroAno).toBe(24000 - 6000 - 5000);
    expect(r.pagaEmMeses).toBe(10); // (30000 − 50%) ÷ 1500/mês
  });

  test("distribuir e meta escolhem a categoria que rende mais", () => {
    const l2 = [...linhas, ...jan(2026, 10, 2, "VAN")];
    const h2 = historico(l2, "retirada");
    const ctx = {
      h: h2,
      cats: ["SUV", "VAN"],
      refs: new Map(["SUV", "VAN"].map((c) => [c, cenarios(h2, c, "retirada", "2026-12-15")])),
      frota: new Map([
        ["SUV", 2],
        ["VAN", 2],
      ]),
      precos: new Map([
        ["SUV", 30000],
        ["VAN", 30000],
      ]),
    };
    expect(distribuir(ctx, linear, "pior", { n: 2 })).toEqual({ SUV: 2 });
    expect(distribuir(ctx, linear, "pior", { orcamento: 45000 })).toEqual({ SUV: 1 });
    expect(carrosParaMeta(ctx, linear, "pior", pv(50) * 2 + 1, {}, pv(50) * 2)?.porCat).toEqual({
      SUV: 1,
    });
  });

  test("alerta de falta de carro no futuro", () => {
    const a = alertasFalta(jan(2027, 100, 3), "2026-12-15");
    expect(a[0]).toMatchObject({ cat: "SUV", mes: "2027-01", faltam: 1 });
  });

  test("frota atual é a do dia de hoje", () => {
    expect(frotaAtual(linhas, "2026-01-03").get("SUV")).toBe(2);
  });
  test("veredito: pouco histórico, comprar e ponto de virada", () => {
    // Só janeiro: 3 meses no histórico → "novo", sem plano.
    const ctx = { h, cats: ["SUV"], refs: new Map([["SUV", ref]]), frota: new Map([["SUV", 2]]) };
    const caro = { preco: 30000, revendaPct: 50, anosUso: 3, custoMes: 100, desvalUsadoPct: 10 };
    expect(decidir(ctx, () => caro, linear, null)[0]).toMatchObject({
      veredito: "novo",
      carros: 0,
    });
    // 12 meses lotados: o próximo carro rende pv(50) por mês no pior ano.
    const ano = [2024, 2025, 2026].flatMap((a) =>
      Array.from({ length: 12 }, (_, m) =>
        Array.from({ length: 28 }, (_, d) => ({
          d: `${a}-${String(m + 1).padStart(2, "0")}-${String(d + 1).padStart(2, "0")}`,
          c: "SUV",
          f: 2,
          a: [1, 1],
          m: [50, 50],
        })),
      ).flat(),
    );
    const h2 = historico(ano, "retirada");
    const r2 = cenarios(h2, "SUV", "retirada", "2026-12-31");
    const d = decidir(
      { h: h2, cats: ["SUV"], refs: new Map([["SUV", r2]]), frota: new Map([["SUV", 2]]) },
      () => caro,
      linear,
      60000,
    )[0]!;
    expect(d.veredito).toBe("comprar");
    expect(d.carros).toBe(2); // orçamento de 60 mil = 2 carros de 30 mil
    // Virada: (faturamento/ano do carro − depreciação de 5 mil) ÷ 12.
    // Faturamento/carro do mês = diária × dias do mês (frota média conta o mês inteiro): 50 × 365 no ano.
    const fatAno = 50 * 365;
    expect(d.viradaPior).toBeCloseTo((fatAno - 5000) / 12);
  });
  test("resumo do ano e dias esgotados", () => {
    // Janeiro de 2025: 2 carros, os 2 rodando todo dia, diária 150.
    expect(diasEsgotados(h, "SUV", 2025, 1)).toBe(31);
    const r = resumoAno(h, "SUV", 2025);
    expect(r).toMatchObject({ frota: 2, ocupacao: 1, diaria: 150, meses: 1, esgotados: 31 });
    // Faturamento por carro: receita ÷ frota média dos 365 dias. Só janeiro com 2 carros = 0,17 carro no ano: sem referência.
    expect(r.porCarro).toBeNull();
  });
  test("melhor mês de entrada e antecedência", () => {
    // Só janeiro tem histórico: o carro a mais só rende em janeiro, então entrar em janeiro e pagar 12 meses de custo
    // compensa enquanto o ganho de janeiro passa do custo do ano; com custo alto, melhor não pôr (fica em dez, o menor custo).
    const ganhoJan = proximoCarro(h, "SUV", ref, 2, 0, ajustado, "pior");
    expect(melhorMes(h, "SUV", ref, 2, 1, ajustado, "pior", 0).mes).toBe(1);
    const caro = melhorMes(h, "SUV", ref, 2, 1, ajustado, "pior", ganhoJan);
    expect(caro.mes).toBe(12);
    expect(caro.valor).toBeCloseTo(-ganhoJan);
    const a = antecedencia(
      [
        ...Array.from({ length: 5 }, () => ({
          created_at: "2026-01-01T00:00:00Z",
          pick_up_at: "2026-03-02T00:00:00Z",
          car_category: "SUV",
        })),
        {
          created_at: "2026-01-01T00:00:00Z",
          pick_up_at: "2026-01-11T00:00:00Z",
          car_category: "SUV",
        },
      ],
      ["SUV"],
    ).get("SUV")!;
    expect(a.n).toBe(6);
    expect(a.mediana).toBe(60);
    expect(a.porMes[2]).toBe(60);
    expect(a.porMes[0]).toBeNull();
  });
  test("a conta do cenário bate com o próximo carro", () => {
    // Pior ano = 2024 (diária 50), frota de 2 carros sempre cheia: 31 dias esgotados × 50, limitado ao que um carro da frota fez.
    const c = contaCenario(h, "SUV", ref, "pior");
    expect(c.dias).toBe(31);
    expect(c.frota).toBe(pv(50));
    expect(c.ganho).toBe(Math.min(pv(50), 31 * 50));
    expect(c.ganho).toBeCloseTo(proximoCarro(h, "SUV", ref, 2, 0, ajustado, "pior"));
    expect(c.anos).toEqual([[2024, 1]]);
  });
  test("Luxury sem histórico usa a ocupação da SUV Executive × diária de referência", () => {
    // SUV Executive com 1 de 2 carros rodando em jan/2026 = 50% de ocupação.
    const hx = historico(jan(2026, 400, 1, "SUV Executive"), "retirada");
    const r = cenarios(hx, "Luxury", "retirada", "2026-12-15");
    expect(r.ultimo[0]).toEqual({ ano: 2026, pv: 0.5 * 290 * 31 });
    expect(r.ultimo[1]!.pv).toBeNull();
  });
});
