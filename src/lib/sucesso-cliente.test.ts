import { describe, expect, it } from "vitest";
import {
  agoraOrlando,
  campo,
  decidir,
  etapaPelasDatas,
  hojeOrlando,
  lerDia,
  lerHora,
  momento,
  type Card,
  MSG_10D,
  MSG_72H,
  notaCinco,
  nps5Devida,
  templatesDevidos,
} from "./sucesso-cliente";

const cfg = { previaDiasAntes: 7, ganhoDiasAposConcluida: 3 };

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

describe("lerHora", () => {
  it("ISO em UTC volta para o horário digitado em Brasília; texto com vários formatos", () => {
    expect(lerHora("2026-12-05T03:00:00.000Z")).toBe(0);
    expect(lerHora("2026-12-05T18:31:00.000Z")).toBe(15 * 60 + 31);
    expect(lerHora("21/12 MCO 09H")).toBe(9 * 60);
    expect(lerHora("27/10 12:00")).toBe(12 * 60);
    expect(lerHora("12 de dezembro às 20 hs")).toBe(20 * 60);
    expect(lerHora("05 de Novembro as 18.30")).toBe(18 * 60 + 30);
    expect(lerHora("25/10 - 14h")).toBe(14 * 60);
    expect(lerHora("21/12 MCO")).toBe(null);
  });
});

const m = (dia: string, hhmm = "12:00") => {
  const [h, mi] = hhmm.split(":").map(Number);
  return momento(dia, h! * 60 + mi!);
};

describe("etapaPelasDatas", () => {
  const e = "2026-12-20";
  const r = { dia: "2026-12-30", minutos: 10 * 60 }; // devolução 30/12 10:00
  const at = (dia: string, hhmm?: string) => etapaPelasDatas(m(dia, hhmm), e, r, cfg);
  it("segue o fluxo do Sucesso do Cliente", () => {
    expect(at("2026-12-12")).toBe(8);
    expect(at("2026-12-13", "00:00")).toBe(9); // 7 dias antes
    expect(at("2026-12-17", "23:59")).toBe(9);
    expect(at("2026-12-18", "00:00")).toBe(10); // 2 dias antes
    expect(at("2026-12-20")).toBe(10);
    expect(at("2026-12-21", "00:00")).toBe(11); // 1 dia depois
    expect(at("2026-12-28", "09:59")).toBe(11);
    expect(at("2026-12-28", "10:00")).toBe(12); // 48 h antes da devolução
    expect(at("2026-12-30", "12:59")).toBe(12);
    expect(at("2026-12-30", "13:00")).toBe(13); // 3 h depois da devolução
  });
  it("locação curta: vale a etapa mais adiantada", () => {
    expect(
      etapaPelasDatas(m("2026-12-19"), "2026-12-20", { dia: "2026-12-21", minutos: 600 }, cfg),
    ).toBe(12);
  });
  it("sem retorno para em Andamento", () => {
    expect(etapaPelasDatas(m("2027-03-01"), e, null, cfg)).toBe(11);
  });
});

