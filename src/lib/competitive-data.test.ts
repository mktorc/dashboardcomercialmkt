import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { carregarNossas } from "./competitive-data";

const ha = (dias: number) => new Date(Date.now() - dias * 86400000).toISOString();
const linha = (source: string, daily_rate: number, dias: number, pickup_date = "2027-01-29") => ({
  pickup_date,
  category: "Midsize Suv",
  daily_rate,
  currency: "USD",
  source,
  season: null,
  collected_at: ha(dias),
});
/** Banco falso: devolve as linhas do mais novo para o mais antigo, numa página só. */
const banco = (linhas: ReturnType<typeof linha>[]) => {
  const data = [...linhas].sort((a, b) => b.collected_at.localeCompare(a.collected_at));
  const q = {
    select: () => q,
    or: () => q,
    order: () => q,
    range: (de: number) => Promise.resolve({ data: de ? [] : data, error: null }),
  };
  return { from: () => q } as unknown as SupabaseClient;
};

describe("carregarNossas: a tarifa é a diária do dia no HQ", () => {
  it("HQ vale mesmo com cotação do site mais nova; sem HQ, a cotação", async () => {
    const r = await carregarNossas(
      banco([
        linha("site_cotacao", 128, 0),
        linha("hq_temporada", 138, 3),
        linha("site_cotacao", 90, 0, "2027-01-30"),
      ]),
    );
    r.sort((a, b) => a.pickupDate.localeCompare(b.pickupDate));
    expect(r.map((x) => [x.pickupDate, x.dailyRate, x.source])).toEqual([
      ["2027-01-29", 138, "hq_temporada"],
      ["2027-01-30", 90, "site_cotacao"],
    ]);
    // A linha do HQ guarda quando mudou, não quando foi lida: não vira aviso de tarifa velha.
    expect(r[0]!.collectedAt).toBeUndefined();
  });
  it("mudança recente: pela fonte do HQ; recém-gravada, pela cotação do site", async () => {
    const [cal] = await carregarNossas(
      banco([linha("hq_rate_calendar", 100, 40), linha("hq_rate_calendar", 90, 1)]),
    );
    expect(cal!.mudancaPct).toBeCloseTo(-10);
    const [temp] = await carregarNossas(
      banco([
        linha("hq_temporada", 138, 0),
        linha("site_cotacao", 100, 10),
        linha("site_cotacao", 80, 1),
      ]),
    );
    expect(temp!.mudancaPct).toBeCloseTo(-20);
    // Semana toda em 60 no HQ e o site ainda com os 70 antigos: a mudança já conta.
    const semana = await carregarNossas(
      banco([
        ...[29, 30, 31].map((d) => linha("hq_temporada", 60, 0, `2027-01-${d}`)),
        ...[1, 2, 3, 4].map((d) => linha("hq_rate_calendar", 60, 0, `2027-02-0${d}`)),
        linha("site_cotacao", 70, 10),
      ]),
    );
    expect(semana.find((x) => x.pickupDate === "2027-01-29")!.mudancaPct).toBeCloseTo(-14.3, 1);
  });
});
