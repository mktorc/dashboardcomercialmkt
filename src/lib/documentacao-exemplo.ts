/**
 * Caso real usado na aba Documentação: Midsize Sedan, retirada 02/02/2027, com os dados de 12/12/2026. Só a ENTRADA está gravada; a
 * decisão e os textos são recalculados pelo código, então o exemplo acompanha qualquer mudança de regra.
 */
import type { DecisaoEntrada } from "./decisao";

export const EXEMPLO_DADOS_DE = "2026-12-12";
export const EXEMPLO: DecisaoEntrada = {
  date: "2027-02-02",
  category: "Midsize Sedan",
  lead: 52,
  frota: 18,
  vagos: 16,
  tarifa: 62.32,
  occ: "abaixo",
  gapPp: -38.3007,
  gapCarros: -7,
  ritmo: "igual",
  ritmoAtual: 0,
  ritmoRef: 0,
  ritmoAno: "2026",
  captura: {
    base: "categoria-mes",
    datas: 61,
    pontos: [
      {
        L: 180,
        share: 0.0882,
      },
      {
        L: 150,
        share: 0.1295,
      },
      {
        L: 120,
        share: 0.2076,
      },
      {
        L: 90,
        share: 0.3571,
      },
      {
        L: 75,
        share: 0.4464,
      },
      {
        L: 60,
        share: 0.5246,
      },
      {
        L: 45,
        share: 0.6317,
      },
      {
        L: 30,
        share: 0.8092,
      },
      {
        L: 15,
        share: 0.9297,
      },
      {
        L: 7,
        share: 0.9632,
      },
      {
        L: 0,
        share: 1,
      },
    ],
    atual: 0.5817,
    falta: 0.4183,
    prox14: 0.1328,
    prox30: 0.2917,
    janela: "agora",
    abre: "2026-12-12",
  },
  padrao: null,
  pickupCat: null,
  hist: {
    faixa: {
      de: 58,
      ate: 64,
      datas: 37,
      revVeic: 48.2849,
    },
    fonte: "mes",
    fator: 0.8627,
    faixaPaga: {
      de: 50,
      ate: 55,
      datas: 37,
      revVeic: 48.2849,
    },
    rotulo: "fevereiro",
  },
  epoca: {
    rotulo: "1ª fev",
    ocupacao: 0.9377,
    diasLotados: 13,
    dias: 45,
  },
  viz: {
    raio: 2,
    n: 4,
    abaixo: 4,
    ruim: true,
    datas: [
      {
        date: "2027-01-31",
        occ: "abaixo",
        gapPp: -30.3922,
      },
      {
        date: "2027-02-01",
        occ: "abaixo",
        gapPp: -36.9281,
      },
      {
        date: "2027-02-03",
        occ: "abaixo",
        gapPp: -38.8889,
      },
      {
        date: "2027-02-04",
        occ: "abaixo",
        gapPp: -30.0654,
      },
    ],
  },
  mudancaRecente: null,
  tarifaIdadeDias: 0,
  pisoPreco: {
    valor: 51.7763,
    fonte: "mínimo histórico da época",
  },
  meta: {
    occLivre: 0.4993,
    frota: 18,
    elasticidade: null,
    tetoTarifa: 67,
    anoMeta: "2026",
    revMeta: 49.5094,
    anoParecido: "2026",
    entra: 0.3882,
    occAtual: 0.1111,
    occPrevista: 0.4993,
    revJa: 6.0556,
    diariaPaga: 53.7657,
    revPrevista: 26.9293,
    occNecessaria: 0.9193,
    razao: 0.5439,
    sinal: "abaixo",
  },
  semHistorico: false,
  evento: false,
  mercado: {
    n: 4,
    pct: 9.5736,
    mediana: 56.875,
    idadeDias: 0,
  },
  // Desconto dos dias seguidos (31/01 a 03/02), calculado com os dados do mesmo dia.
  grupo: { pct: 10, pedido: 15, limitado: true, de: "2027-01-31", ate: "2027-02-03", dias: 4 },
};

/** As quatro escolhas do simulador da Documentação. */
export type Situacao = {
  ocupacao: "muito-atras" | "atras" | "ritmo" | "frente";
  previsto: "falta" | "chega";
  mercado: "acima" | "alinhado" | "abaixo";
  historico: "acima" | "dentro" | "abaixo";
};

/**
 * Uma data inventada que cabe na situação escolhida: 20 carros, tarifa de US$ 60 (o cliente paga US$ 54), faltando 52 dias, e o
 * melhor ano com 10 vendidos a esta altura. Quem decide é o mesmo `decidir` da fila, então o simulador nunca diverge da regra.
 */
export function entradaDaSituacao(s: Situacao): DecisaoEntrada {
  const frota = 20;
  const tarifa = 60;
  const paga = 54;
  const vendidos = { "muito-atras": 3, atras: 8, ritmo: 10, frente: 13 }[s.ocupacao];
  const gapCarros = vendidos - 10;
  const occAtual = vendidos / frota;
  const entra = 0.35;
  const occPrevista = Math.min(1, occAtual + entra);
  const revPrevista = occPrevista * paga;
  const razao = s.previsto === "falta" ? 0.8 : 1;
  const revMeta = revPrevista / razao;
  const atras = s.ocupacao === "muito-atras" || s.ocupacao === "atras";
  return {
    ...EXEMPLO,
    category: "Exemplo",
    frota,
    vagos: frota - vendidos,
    tarifa,
    occ: atras ? "abaixo" : s.ocupacao === "ritmo" ? "dentro" : "acima",
    gapPp: (gapCarros / frota) * 100,
    gapCarros,
    epoca: null,
    viz: atras ? EXEMPLO.viz! : null,
    pisoPreco: null,
    grupo: null,
    hist: {
      faixa: {
        ...{ acima: { de: 48, ate: 53 }, dentro: { de: 57, ate: 63 }, abaixo: { de: 68, ate: 73 } }[
          s.historico
        ],
        datas: 20,
        revVeic: revMeta,
      },
      fonte: "mes",
      rotulo: "o mês",
    },
    mercado: {
      n: 4,
      idadeDias: 0,
      ...{
        acima: { pct: 15, mediana: 52 },
        alinhado: { pct: 0, mediana: 60 },
        abaixo: { pct: -15, mediana: 71 },
      }[s.mercado],
    },
    meta: {
      ...EXEMPLO.meta!,
      frota,
      revMeta,
      revPrevista,
      razao,
      sinal: s.previsto === "falta" ? "abaixo" : "alvo",
      // No ritmo, a diferença para a meta vem da diária (mesma quantidade de carros); atrás, vem dos carros.
      occMeta: s.ocupacao === "ritmo" ? occPrevista : 0.95,
      entra,
      occAtual,
      occPrevista,
      occLivre: occPrevista,
      diariaPaga: paga,
      revJa: occAtual * paga,
      occNecessaria: revMeta / paga,
      tetoTarifa: 75,
    },
  };
}
