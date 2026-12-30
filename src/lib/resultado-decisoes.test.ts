import { describe, expect, it } from "vitest";
import {
  avaliar,
  calibrar,
  type Avaliacao,
  montarSugestoes,
  precoDepois,
  resumir,
  type ContextoAvaliacao,
  type LeituraTarifa,
  type LinhaRegistro,
  type Sugestao,
} from "./resultado-decisoes";

const reg = (o: Partial<LinhaRegistro>): LinhaRegistro => ({
  snapshot_date: "2026-12-01",
  pickup_date: "2027-01-10",
  category: "Midsize Suv",
  action_group: "baixar",
  current_rate: 100,
  rate_source: "site_cotacao",
  rate_collected_at: "2026-12-01T09:00:00Z",
  ...o,
});
const sug = (o: Partial<Sugestao>): Sugestao => ({
  snapshotDate: "2026-12-01",
  pickupDate: "2027-01-10",
  category: "Midsize Suv",
  grupo: "baixar",
  tarifa: 100,
  fonteTarifa: "site_cotacao",
  tarifaEm: "2026-12-01T09:00:00Z",
  clique: null,
  ...o,
});
const leitura = (o: Partial<LeituraTarifa>): LeituraTarifa => ({
  pickupDate: "2027-01-10",
  category: "Midsize Suv",
  rate: 90,
  source: "site_cotacao",
  collectedAt: "2026-12-05T12:00:00Z",
  ...o,
});
const ctx = (o: Partial<ContextoAvaliacao> = {}): ContextoAvaliacao => ({
  hoje: "2026-12-10",
  gapEm: (_d, _c, base) => (base === "2026-12-01" ? -15 : -8),
  refEm: () => "728",
  historico: [leitura({})],
  ...o,
});

describe("montarSugestoes", () => {
  it("conta a mesma data × categoria × ação uma vez só, a partir da primeira sugestão", () => {
    const s = montarSugestoes(
      [
        reg({ snapshot_date: "2026-12-03", current_rate: 95 }),
        reg({ snapshot_date: "2026-12-01" }),
        reg({ snapshot_date: "2026-12-02", action_group: "subir" }),
      ],
      [],
    );
    expect(s).toHaveLength(2);
    const b = s.find((x) => x.grupo === "baixar")!;
    expect(b.snapshotDate).toBe("2026-12-01");
    expect(b.tarifa).toBe(100);
  });

  it("anexa o clique à sugestão registrada e abre o bloco de datas do clique", () => {
    const s = montarSugestoes(
      [reg({})],
      [
        {
          decided_at: "2026-12-01T15:00:00Z",
          pickup_date_start: "2027-01-10",
          pickup_date_end: "2027-01-11",
          category: "Midsize Suv",
          recommended_action: "baixar",
          decision: "aceitou",
          current_rate: 100,
        },
      ],
    );
    expect(s).toHaveLength(2);
    expect(s.find((x) => x.pickupDate === "2027-01-10")!.clique).toBe("aceitou");
    const novo = s.find((x) => x.pickupDate === "2027-01-11")!;
    expect(novo.snapshotDate).toBe("2026-12-01");
    expect(novo.fonteTarifa).toBeNull();
  });
});

describe("precoDepois", () => {
  it("HQ (só grava quando muda): conta a mudança do próprio dia; sem linha nova, a tarifa é a mesma", () => {
    const s = sug({ fonteTarifa: "hq_temporada", tarifa: 138 });
    const mesmoDia = leitura({
      rate: 120,
      source: "hq_rate_calendar",
      collectedAt: `${s.snapshotDate}T20:00:00Z`,
    });
    expect(precoDepois([mesmoDia], s, "2026-12-10")).toBe(120);
    expect(precoDepois([leitura({ rate: 99 })], s, "2026-12-10")).toBe(138);
    expect(precoDepois([], s, s.snapshotDate)).toBeNull();
  });
  it("só aceita leitura da mesma fonte, depois da sugestão e até a retirada", () => {
    const h = [
      leitura({ rate: 80, source: "hq", collectedAt: "2026-12-08T00:00:00Z" }),
      leitura({ rate: 99, collectedAt: "2026-12-01T09:00:00Z" }),
      leitura({ rate: 92, collectedAt: "2026-12-04T09:00:00Z" }),
      leitura({ rate: 91, collectedAt: "2026-12-06T09:00:00Z" }),
    ];
    expect(precoDepois(h, sug({}), "2026-12-10")).toBe(91);
    expect(precoDepois(h, sug({}), "2026-12-05")).toBe(92);
    expect(
      precoDepois([leitura({ collectedAt: "2026-12-01T20:00:00Z" })], sug({}), "2026-12-10"),
    ).toBeNull();
  });
});

