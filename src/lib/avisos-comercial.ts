import { brl, pct } from "@/lib/analytics";
import { MINIMO, quedaFora } from "@/lib/avisos-marketing";
import type { SellerRow } from "@/lib/comercial";

export type TipoAviso = "conversao" | "ritmo" | "desconto" | "entrada" | "equipe";
export type AvisoComercial = {
  tipo: TipoAviso;
  /** Vendedor do aviso; nulo quando é da equipe inteira. */
  quem: string | null;
  texto: string;
  detalhe: string;
  /** Dinheiro estimado em jogo, em US$: ordena os avisos pelo tamanho do estrago. */
  emJogo: number;
};

type Vendedor = Pick<
  SellerRow,
  | "key"
  | "name"
  | "oportunidades"
  | "reservas"
  | "faturamento"
  | "ticket"
  | "revenueGoal"
  | "descontoPct"
  | "discountGoal"
>;

/** Abaixo de 85% da meta a comissão cai para a faixa mais baixa. */
export const FAIXA_META = 0.85;
/** Com poucas reservas, o desconto médio balança demais. */
const MIN_RESERVAS_DESCONTO = 10;
/** Tolerância antes de avisar desconto acima do limite (1 p.p.). */
const FOLGA_DESCONTO = 0.01;

const n = (v: number) => v.toLocaleString("pt-BR");

/**
 * O que merece atenção no Comercial Gerencial: só o que foge do normal, do maior para o menor
 * dinheiro em jogo. Sem nada fora do normal, a lista volta vazia e o bloco não aparece.
 */
export function avisosComercial({
  vendedores,
  anterior,
  equipe,
  ritmo,
  rotulo,
}: {
  vendedores: Vendedor[];
  /** Oportunidades e reservas de cada vendedor no período anterior, pela chave do vendedor. */
  anterior: Map<string, { oportunidades: number; reservas: number }>;
  equipe: {
    oportunidades: number;
    reservas: number;
    ticket: number;
    oportunidadesAnt: number;
    reservasAnt: number;
  };
  /** Só quando o período é o mês corrente até hoje: dias passados, dias do mês e nome do mês. */
  ritmo: { passados: number; diasNoMes: number; mes: string } | null;
  /** O período anterior, como "16/11–30/11". */
  rotulo: string;
}): AvisoComercial[] {
  const avisos: AvisoComercial[] = [];
  const pessoas = vendedores.filter((v) => v.key !== "venda_direta" && v.key !== "sem_vendedor");

  for (const v of pessoas) {
    const ticket = v.ticket || equipe.ticket;
    const antes = anterior.get(v.key);
    const queda = antes
      ? quedaFora(v.oportunidades, v.reservas, antes.oportunidades, antes.reservas)
      : null;
    if (antes && queda)
      avisos.push({
        tipo: "conversao",
        quem: v.name,
        texto: `só ${pct(queda.p1)} das oportunidades viraram reserva`,
        detalhe: `Em ${rotulo} eram ${pct(queda.p0)}. Agora, ${n(v.reservas)} de ${n(v.oportunidades)}; antes, ${n(antes.reservas)} de ${n(antes.oportunidades)}.`,
        emJogo: (v.oportunidades * queda.p0 - v.reservas) * ticket,
      });

    if (ritmo && v.revenueGoal > 0 && ritmo.passados < ritmo.diasNoMes) {
      const projecao = (v.faturamento / ritmo.passados) * ritmo.diasNoMes;
      if (projecao < v.revenueGoal * FAIXA_META) {
        const restam = ritmo.diasNoMes - ritmo.passados;
        avisos.push({
          tipo: "ritmo",
          quem: v.name,
          texto: `neste ritmo, fecha ${ritmo.mes} em ${pct(projecao / v.revenueGoal)} da meta`,
          detalhe: `Projeção de ${brl(projecao)} para a meta de ${brl(v.revenueGoal)}. Para chegar lá: ${brl((v.revenueGoal - v.faturamento) / restam)} por dia. Abaixo de 85% da meta, a comissão fica na faixa mais baixa.`,
          emJogo: v.revenueGoal - projecao,
        });
      }
    }

    if (
      v.reservas >= MIN_RESERVAS_DESCONTO &&
      v.discountGoal > 0 &&
      v.descontoPct > v.discountGoal + FOLGA_DESCONTO
    ) {
      // shortcut: o excesso sobre o rack rate aproxima o valor bruto; vale como ordem de grandeza.
      const excesso = (v.descontoPct - v.discountGoal) * v.faturamento;
      avisos.push({
        tipo: "desconto",
        quem: v.name,
        texto: `desconto médio de ${pct(v.descontoPct)}, acima do limite de ${pct(v.discountGoal)}`,
        detalhe: `Em ${n(v.reservas)} reservas no período, cerca de ${brl(excesso)} a mais em desconto do que no limite.`,
        emJogo: excesso,
      });
    }
  }

  const { oportunidades: o1, oportunidadesAnt: o0, reservas: r1, reservasAnt: r0 } = equipe;
  // Entrada de leads: mesma quantidade de dias nos dois períodos, então compara contagens (Poisson).
  if (o1 >= MINIMO && o0 >= MINIMO && o1 <= o0 * 0.8 && (o0 - o1) / Math.sqrt(o0 + o1) >= 2) {
    const conversao = o1 ? r1 / o1 : 0;
    avisos.push({
      tipo: "entrada",
      quem: null,
      texto: `entraram ${pct((o0 - o1) / o0)} menos oportunidades`,
      detalhe: `${n(o1)} no período, contra ${n(o0)} em ${rotulo}. Na conversão atual, são cerca de ${n(Math.round((o0 - o1) * conversao))} reservas a menos.`,
      emJogo: (o0 - o1) * conversao * equipe.ticket,
    });
  }

  const quedaEquipe = quedaFora(o1, r1, o0, r0);
  if (quedaEquipe)
    avisos.push({
      tipo: "equipe",
      quem: null,
      texto: `só ${pct(quedaEquipe.p1)} das oportunidades da equipe viraram reserva`,
      detalhe: `Em ${rotulo} eram ${pct(quedaEquipe.p0)}. Agora, ${n(r1)} de ${n(o1)}; antes, ${n(r0)} de ${n(o0)}.`,
      emJogo: (o1 * quedaEquipe.p0 - r1) * equipe.ticket,
    });

  return avisos.sort((a, b) => b.emJogo - a.emJogo);
}
