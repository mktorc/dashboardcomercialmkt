import { describe, expect, it } from "vitest";
import { avisosComercial } from "@/lib/avisos-comercial";

const vend = (o: Partial<Parameters<typeof avisosComercial>[0]["vendedores"][number]> = {}) => ({
  key: "mauro",
  name: "Mauro",
  oportunidades: 100,
  reservas: 15,
  faturamento: 30_000,
  ticket: 2_000,
  revenueGoal: 30_000,
  descontoPct: 0.05,
  discountGoal: 0.1,
  ...o,
});
const equipe = {
  oportunidades: 400,
  reservas: 60,
  ticket: 1_000,
  oportunidadesAnt: 400,
  reservasAnt: 60,
};
const base = { anterior: new Map(), equipe, ritmo: null, rotulo: "16/11–30/11" };

describe("avisosComercial", () => {
  it("fica vazio quando nada foge do normal", () => {
    expect(avisosComercial({ ...base, vendedores: [vend()] })).toEqual([]);
  });

  it("avisa queda de conversão do vendedor e ignora oscilação pequena", () => {
    const caiu = avisosComercial({
      ...base,
      vendedores: [vend({ reservas: 5 })],
      anterior: new Map([["mauro", { oportunidades: 100, reservas: 20 }]]),
    });
    expect(caiu.map((a) => a.tipo)).toEqual(["conversao"]);
    expect(caiu[0]!.emJogo).toBe((100 * 0.2 - 5) * 2_000);
    const oscilou = avisosComercial({
      ...base,
      vendedores: [vend({ reservas: 17 })],
      anterior: new Map([["mauro", { oportunidades: 100, reservas: 20 }]]),
    });
    expect(oscilou).toEqual([]);
  });

  it("avisa quem não chega a 85% da meta no ritmo atual", () => {
    const ritmo = { passados: 15, diasNoMes: 30, mes: "dezembro" };
    // 12 mil em 15 dias projeta 24 mil = 80% de 30 mil.
    const atras = avisosComercial({ ...base, ritmo, vendedores: [vend({ faturamento: 12_000 })] });
    expect(atras.map((a) => a.tipo)).toEqual(["ritmo"]);
    expect(atras[0]!.emJogo).toBe(6_000);
    // 13,5 mil projeta 27 mil = 90%: sem aviso.
    expect(
      avisosComercial({ ...base, ritmo, vendedores: [vend({ faturamento: 13_500 })] }),
    ).toEqual([]);
  });

  it("avisa desconto acima do limite só com volume", () => {
    const alto = vend({ descontoPct: 0.15, reservas: 12 });
    expect(avisosComercial({ ...base, vendedores: [alto] }).map((a) => a.tipo)).toEqual([
      "desconto",
    ]);
    expect(avisosComercial({ ...base, vendedores: [{ ...alto, reservas: 5 }] })).toEqual([]);
  });

  it("avisa entrada menor e queda da equipe, do maior para o menor dinheiro em jogo", () => {
    const avisos = avisosComercial({
      ...base,
      vendedores: [],
      equipe: { ...equipe, oportunidades: 250, reservas: 20, oportunidadesAnt: 400 },
    });
    expect(avisos.map((a) => a.tipo).sort()).toEqual(["entrada", "equipe"]);
    expect(avisos[0]!.emJogo).toBeGreaterThanOrEqual(avisos[1]!.emJogo);
  });

  it("não avisa venda direta nem oportunidades sem vendedor", () => {
    const ritmo = { passados: 15, diasNoMes: 30, mes: "dezembro" };
    const direta = vend({ key: "venda_direta", faturamento: 1_000 });
    expect(avisosComercial({ ...base, ritmo, vendedores: [direta] })).toEqual([]);
  });
});

describe("aviso de 1ª resposta", () => {
  const base = {
    anterior: new Map(),
    equipe: { oportunidades: 0, reservas: 0, ticket: 0, oportunidadesAnt: 0, reservasAnt: 0 },
    ritmo: null,
    rotulo: "x",
    vendedores: [
      {
        key: "mauro",
        name: "Mauro",
        oportunidades: 0,
        reservas: 0,
        faturamento: 0,
        ticket: 0,
        revenueGoal: 0,
        descontoPct: 0,
        discountGoal: 0,
      },
    ],
  };
  it("avisa quando 1 em cada 3 passa de 15 min, mesmo com mediana baixa", () => {
    const a = avisosComercial({
      ...base,
      respostas: new Map([["mauro", { mediana: 4, total: 30, acima: 10 }]]),
    });
    expect(a.map((x) => x.tipo)).toEqual(["resposta"]);
  });
  it("não avisa com poucos atendimentos ou dentro do limite", () => {
    expect(
      avisosComercial({
        ...base,
        respostas: new Map([["mauro", { mediana: 40, total: 9, acima: 9 }]]),
      }),
    ).toEqual([]);
    expect(
      avisosComercial({
        ...base,
        respostas: new Map([["mauro", { mediana: 5, total: 30, acima: 9 }]]),
      }),
    ).toEqual([]);
  });
});

describe("avisos de outras áreas", () => {
  it("Marketing separa o canal e limita a 2", async () => {
    const { avisosMarketing } = await import("./avisos-comercial");
    const l = avisosMarketing([
      { texto: "Google Ads: só 10% dos contatos viraram oportunidade", detalhe: "d" },
      { texto: "Meta Ads: só 5% das oportunidades viraram reserva", detalhe: "d" },
      { texto: "Meta Ads: x", detalhe: "d" },
    ]);
    expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({
      quem: "Google Ads",
      texto: "só 10% dos contatos viraram oportunidade",
    });
  });
  it("Precificação só avisa com sugestão urgente", async () => {
    const { avisoPrecificacao } = await import("./avisos-comercial");
    expect(avisoPrecificacao({ alta: 0, dias_sem_decisao: 9 })).toBeNull();
    expect(avisoPrecificacao({ alta: 2, dias_sem_decisao: 9 })?.detalhe).toContain("há 9 dias");
  });
});
