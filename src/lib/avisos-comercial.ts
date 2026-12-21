import { brl, pct } from "@/lib/analytics";
import { MINIMO, quedaFora } from "@/lib/avisos-marketing";
import { LIMITE_RESPOSTA_MIN, type RespostaVendedor, type SellerRow } from "@/lib/comercial";

export type TipoAviso =
  | "conversao"
  | "ritmo"
  | "desconto"
  | "entrada"
  | "equipe"
  | "resposta"
  | "frota"
  | "marketing"
  | "precificacao";
export type AvisoComercial = {
  tipo: TipoAviso;
  /** Vendedor do aviso; nulo quando é da equipe inteira. */
  quem: string | null;
  texto: string;
  detalhe: string;
  /** Dinheiro estimado em jogo, em US$: ordena os avisos pelo tamanho do estrago (0 = sem estimativa). */
  emJogo: number;
  /** De onde sai o "em jogo", com os números do período. */
  conta: string;
  /** Tela onde o aviso se resolve (avisos de outros módulos). */
  link?: { href: string; texto: string };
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

/** Projeção abaixo de 85% da meta: longe o bastante para não ser só a oscilação do mês. */
export const FAIXA_META = 0.85;
/** Com poucas reservas, o desconto médio balança demais. */
const MIN_RESERVAS_DESCONTO = 10;
/** Tolerância antes de avisar desconto acima do limite (1 p.p.). */
const FOLGA_DESCONTO = 0.01;

const n = (v: number) => v.toLocaleString("pt-BR");
/** Atendimentos mínimos para julgar a 1ª resposta de um vendedor. */
const MIN_ATENDIMENTOS = 10;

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
  respostas,
}: {
  /** 1ª resposta por vendedor (só quando a coleta já existe). */
  respostas?: Map<string, RespostaVendedor> | null;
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

  // 1ª resposta: mediana acima de 15 min, ou 1 em cada 3 atendimentos passando disso.
  for (const v of pessoas) {
    const r = respostas?.get(v.key);
    if (!r || r.total < MIN_ATENDIMENTOS) continue;
    if (!(r.mediana > LIMITE_RESPOSTA_MIN) && r.acima * 3 < r.total) continue;
    avisos.push({
      tipo: "resposta",
      quem: v.name,
      texto: `${n(r.acima)} de ${n(r.total)} clientes esperaram mais de ${LIMITE_RESPOSTA_MIN} min pela 1ª resposta`,
      detalhe: Number.isNaN(r.mediana)
        ? "Nenhum atendimento respondido no período."
        : `Metade dos clientes foi respondida em até ${Math.round(r.mediana)} min (mediana).`,
      emJogo: 0,
      conta: "",
    });
  }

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
        conta: `Reservas que viriam na conversão anterior: ${n(v.oportunidades)} oportunidades × ${pct(queda.p0)} = ${n(Math.round(v.oportunidades * queda.p0))}.\nReservas feitas: ${n(v.reservas)}. Diferença: ${n(Math.round(v.oportunidades * queda.p0 - v.reservas))}.\nEm jogo: diferença × ticket médio de ${brl(ticket)} = ${brl((v.oportunidades * queda.p0 - v.reservas) * ticket)}.`,
      });

    if (ritmo && v.revenueGoal > 0 && ritmo.passados < ritmo.diasNoMes) {
      const projecao = (v.faturamento / ritmo.passados) * ritmo.diasNoMes;
      if (projecao < v.revenueGoal * FAIXA_META) {
        const restam = ritmo.diasNoMes - ritmo.passados;
        avisos.push({
          tipo: "ritmo",
          quem: v.name,
          texto: `neste ritmo, fecha ${ritmo.mes} em ${pct(projecao / v.revenueGoal)} da meta`,
          detalhe: `Projeção de ${brl(projecao)} para a meta de ${brl(v.revenueGoal)}. Para chegar lá: ${brl((v.revenueGoal - v.faturamento) / restam)} por dia.`,
          emJogo: v.revenueGoal - projecao,
          conta: `Projeção: ${brl(v.faturamento)} vendidos em ${ritmo.passados} dias ÷ ${ritmo.passados} × ${ritmo.diasNoMes} dias do mês = ${brl(projecao)}.\nEm jogo: meta de ${brl(v.revenueGoal)} − projeção = ${brl(v.revenueGoal - projecao)}.`,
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
        conta: `Em jogo: (desconto médio de ${pct(v.descontoPct)} − limite de ${pct(v.discountGoal)}) × faturamento de ${brl(v.faturamento)} = ${brl(excesso)}.\nÉ uma ordem de grandeza: o faturamento é o rack rate, não o valor bruto exato.`,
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
      conta: `Oportunidades a menos: ${n(o0)} − ${n(o1)} = ${n(o0 - o1)}.\nReservas que elas renderiam: ${n(o0 - o1)} × conversão atual de ${pct(conversao)} = ${(
        (o0 - o1) *
        conversao
      ).toLocaleString("pt-BR", {
        maximumFractionDigits: 1,
      })}.\nEm jogo: reservas × ticket médio de ${brl(equipe.ticket)} = ${brl((o0 - o1) * conversao * equipe.ticket)}.\nÉ o que entraria a mais com o mesmo volume do período anterior, não dinheiro perdido de fato.`,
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
      conta: `Reservas que viriam na conversão anterior: ${n(o1)} oportunidades × ${pct(quedaEquipe.p0)} = ${n(Math.round(o1 * quedaEquipe.p0))}.\nReservas feitas: ${n(r1)}. Diferença: ${n(Math.round(o1 * quedaEquipe.p0 - r1))}.\nEm jogo: diferença × ticket médio de ${brl(equipe.ticket)} = ${brl((o1 * quedaEquipe.p0 - r1) * equipe.ticket)}.`,
    });

  return avisos.sort((a, b) => b.emJogo - a.emJogo);
}

/** Aviso que vem da aba Objeções: cotações em que faltou carro nas datas (demanda que a frota recusou). */
export function avisoFrota(semCarro: number, ticket: number): AvisoComercial | null {
  if (semCarro < 3) return null;
  return {
    tipo: "frota",
    quem: null,
    texto: `${n(semCarro)} cotações ficaram sem carro nas datas pedidas`,
    detalhe:
      "Clientes queriam alugar e não havia carro. Categoria e mês pedidos estão no Planejamento de frota (aba Decisão).",
    emJogo: Math.round(semCarro * ticket),
    conta: `${n(semCarro)} cotações × ticket médio de ${brl(ticket)}`,
    link: { href: "/planejamento-frota", texto: "Abrir o Planejamento de frota" },
  };
}

/** Quedas do funil da tela de Marketing (avisosDoFunil), no formato do "Merece atenção". Só campanha. */
export function avisosMarketing(lista: { texto: string; detalhe: string }[]): AvisoComercial[] {
  return lista.slice(0, 2).map((a) => {
    const [canal, ...resto] = a.texto.split(": ");
    return {
      tipo: "marketing",
      quem: resto.length ? (canal ?? null) : "Marketing",
      texto: resto.length ? resto.join(": ") : a.texto,
      detalhe: a.detalhe,
      emJogo: 0,
      conta: "",
      link: { href: "/app/dashboard", texto: "Abrir o Marketing" },
    };
  });
}

/** Fila de decisões da Precificação: sugestões de urgência alta no último registro e dias sem decisão. */
export function avisoPrecificacao(
  p: { alta: number; dias_sem_decisao: number | null } | null | undefined,
): AvisoComercial | null {
  if (!p || p.alta < 1) return null;
  const parado = p.dias_sem_decisao == null || p.dias_sem_decisao >= 3;
  return {
    tipo: "precificacao",
    quem: "Precificação",
    texto: `${n(p.alta)} ${p.alta === 1 ? "sugestão urgente" : "sugestões urgentes"} na fila de decisões`,
    detalhe: parado
      ? p.dias_sem_decisao == null
        ? "Nenhuma decisão foi registrada na fila até hoje."
        : `A última decisão registrada foi há ${n(p.dias_sem_decisao)} dias.`
      : "A fila está sendo usada; vale olhar as urgentes primeiro.",
    emJogo: 0,
    conta: "",
    link: { href: "/precificacao", texto: "Abrir a fila de decisões" },
  };
}
