import { describe, expect, it } from "vitest";
import type { Bloco } from "./decisao";
import {
  CONFIG_PADRAO,
  ajustarBloco,
  construirPerfil,
  decisaoDoBloco,
  lerPadrao,
  ordenarPorPadrao,
  registrosInferidos,
  tipoChave,
  type DecisaoFeita,
  type DecisaoRegistrada,
} from "./padrao-aceite";
import type { Avaliacao } from "./resultado-decisoes";

const AGORA = new Date("2026-11-22T12:00:00Z");
const reg = (p: Partial<DecisaoRegistrada> = {}): DecisaoRegistrada => ({
  decided_at: "2026-11-20T12:00:00Z",
  recommended_action: "baixar",
  occ_signal: "abaixo",
  market_signal: "acima",
  signals: { janela: "agora" },
  decision: "aceitou",
  applied_price: null,
  suggested_min: 70,
  suggested_max: 80,
  ...p,
});
const bloco = (p: { key: string; acao?: string; occ?: string; merc?: string; janela?: string }) =>
  ({
    key: p.key,
    acao: p.acao ?? "baixar",
    janela: p.janela ?? "agora",
    sugMin: 70,
    sugMax: 80,
    prioridade: 100,
    itens: [{ lead: 30, occ: p.occ ?? "abaixo", sinalMerc: p.merc ?? "acima" }],
  }) as unknown as Bloco;
const T = { grupo: "baixar" as const, janela: "agora", occ: "abaixo", merc: "acima" };

describe("padrão de aceite", () => {
  it("sem decisões suficientes não influencia", () => {
    const p = construirPerfil([reg(), reg()], CONFIG_PADRAO, AGORA);
    expect(lerPadrao(p, T)).toBeNull();
  });
  it("tipo sempre aceito sobe; sempre ignorado desce e é marcado", () => {
    const regs = [
      ...Array.from({ length: 6 }, () => reg()),
      ...Array.from({ length: 6 }, () =>
        reg({
          recommended_action: "subir",
          occ_signal: "acima",
          market_signal: "abaixo",
          decision: "ignorou",
        }),
      ),
    ];
    const p = construirPerfil(regs, CONFIG_PADRAO, AGORA);
    expect(lerPadrao(p, T)!.tendencia).toBe("aceita");
    const sub = lerPadrao(p, { grupo: "subir", janela: "agora", occ: "acima", merc: "abaixo" })!;
    expect(sub.tendencia).toBe("ignora");
    expect(sub.texto).toMatch(/não mexer/);
    const ord = ordenarPorPadrao(
      [bloco({ key: "s", acao: "subir", occ: "acima", merc: "abaixo" }), bloco({ key: "b" })],
      p,
    );
    expect(ord.map((b) => b.key)).toEqual(["b", "s"]);
  });
  it("usa ação + janela quando o tipo exato tem poucas decisões", () => {
    const regs = Array.from({ length: 6 }, (_, i) =>
      reg({ occ_signal: i % 2 ? "dentro" : "abaixo" }),
    );
    const l = lerPadrao(construirPerfil(regs, CONFIG_PADRAO, AGORA), { ...T, occ: "acima" })!;
    expect(l.exato).toBe(false);
  });
  it("decisões antigas pesam menos e zerar ignora as anteriores", () => {
    const velhas = Array.from({ length: 6 }, () => reg({ decided_at: "2025-11-22T12:00:00Z" }));
    expect(lerPadrao(construirPerfil(velhas, CONFIG_PADRAO, AGORA), T)).toBeNull();
    const regs = Array.from({ length: 6 }, () => reg());
    const p = construirPerfil(regs, { ...CONFIG_PADRAO, zeradoEm: "2026-11-21T00:00:00Z" }, AGORA);
    expect(p.total).toBe(0);
  });
  it("tipo desligado não aprende", () => {
    const regs = Array.from({ length: 6 }, () => reg());
    const p = construirPerfil(regs, { ...CONFIG_PADRAO, desligados: [tipoChave(T)] }, AGORA);
    expect(lerPadrao(p, T)).toBeNull();
  });
  it("aprende o preço: sempre 10% abaixo do sugerido em Baixar", () => {
    const regs = Array.from({ length: 6 }, () => reg({ decision: "ajustou", applied_price: 72 }));
    const { bloco: b, ajuste } = ajustarBloco(
      bloco({ key: "x" }),
      construirPerfil(regs, CONFIG_PADRAO, AGORA),
    );
    expect(ajuste!.razao).toBeCloseTo(0.9);
    expect([b.sugMin, b.sugMax]).toEqual([63, 72]);
  });
  it("ajuste de preço respeita o teto e pode ser desligado", () => {
    const regs = Array.from({ length: 6 }, () => reg({ decision: "ajustou", applied_price: 20 }));
    const p = construirPerfil(regs, CONFIG_PADRAO, AGORA);
    expect(ajustarBloco(bloco({ key: "x" }), p).ajuste!.razao).toBe(0.75);
    const off = construirPerfil(regs, { ...CONFIG_PADRAO, ajustarPreco: false }, AGORA);
    expect(ajustarBloco(bloco({ key: "x" }), off).ajuste).toBeNull();
  });
});

