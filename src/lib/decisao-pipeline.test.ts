import { describe, expect, it } from "vitest";
import { addDays, buildModel, type PacePayload, type PaceRow } from "./occupancy-pace";
import { criarDecisor } from "./decisao-pipeline";
import { DEFAULT_CRIT, NO_PRICE, priorityRows, type PriceCtx } from "./prioridades";

const BASE = "2026-11-06";
const CAT = "SUV";
const linha = (d: string, vendidas: number): PaceRow => ({
  d,
  c: CAT,
  f: 10,
  a: Array(vendidas).fill(60),
});

function modelo(ruins: string[]) {
  const linhas: PaceRow[] = [];
  const cal: PacePayload["cal"] = {};
  for (const ano of [2024, 2025])
    for (let i = 0; i < 40; i++) {
      const d = addDays(`${ano}-12-05`, i);
      linhas.push(linha(d, 7));
      cal[d] = ["Alta", null, null];
    }
  for (let i = 0; i < 40; i++) {
    const d = addDays("2026-12-05", i);
    linhas.push(linha(d, ruins.includes(d) ? 2 : 7));
    cal[d] = ["Alta", null, null];
  }
  const payload: PacePayload = {
    versao: 2,
    gerado_em: "",
    hoje: BASE,
    de: "2024-01-01",
    ate: "2027-05-01",
    categorias: [CAT],
    params: { n_evento: 2, n_dow: 3, n_saz: 5, estatistica: "media" },
    cal,
    linhas,
  };
  return buildModel(payload);
}

const preco: PriceCtx = {
  ...NO_PRICE,
  level: "muito-acima",
  pct: 25,
  n: 4,
  median: 80,
  min: 75,
  max: 90,
  reliable: true,
  partial: false,
  ourRate: 100,
  currency: "USD",
  lastCollectedAt: "2026-11-06T10:00:00Z",
};

function decisao(ruins: string[], alvo = "2026-12-25") {
  const model = modelo(ruins);
  const decide = criarDecisor({
    model,
    base: BASE,
    priceOf: () => preco,
    now: "2026-11-06T12:00:00Z",
    prevPorMes: new Map(),
    pickupPorCatMes: new Map(),
  });
  // Só a data-alvo passa pelo filtro: as vizinhas vêm do modelo, fora do recorte.
  const [r] = priorityRows(
    model,
    BASE,
    { from: alvo, to: alvo, category: CAT, minLead: 0, maxLead: 999 },
    DEFAULT_CRIT,
  );
  return decide(r!);
}

describe("vizinhança na ação (criarDecisor)", () => {
  it("dia ruim isolado: Manter, com as vizinhas lidas no modelo mesmo fora do recorte", () => {
    const d = decisao(["2026-12-25"])!;
    expect(d.occ).toBe("abaixo");
    expect(d.viz).toMatchObject({ raio: 2, n: 4, abaixo: 0, ruim: false });
    expect(d.acao).toBe("manter");
    expect(d.isolado).toBe(true);
    expect(d.manterMotivo).toContain("dia isolado");
    expect(d.sugerido).toBeNull();
  });
  it("janela toda abaixo: Baixar", () => {
    const d = decisao(["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"])!;
    expect(d.viz).toMatchObject({ n: 4, abaixo: 4, ruim: true });
    expect(d.acao.startsWith("baixar")).toBe(true);
    expect(d.isolado).toBe(false);
  });
  it("3 de 4 vizinhas abaixo (75%) já é janela ruim; 2 de 4 não", () => {
    expect(decisao(["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"])!.isolado).toBe(false);
    expect(decisao(["2026-12-24", "2026-12-25", "2026-12-26"])!.isolado).toBe(true);
  });
});