describe("decidir", () => {
  const card = (c: Partial<Card>): Card => ({
    etapa: 8,
    status: "open",
    criadoEm: "2026-11-15T12:00:00Z",
    entregaRaw: "2026-12-20T13:00:00.000Z",
    retornoRaw: "2026-12-30T13:00:00.000Z", // 30/12 10:00 em Brasília
    duplicado: false,
    teste: false,
    entrouConcluidaEm: null,
    ...c,
  });
  const corte = "2026-12-09";
  it("pula direto para a etapa certa e nunca volta", () => {
    expect(decidir(card({}), m("2026-12-23"), corte, cfg)).toMatchObject({
      situacao: "mover",
      etapaAlvo: 11,
      statusAlvo: "open",
    });
    expect(decidir(card({ etapa: 12 }), m("2026-12-23"), corte, cfg).situacao).toBe("em_dia");
  });
  it("Ganho: 3 dias depois de entrar em Concluída", () => {
    const entrou = m("2026-12-30", "13:00");
    expect(decidir(card({ etapa: 11 }), m("2027-01-05"), corte, cfg)).toMatchObject({
      etapaAlvo: 13,
      statusAlvo: "open",
    });
    expect(
      decidir(card({ etapa: 13, entrouConcluidaEm: entrou }), m("2027-01-02", "12:59"), corte, cfg)
        .situacao,
    ).toBe("em_dia");
    expect(
      decidir(card({ etapa: 13, entrouConcluidaEm: entrou }), m("2027-01-02", "13:00"), corte, cfg),
    ).toMatchObject({ etapaAlvo: 13, statusAlvo: "won" });
    expect(decidir(card({ etapa: 13 }), m("2027-02-01"), corte, cfg).situacao).toBe("em_dia");
  });
  it("não mexe em Novas reservas, Cancelada, fechados e duplicados", () => {
    expect(decidir(card({ etapa: 7 }), m("2026-12-23"), corte, cfg).situacao).toBe("fora");
    expect(decidir(card({ etapa: 14 }), m("2026-12-23"), corte, cfg).situacao).toBe("fora");
    expect(decidir(card({ status: "won" }), m("2026-12-23"), corte, cfg).situacao).toBe("fora");
    expect(decidir(card({ duplicado: true }), m("2026-12-23"), corte, cfg).situacao).toBe(
      "duplicado",
    );
  });
  it("corte, datas faltando e suspeitas", () => {
    const at = (c: Partial<Card>) => decidir(card(c), m("2026-12-23"), corte, cfg).situacao;
    expect(at({ entregaRaw: "2026-12-05T10:00:00Z" })).toBe("mover"); // devolve depois de 21/12
    expect(at({ entregaRaw: "2026-12-05T10:00:00Z", retornoRaw: "2026-12-19T13:00:00Z" })).toBe(
      "antes_do_corte",
    );
    expect(at({ entregaRaw: "2026-12-05T10:00:00Z", retornoRaw: null })).toBe("antes_do_corte");
    expect(at({ entregaRaw: "2026-12-05T10:00:00Z", teste: true })).toBe("mover");
    expect(at({ entregaRaw: null })).toBe("sem_data");
    expect(at({ entregaRaw: "a confirmar" })).toBe("ilegivel");
    expect(at({ entregaRaw: "2026-01-18T01:00:00.000Z" })).toBe("suspeita");
    expect(at({ retornoRaw: "2026-12-10T10:00:00Z" })).toBe("suspeita");
  });
  it("texto sem ano usa a criação do card", () => {
    const d = decidir(
      card({ entregaRaw: "21/12 MCO 09H", retornoRaw: "05/01 MCO 07H" }),
      m("2026-12-23"),
      corte,
      cfg,
    );
    expect(d).toMatchObject({ entrega: "2026-12-21", retorno: "2027-01-05", etapaAlvo: 11 });
  });
});

describe("agoraOrlando", () => {
  it("relógio de Orlando", () => {
    expect(agoraOrlando(new Date("2026-12-10T03:30:00Z"))).toBe(m("2026-12-09", "22:30"));
  });
});

describe("hojeOrlando", () => {
  it("usa o fuso de Orlando", () => {
    expect(hojeOrlando(new Date("2026-12-10T03:00:00Z"))).toBe("2026-12-09");
  });
});

describe("mensagens do CS", () => {
  const e = momento("2026-12-10", 14 * 60);
  it("72h: só na janela de 24 h depois do prazo e com o carro ainda na rua", () => {
    expect(templatesDevidos(e + 71 * 60, e, null)).toEqual([]);
    expect(templatesDevidos(e + 72 * 60, e, null)).toEqual([MSG_72H]);
    expect(templatesDevidos(e + 97 * 60, e, null)).toEqual([]);
    expect(templatesDevidos(e + 72 * 60, e, e + 48 * 60)).toEqual([]); // já devolveu
  });
  it("10D: 10 dias depois da devolução", () => {
    const r = e + 5 * 1440;
    expect(templatesDevidos(r + 10 * 1440 + 60, e, r)).toEqual([MSG_10D]);
    expect(templatesDevidos(r + 9 * 1440, e, r)).toEqual([]);
  });
  it("nota 5: acha o pedido do Google (só sai com 5) e respeita a janela", () => {
    const msgs = [
      { fromMe: true, body: "Avalie de 1 a 5, onde:", createdAt: "2026-12-17T14:49:02Z" },
      { fromMe: false, body: " 5 ", createdAt: "2026-12-17T16:53:43Z" },
      {
        fromMe: true,
        body: "Ficamos muito felizes em saber que você…",
        createdAt: "2026-12-17T16:53:44Z",
      },
    ];
    const n = notaCinco(msgs)!;
    expect(n.nota5Em).toBe(Date.parse("2026-12-17T16:53:44Z"));
    expect(nps5Devida(n.nota5Em + 22 * 3_600_000, n)).toBe(false);
    expect(nps5Devida(n.nota5Em + 23 * 3_600_000 + 60_000, n)).toBe(true);
    expect(nps5Devida(n.nota5Em + 23 * 3_600_000 + 55 * 60_000, n)).toBe(false); // janela fechando
    expect(notaCinco(msgs.slice(0, 2))).toBeNull();
    // cliente voltou a escrever (janela aberta), mas a nota é de 2 dias atrás: não manda
    const depois = [...msgs, { fromMe: false, body: "oi", createdAt: "2026-12-19T15:00:00Z" }];
    expect(nps5Devida(Date.parse("2026-12-19T16:00:00Z"), notaCinco(depois)!)).toBe(false);
  });
});
