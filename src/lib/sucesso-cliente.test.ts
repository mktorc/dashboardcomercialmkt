import { describe, expect, it } from "vitest";
import { campo, decidir, etapaPelasDatas, hojeOrlando, lerDia, type Card } from "./sucesso-cliente";

const cfg = { previaDiasAntes: 7, ganhoDiasAposRetorno: 3 };

describe("lerDia", () => {
  it("ISO em UTC: vale o dia digitado em Brasília", () => {
    expect(lerDia("2026-12-05T18:31:00.000Z", "2026-11-01")).toBe("2026-12-05");
    // digitado 09/01 21:30 em Brasília
    expect(lerDia("2027-01-10T00:30:00.000Z", "2026-11-01")).toBe("2027-01-09");
    expect(lerDia("2026-12-01T03:00:00.000Z", "2026-11-01")).toBe("2026-12-01");
    expect(lerDia("2026-12-05", "2026-11-01")).toBe("2026-12-05");
  });
  it("texto com dd/mm e sem ano: primeira ocorrência a partir da base", () => {
    expect(lerDia("21/12 MCO 09H", "2026-11-20")).toBe("2026-12-21");
    expect(lerDia("27/10 12:00", "2026-11-20")).toBe("2027-10-27");
    expect(lerDia("05/01 17h", "2026-12-01")).toBe("2027-01-05");
    expect(lerDia("31/10 17h", "2026-10-31")).toBe("2026-10-31");
  });
  it("texto com ano e mês por extenso", () => {
    expect(lerDia("12/03/27 10h", "2026-11-01")).toBe("2027-03-12");
    expect(lerDia("12 de dezembro às 20 hs", "2026-11-01")).toBe("2026-12-12");
    expect(lerDia("3 jan 2027", "2026-11-01")).toBe("2027-01-03");
    expect(lerDia("1º de MARÇO", "2026-11-01")).toBe(null); // "1º" não é lido; vai para revisão
  });
  it("hora depois do traço não vira ano; hora com ponto não vira data", () => {
    expect(lerDia("25/10 - 14h", "2026-10-01")).toBe("2026-10-25");
    expect(lerDia("06/11 - 4h", "2026-10-25")).toBe("2026-11-06");
    expect(lerDia("05 de Novembro as 18.30", "2026-10-01")).toBe("2026-11-05");
    expect(lerDia("08/02 18h 14/02 15h", "2026-12-01")).toBe("2027-02-08");
  });
  it("ilegível", () => {
    expect(lerDia("a combinar", "2026-11-01")).toBe(null);
    expect(lerDia("31/02", "2026-11-01")).toBe(null);
    expect(lerDia(null, "2026-11-01")).toBe(null);
  });
});

describe("campo", () => {
  it("acha o nome com espaço no fim e lista", () => {
    const cf = { "data e hora de entrega ": "21/12", categoria: ["MINIVAN"] };
    expect(campo(cf, "Data e hora de entrega")).toBe("21/12");
    expect(campo(cf, "categoria")).toBe("MINIVAN");
    expect(campo({}, "data e hora de retorno")).toBe(null);
  });
});

describe("etapaPelasDatas", () => {
  const e = "2026-12-20";
  const r = "2026-12-30";
  const at = (hoje: string) => etapaPelasDatas(hoje, e, r, cfg);
  it("segue a linha do tempo", () => {
    expect(at("2026-12-12").etapa).toBe(8);
    expect(at("2026-12-13").etapa).toBe(9);
    expect(at("2026-12-20").etapa).toBe(10);
    expect(at("2026-12-21").etapa).toBe(10);
    expect(at("2026-12-22").etapa).toBe(11);
    expect(at("2026-12-29").etapa).toBe(11);
    expect(at("2026-12-30").etapa).toBe(12);
    expect(at("2026-12-31").etapa).toBe(12);
    expect(at("2027-01-01")).toEqual({ etapa: 13, ganho: false });
    expect(at("2027-01-02")).toEqual({ etapa: 13, ganho: true });
  });
  it("locação curta: Saída vence Chegada", () => {
    expect(etapaPelasDatas("2026-12-21", "2026-12-20", "2026-12-21", cfg).etapa).toBe(12);
  });
  it("sem retorno para em Andamento", () => {
    expect(etapaPelasDatas("2027-03-01", e, null, cfg).etapa).toBe(11);
  });
});