describe("registrosInferidos (aprende pela tarifa, sem clique)", () => {
  const av = (
    o: Partial<Avaliacao["s"]> & {
      seguida: Avaliacao["seguida"];
      depois?: number | null;
      como?: Avaliacao["comoSabe"];
    },
  ): Avaliacao => ({
    s: {
      snapshotDate: "2026-12-01",
      pickupDate: "2026-12-20",
      category: "Midsize Sedan",
      grupo: "baixar",
      tarifa: 100,
      fonteTarifa: "site_cotacao",
      tarifaEm: "2026-12-01T10:00:00Z",
      clique: null,
      acao: "baixar",
      janela: "ultima",
      gapPp: -20,
      mercadoPct: 12,
      sugMin: 90,
      sugMax: 90,
      ...o,
    },
    status: "avaliada",
    liberaEm: null,
    seguida: o.seguida,
    comoSabe: o.como === undefined ? "preco" : o.como,
    precoDepois: o.depois ?? null,
    movPct: null,
    gapAntes: null,
    gapDepois: null,
    variacao: null,
    resultado: null,
  });
  it("seguida no preço sugerido = aceitou; longe dele = ajustou; não mexeu fica de fora (regra pausada)", () => {
    const r = registrosInferidos(
      [
        av({ seguida: "sim", depois: 90 }),
        av({ seguida: "sim", depois: 90, pickupDate: "2026-12-21" }),
        av({ seguida: "sim", depois: 80, category: "Fullsize Suv" }),
        av({ seguida: "nao", category: "Minivan" }),
      ],
      "2026-12-10",
    );
    expect(r).toHaveLength(2);
    expect(r.map((x) => x.decision).sort()).toEqual(["aceitou", "ajustou"]);
    const a = r.find((x) => x.decision === "aceitou")!;
    expect(a.occ_signal).toBe("abaixo");
    expect(a.market_signal).toBe("acima");
    expect(a.signals?.janela).toBe("ultima");
    expect(a.applied_price).toBe(90);
  });
  it("não mexeu há menos de 3 dias, com clique ou sem leitura: fica de fora", () => {
    expect(registrosInferidos([av({ seguida: "nao" })], "2026-12-02")).toEqual([]);
    expect(
      registrosInferidos([av({ seguida: "sim", depois: 90, clique: "aceitou" })], "2026-12-10"),
    ).toEqual([]);
    expect(registrosInferidos([av({ seguida: "sem-leitura", como: null })], "2026-12-10")).toEqual(
      [],
    );
  });
});

describe("decisão que já cobre o bloco (lista Já decididas)", () => {
  const feita = (p: Partial<DecisaoFeita> = {}): DecisaoFeita => ({
    ...reg(),
    category: "Midsize Suv",
    pickup_date_start: "2027-02-16",
    pickup_date_end: "2027-02-18",
    user_email: "a@b.c",
    ...p,
  });
  const b = (datas: string[], acao = "baixar") => ({
    category: "Midsize Suv",
    acao: acao as Bloco["acao"],
    itens: datas.map((date) => ({ date })),
  });
  const ver = (x: ReturnType<typeof b>, ds: DecisaoFeita[]) =>
    decisaoDoBloco(x, ds, AGORA.getTime())?.decision ?? null;

  it("vale para as datas cobertas, por até 7 dias e para a mesma ação", () => {
    expect(ver(b(["2027-02-16", "2027-02-17"]), [feita()])).toBe("aceitou");
    expect(ver(b(["2027-02-18", "2027-02-19"]), [feita()])).toBeNull(); // 19/02 nunca foi decidida
    expect(ver(b(["2027-02-16"]), [feita({ category: "Luxury" })])).toBeNull();
    expect(ver(b(["2027-02-16"]), [feita({ decided_at: "2026-11-14T12:00:00Z" })])).toBeNull();
    expect(ver(b(["2027-02-16"], "subir"), [feita()])).toBeNull(); // a fila mudou de ideia
    expect(ver(b(["2027-02-16"], "baixar-pouco"), [feita()])).toBe("aceitou"); // mesma direção
  });
  it("vale a última decisão da data", () => {
    const nova = feita({ decided_at: "2026-11-21T12:00:00Z", decision: "ignorou" });
    expect(ver(b(["2027-02-16"]), [nova, feita()])).toBe("ignorou");
  });
});
