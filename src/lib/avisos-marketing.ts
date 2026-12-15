import { pct, type MarketingFunnel } from "@/lib/analytics";

export type CanalAviso = "meta" | "google";
export type Aviso = { canal: CanalAviso; texto: string; detalhe: string; perda: number };

const NOMES: Record<CanalAviso, string> = { meta: "Meta Ads", google: "Google Ads" };
const PASSAGENS = [
  {
    de: /contatos recebidos/i,
    para: /oportunidades criadas/i,
    texto: "contatos viraram oportunidade",
  },
  {
    de: /oportunidades criadas/i,
    para: /oportunidades ganhas/i,
    texto: "oportunidades viraram reserva",
  },
];
/** Abaixo disso a taxa balança sozinha e o aviso seria ruído. */
export const MINIMO = 30;

/**
 * Queda de taxa que não se explica pelo acaso: mínimo de casos nos dois períodos,
 * queda de pelo menos 1/5 da taxa e diferença acima de 2 desvios (teste de duas proporções).
 * Devolve as duas taxas, ou null quando não há queda fora do normal.
 */
export function quedaFora(n1: number, x1: number, n0: number, x0: number, minimo = MINIMO) {
  // Etapa maior que a anterior não é proporção: não dá para testar.
  if (n1 < minimo || n0 < minimo || x1 > n1 || x0 > n0) return null;
  const [p1, p0] = [x1 / n1, x0 / n0];
  const p = (x1 + x0) / (n1 + n0);
  const desvio = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n0));
  if (!desvio || p1 > p0 * 0.8 || (p0 - p1) / desvio < 2) return null;
  return { p1, p0 };
}

/** Quedas de passagem no funil que não se explicam pelo acaso (ver quedaFora). */
export function avisosDoFunil(
  canal: CanalAviso,
  atual: MarketingFunnel,
  anterior: MarketingFunnel,
): Aviso[] {
  const conta = (f: MarketingFunnel, etapa: RegExp) =>
    f.stages.find((s) => etapa.test(s.label))?.count ?? 0;
  return PASSAGENS.flatMap(({ de, para, texto }) => {
    const [n1, x1, n0, x0] = [
      conta(atual, de),
      conta(atual, para),
      conta(anterior, de),
      conta(anterior, para),
    ];
    const queda = quedaFora(n1, x1, n0, x0);
    if (!queda) return [];
    const { p1, p0 } = queda;
    const num = (v: number) => v.toLocaleString("pt-BR");
    return [
      {
        canal,
        texto: `${NOMES[canal]}: só ${pct(p1)} dos ${texto}`.replace(
          "dos oportunidades",
          "das oportunidades",
        ),
        detalhe: `No período anterior eram ${pct(p0)}. Agora, ${num(x1)} de ${num(n1)}; antes, ${num(x0)} de ${num(n0)}.`,
        // Quantas passaram a menos do que passariam na taxa anterior: ordena pelo tamanho do estrago.
        perda: n1 * p0 - x1,
      },
    ];
  }).sort((a, b) => b.perda - a.perda);
}