describe("decidir", () => {
  const card = (c: Partial<Card>): Card => ({
    etapa: 8,
    status: "open",
    criadoEm: "2026-11-15T12:00:00Z",
    entregaRaw: "2026-12-20T10:00:00.000Z",
    retornoRaw: "2026-12-30T10:00:00.000Z",
    duplicado: false,
    teste: false,
    ...c,
  });
  const corte = "2026-12-09";
  it("pula direto para a etapa certa e nunca volta", () => {
    expect(decidir(card({}), "2026-12-23", corte, cfg)).toMatchObject({
      situacao: "mover",
      etapaAlvo: 11,
      statusAlvo: "open",
    });
    expect(decidir(card({ etapa: 12 }), "2026-12-23", corte, cfg).situacao).toBe("em_dia");
  });
  it("Ganho só a partir de Concluída", () => {
    expect(decidir(card({ etapa: 11 }), "2027-01-05", corte, cfg)).toMatchObject({
      etapaAlvo: 13,
      statusAlvo: "open",
    });
    expect(decidir(card({ etapa: 13 }), "2027-01-05", corte, cfg)).toMatchObject({
      etapaAlvo: 13,
      statusAlvo: "won",
    });
    expect(decidir(card({ etapa: 13 }), "2027-01-01", corte, cfg).situacao).toBe("em_dia");
  });
  it("não mexe em Novas reservas, Cancelada, fechados e duplicados", () => {
    expect(decidir(card({ etapa: 7 }), "2026-12-23", corte, cfg).situacao).toBe("fora");
    expect(decidir(card({ etapa: 14 }), "2026-12-23", corte, cfg).situacao).toBe("fora");
    expect(decidir(card({ status: "won" }), "2026-12-23", corte, cfg).situacao).toBe("fora");
    expect(decidir(card({ duplicado: true }), "2026-12-23", corte, cfg).situacao).toBe("duplicado");
  });
  it("corte, datas faltando e suspeitas", () => {
    expect(
      decidir(card({ entregaRaw: "2026-12-05T10:00:00Z" }), "2026-12-23", corte, cfg).situacao,
    ).toBe("antes_do_corte");
    expect(
      decidir(card({ entregaRaw: "2026-12-05T10:00:00Z", teste: true }), "2026-12-23", corte, cfg)
        .situacao,
    ).toBe("mover");
    expect(decidir(card({ entregaRaw: null }), "2026-12-23", corte, cfg).situacao).toBe("sem_data");
    expect(decidir(card({ entregaRaw: "a confirmar" }), "2026-12-23", corte, cfg).situacao).toBe(
      "ilegivel",
    );
    expect(
      decidir(card({ entregaRaw: "2026-01-18T01:00:00.000Z" }), "2026-12-23", corte, cfg).situacao,
    ).toBe("suspeita");
    expect(
      decidir(card({ retornoRaw: "2026-12-10T10:00:00Z" }), "2026-12-23", corte, cfg).situacao,
    ).toBe("suspeita");
  });
  it("texto sem ano usa a criação do card", () => {
    const d = decidir(
      card({ entregaRaw: "21/12 MCO 09H", retornoRaw: "05/01 MCO 07H" }),
      "2026-12-23",
      corte,
      cfg,
    );
    expect(d).toMatchObject({ entrega: "2026-12-21", retorno: "2027-01-05", etapaAlvo: 11 });
  });
});

describe("hojeOrlando", () => {
  it("usa o fuso de Orlando", () => {
    expect(hojeOrlando(new Date("2026-12-10T03:00:00Z"))).toBe("2026-12-09");
  });
});
