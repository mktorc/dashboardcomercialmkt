import { describe, expect, it } from "vitest";
import { efeitoRegras, pisosSugeridos, sugerirAjustes } from "./ajustes-regras";
import type { LinhaCalibracao } from "./resultado-decisoes";
import type { PaceRow } from "./occupancy-pace";

const L = (grupo: "baixar" | "subir", faixa: string, n: number, ok: number): LinhaCalibracao => ({
  grupo,
  faixa,
  n,
  ok,
  variacaoMedia: null,
});

describe("sugestões de ajuste", () => {
  it("sem amostra, nada", () => {
    expect(
      sugerirAjustes([L("baixar", "8% a 12%", 5, 3), L("baixar", "13% ou mais", 5, 3)], {}),
    ).toEqual([]);
  });
  it("corte forte não rende mais que o médio: degrau forte desce 3", () => {
    const s = sugerirAjustes(
      [L("baixar", "8% a 12%", 25, 13), L("baixar", "13% ou mais", 23, 12)],
      {},
    );
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ campo: "baixarFortePct", de: 15, para: 12 });
  });
  it("corte forte rende bem mais: degrau médio sobe 2", () => {
    const s = sugerirAjustes(
      [L("baixar", "8% a 12%", 25, 8), L("baixar", "13% ou mais", 23, 18)],
      {},
    );
    expect(s[0]).toMatchObject({ campo: "baixarMedioPct", de: 10, para: 12 });
  });
  it("subir forte: sobe se mantém o ritmo, desce se espanta", () => {
    expect(sugerirAjustes([L("subir", "13% ou mais", 20, 17)], {})[0]).toMatchObject({ para: 18 });
    expect(sugerirAjustes([L("subir", "13% ou mais", 20, 8)], {})[0]).toMatchObject({ para: 12 });
  });
  it("ignorada não volta por 30 dias", () => {
    const c = [L("subir", "13% ou mais", 20, 17)];
    const chave = sugerirAjustes(c, {})[0]!.chave;
    expect(sugerirAjustes(c, {}, { [chave]: "2026-12-01" }, "2026-12-20")).toEqual([]);
    expect(sugerirAjustes(c, {}, { [chave]: "2026-12-01" }, "2027-01-05")).toHaveLength(1);
  });
});

describe("piso sugerido", () => {
  it("10º percentil das diárias das datas cheias, com 10+ datas", () => {
    const rows: PaceRow[] = Array.from({ length: 12 }, (_, i) => ({
      d: `2025-02-${String(i + 1).padStart(2, "0")}`,
      c: "SUV",
      f: 10,
      a: Array(9).fill(0),
      m: Array(9).fill(50 + i),
    }));
    rows.push({ d: "2025-03-01", c: "SUV", f: 10, a: [0], m: [10] }); // vazia: fora
    expect(pisosSugeridos(rows, "2026-12-11")).toEqual({ SUV: { valor: 51, datas: 12 } });
    expect(pisosSugeridos(rows.slice(0, 5), "2026-12-11")).toEqual({});
  });
});

describe("efeito das regras antes de salvar", () => {
  const d = (date: string, acao: string, min: number | null, janela = "agora") =>
    ({
      date,
      category: "SUV",
      acao,
      sugerido: min == null ? null : { min, max: min },
      captura: { janela },
    }) as unknown as Parameters<typeof efeitoRegras>[0][number];
  it("conta só as datas na janela e separa o que muda", () => {
    const antes = [
      d("1", "baixar", 60),
      d("2", "baixar", 60),
      d("3", "manter", null),
      d("4", "subir", 80),
      d("5", "baixar", 60, "cedo"),
    ];
    const depois = [
      d("1", "acao-comercial", null),
      d("2", "baixar", 55),
      d("3", "baixar", 60),
      d("4", "subir", 80.4),
      d("5", "manter", null, "cedo"),
    ];
    const e = efeitoRegras(antes, depois);
    expect([e.total, e.mudam]).toEqual([4, 3]);
    expect(Object.fromEntries(e.grupos.map((g) => [g.texto, g.n]))).toEqual({
      "deixam de baixar": 1,
      "baixam mais": 1,
      "passam a baixar": 1,
    });
    expect(efeitoRegras(antes, antes).mudam).toBe(0);
  });
});
