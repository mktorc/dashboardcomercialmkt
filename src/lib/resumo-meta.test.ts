import { describe, expect, it } from "vitest";
import { resumoMeta, serieAcumulada } from "./resumo-meta";

const base = {
  vendido: 54000,
  meta: 88000,
  from: "2026-12-01",
  to: "2026-12-14",
  hoje: "2026-12-14",
};
const limpo = (s: string | null) => s?.replace(/\u00a0/g, " ");

describe("resumoMeta", () => {
  it("mês em andamento: quanto falta e quanto por dia", () => {
    const r = resumoMeta(base);
    expect(limpo(r.titulo)).toBe("Faltam US$ 34.000 para a meta de dezembro");
    expect(limpo(r.detalhe)).toContain("US$ 2.000 por dia nos 17 dias que restam");
  });
  it("mês passado não promete dias restantes", () => {
    const r = resumoMeta({ ...base, from: "2026-11-01", to: "2026-11-30" });
    expect(limpo(r.titulo)).toBe("Faltaram US$ 34.000 para a meta de novembro");
    expect(r.detalhe).not.toContain("por dia");
  });
  it("meta batida", () =>
    expect(resumoMeta({ ...base, vendido: 90000 }).titulo).toBe("Meta de dezembro batida"));
  it("sem meta ou recorte no meio do mês: não compara", () => {
    expect(resumoMeta({ ...base, meta: 0 }).comparavel).toBe(false);
    expect(resumoMeta({ ...base, from: "2026-12-08" }).comparavel).toBe(false);
  });
});

it("acumula por dia, para em hoje e leva o esperado até o fim do mês", () => {
  const s = serieAcumulada(
    [{ dia: "01/12", Ana: 100, Beto: 50 }, { dia: "02/12" }, { dia: "03/12", Ana: 25 }],
    "2026-12-01",
    "2026-12-03",
    "2026-12-03",
    (d) => Number(d.slice(8)) * 10,
  );
  expect(s).toHaveLength(31);
  expect(s.slice(0, 4).map((d) => d.vendido)).toEqual([150, 150, 175, null]);
  expect(s[30]).toEqual({ dia: "31/12", vendido: null, esperado: 310 });
});