describe("avaliar", () => {
  it("aguarda 7 dias (ou a retirada) antes de avaliar", () => {
    const a = avaliar(sug({}), ctx({ hoje: "2026-12-05" }));
    expect(a.status).toBe("aguardando");
    expect(a.liberaEm).toBe("2026-12-08");
    const perto = avaliar(
      sug({ pickupDate: "2026-12-04" }),
      ctx({ hoje: "2026-12-03", historico: [] }),
    );
    expect(perto.liberaEm).toBe("2026-12-04");
  });

  it("baixar seguido pelo preço que fechou o gap", () => {
    const a = avaliar(sug({}), ctx());
    expect(a.status).toBe("avaliada");
    expect(a.seguida).toBe("sim");
    expect(a.comoSabe).toBe("preco");
    expect(a.movPct).toBeCloseTo(-10);
    expect(a.variacao).toBe(7);
    expect(a.resultado).toBe("fechou");
  });

  it("preço parado = não seguida, mesmo com clique de aceite (o preço manda)", () => {
    const a = avaliar(sug({ clique: "aceitou" }), ctx({ historico: [leitura({ rate: 99.5 })] }));
    expect(a.seguida).toBe("nao");
    expect(a.comoSabe).toBe("preco");
  });

  it("sem leitura de preço usa o clique; sem clique fica sem leitura", () => {
    expect(avaliar(sug({ clique: "ajustou" }), ctx({ historico: [] })).seguida).toBe("sim");
    expect(avaliar(sug({ clique: "ignorou" }), ctx({ historico: [] })).seguida).toBe("nao");
    expect(avaliar(sug({}), ctx({ historico: [] })).seguida).toBe("sem-leitura");
  });

  it("revisar canais só sabe pelo clique", () => {
    const a = avaliar(sug({ grupo: "acao-comercial" }), ctx());
    expect(a.seguida).toBe("sem-leitura");
    expect(avaliar(sug({ grupo: "acao-comercial", clique: "aceitou" }), ctx()).seguida).toBe("sim");
  });

  it("subir: manteve o ritmo se o gap não caiu mais que 3 p.p.", () => {
    const sobe = (antes: number, depois: number) =>
      avaliar(
        sug({ grupo: "subir" }),
        ctx({
          gapEm: (_d, _c, b) => (b === "2026-12-01" ? antes : depois),
          historico: [leitura({ rate: 110 })],
        }),
      );
    expect(sobe(8, 6).resultado).toBe("manteve");
    expect(sobe(8, 2).resultado).toBe("perdeu-ritmo");
    expect(sobe(8, 6).seguida).toBe("sim");
  });

  it("não avalia se o ano de referência mudou entre as duas leituras", () => {
    const a = avaliar(sug({}), ctx({ refEm: (_d, _c, b) => (b === "2026-12-01" ? "364" : "728") }));
    expect(a.status).toBe("referencia-mudou");
    expect(a.resultado).toBeNull();
  });
});

describe("leitura de antes e fonte", () => {
  it("tarifa do dia da sugestão lida há mais de 2 dias não serve de antes: vale só o clique", () => {
    const velha = sug({ tarifaEm: "2026-11-25T09:00:00Z" });
    expect(avaliar(velha, ctx()).seguida).toBe("sem-leitura");
    expect(avaliar({ ...velha, clique: "aceitou" }, ctx()).comoSabe).toBe("clique");
  });
  it("sem fonte conhecida (clique), prefere a cotação do site ao calendário do HQ", () => {
    const h = [
      leitura({ rate: 80, source: "hq", collectedAt: "2026-12-08T00:00:00Z" }),
      leitura({ rate: 92, collectedAt: "2026-12-04T09:00:00Z" }),
    ];
    expect(precoDepois(h, sug({ fonteTarifa: null }), "2026-12-10")).toBe(92);
    expect(precoDepois([h[0]!], sug({ fonteTarifa: null }), "2026-12-10")).toBe(80);
  });
});

describe("resumir", () => {
  it("separa seguidas, não seguidas, sem leitura e aguardando", () => {
    const c = ctx();
    const avs = [
      avaliar(sug({}), c),
      avaliar(sug({ pickupDate: "2027-01-11" }), {
        ...c,
        historico: [leitura({ pickupDate: "2027-01-11", rate: 100 })],
      }),
      avaliar(sug({ pickupDate: "2027-01-12" }), { ...c, historico: [] }),
      avaliar(sug({ pickupDate: "2027-01-13", snapshotDate: "2026-12-08" }), c),
    ];
    const b = resumir(avs).find((r) => r.grupo === "baixar")!;
    expect(b.seguidas).toEqual({ n: 1, ok: 1, variacaoMedia: 7 });
    expect(b.naoSeguidas.n).toBe(1);
    expect(b.semLeitura).toBe(1);
    expect(b.aguardando).toBe(1);
  });
});

describe("calibração do passo", () => {
  it("separa as seguidas por tamanho da mudança aplicada", () => {
    const av = (grupo: "baixar" | "subir", movPct: number, variacao: number) =>
      ({
        s: { grupo } as Avaliacao["s"],
        status: "avaliada",
        seguida: "sim",
        movPct,
        variacao,
        resultado: variacao >= 3 ? "fechou" : "nao-fechou",
      }) as Avaliacao;
    const c = calibrar([
      av("baixar", -5, 1),
      av("baixar", -10, 4),
      av("baixar", -15, 6),
      av("subir", 9, 0),
    ]);
    const b = c.filter((l) => l.grupo === "baixar");
    expect(b.map((l) => l.n)).toEqual([1, 1, 1]);
    expect(b.map((l) => l.ok)).toEqual([0, 1, 1]);
    expect(c.find((l) => l.grupo === "subir" && l.faixa === "8% a 12%")!.n).toBe(1);
  });
});
