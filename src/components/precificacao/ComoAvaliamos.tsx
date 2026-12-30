import { Link } from "@tanstack/react-router";
import { Ajuda, AjudaItem } from "@/components/precificacao/Ajuda";
import { JANELA_PADRAO } from "@/lib/captura-categoria";
import { MAX_AGE_DAYS } from "@/lib/competitiveness";
import {
  regrasDe,
  SUBIR_MEDIO_CARROS,
  SUBIR_MEDIO_PCT,
  SUBIR_MEDIO_PP,
  SUBIR_PASSO_PCT,
} from "@/lib/decisao";
import { useRegrasPrecificacao } from "@/lib/regras-precificacao";
import { CFG, MIN_BASE_SEMANA } from "@/lib/demanda-preco";
import { DEFAULT_BANDS } from "@/lib/occupancy-pace";
import { TOL_PADRAO } from "@/lib/preco-analise";
import { FOLGA_CARROS } from "@/lib/mudancas-preco";
import { AVALIAR_APOS_DIAS } from "@/lib/resultado-decisoes";

const pct = (v: number) => `${Math.round(v * 100)}%`;
const ESPERADA =
  "o melhor dos 2 últimos anos (o de maior faturamento por carro), na mesma semana e na mesma antecedência. É meta, não previsão.";

/**
 * "Como avaliamos" de cada aba: as condições de cada avaliação num lugar só (o mesmo formato da aba Mesa e pátio), com os números
 * vindos das próprias configurações, para a explicação nunca ficar diferente da conta.
 */
export function ComoAvaliamos({ secao }: { secao: string }) {
  const d = regrasDe(useRegrasPrecificacao().data);
  const j = JANELA_PADRAO;
  if (secao === "prioridades")
    return (
      <Ajuda titulo="Como avaliamos">
        <AjudaItem nome="Período padrão">
          todas as retiradas, de hoje até a última data analisada. A lista “Hoje” traz só as que
          estão em “Agora” ou “Última chance”.
        </AjudaItem>
        <AjudaItem nome="Ocupação">
          atual contra a esperada ({ESPERADA}) Dentro = ±{TOL_PADRAO.ocupPp} p.p. ou ±
          {TOL_PADRAO.ocupCarros} carro.
        </AjudaItem>
        <AjudaItem nome="Mercado">
          nossa tarifa contra a mediana dos concorrentes (coletas de até {MAX_AGE_DAYS} dias). A
          Rentcars é pesquisada aos domingos; nos outros dias vale o domingo mais próximo. Alinhado
          = ±{d.mercadoPct}%.
        </AjudaItem>
        <AjudaItem nome="Histórico">
          nossa tarifa contra a faixa de diária que mais rendeu por carro no mesmo mês dos anos
          anteriores (±{d.histMargemPct}%).
        </AjudaItem>
        <AjudaItem nome="Baixar">
          ocupação abaixo e tarifa acima do mercado (mais forte se também acima do histórico).
        </AjudaItem>
        <AjudaItem nome="Revisar canais">
          ocupação abaixo com tarifa já alinhada ou abaixo do mercado: o preço não explica, olhar
          canais e demanda.
        </AjudaItem>
        <AjudaItem nome="Tamanho do Baixar">
          até {d.baixarMedioPp} p.p. abaixo do esperado: passo de até {d.passoMaxPct}% rumo ao
          mercado e ao histórico (&quot;Baixar pouco&quot;: até {d.baixarPoucoPct}%). De{" "}
          {d.baixarMedioPp} a {d.baixarFortePp} p.p. abaixo: pelo menos {d.baixarMedioPct}% (com{" "}
          {d.baixarMedioCarros}+ carros a menos). {d.baixarFortePp} p.p. ou mais: pelo menos{" "}
          {d.baixarFortePct}% (com {d.baixarForteCarros}+ carros). Nesses dois degraus, Revisar
          canais vira Baixar, menos quando já somos mais baratos que o mercado com cotação
          confiável.
        </AjudaItem>
        <AjudaItem nome="Pickup muito atrás">
          categoria com {Math.round(d.pickupMuitoAtras * 100)}% ou menos das reservas do ano
          anterior no mês: o Baixar sobe um degrau (Revisar canais vira Baixar {d.baixarPoucoPct}%).
        </AjudaItem>
        <AjudaItem nome="Travas do passado">
          &quot;mês que já esgotou cedo&quot; e &quot;época que lota&quot; (da própria categoria)
          seguram o Baixar, mas não a {d.travaAtrasoPp} p.p. ou mais abaixo do esperado.
        </AjudaItem>
        <AjudaItem nome="Sem cascata">
          se a nossa tarifa já mudou 5% ou mais nos últimos 5 dias no mesmo sentido, a fila espera a
          reação das reservas (Manter · aguardando reação).
        </AjudaItem>
        <AjudaItem nome="Piso de preço">
          Baixar nunca passa do piso da categoria (aba Regras) nem do mínimo histórico da época.
        </AjudaItem>
        <AjudaItem nome="Limite do desconto">
          o Baixar para no maior degrau com que ainda dá para bater o melhor ano vendendo todos os
          carros livres. Se nenhum cabe, vira Revisar canais. Quando a meta já não dá nem no preço
          de hoje, o desconto fica como a regra pede.
        </AjudaItem>
        <AjudaItem nome="Dia isolado">
          abaixo do esperado sozinho (as vizinhas no esperado): Manter, qualquer que seja o atraso.
        </AjudaItem>
        <AjudaItem nome="Mudança mínima">
          Subir ou Baixar menos de {d.minMudancaPct}% vira Manter: não muda a venda.
        </AjudaItem>
        <AjudaItem nome="Dias seguidos">
          dias seguidos da mesma categoria que pedem para baixar recebem um desconto só, com o
          limite calculado pela soma das metas e dos carros livres. Feriado e data quase esgotada
          ficam separados.
        </AjudaItem>
        <AjudaItem nome="Subir">
          vendendo à frente do melhor ano e com carro livre, mesmo já acima do mercado: pelo menos{" "}
          {SUBIR_PASSO_PCT}%, {SUBIR_MEDIO_PCT}% a partir de {SUBIR_MEDIO_PP} p.p. (com{" "}
          {SUBIR_MEDIO_CARROS}+ carros a mais) e {d.subirFortePct}% a partir de {d.subirFortePp}{" "}
          p.p. (com {d.subirForteCarros}+ carros). Só passa disso quando vai faltar pelo menos 1
          carro, e sem ficar mais de {d.mercadoMuitoPct}% acima do mercado. Vendendo no ritmo, mas
          com a diária abaixo da do melhor ano: até {SUBIR_PASSO_PCT}%, se nem o mercado nem o
          histórico pedem baixar.
        </AjudaItem>
        <AjudaItem nome="Manter">
          ocupação dentro da esperada sem diária para recuperar, ou abaixo dela com o faturamento
          previsto já no alvo do melhor ano.
        </AjudaItem>
        <AjudaItem nome="Verificar dados">sem mercado e sem histórico para comparar.</AjudaItem>
        <AjudaItem nome="Agora / Última chance">
          Agora = os próximos 14 dias costumam trazer {pct(j.agora14)} ou mais das reservas. Última
          chance = falta entrar menos de {pct(j.ultima)}. Tarde = falta {pct(j.tarde)} ou menos.
        </AjudaItem>
        <AjudaItem nome="Promoção aérea">
          passagem em promoção com ida na data: só um aviso, em “Ver detalhes”; não entra na conta.
        </AjudaItem>
        <Link
          to="/precificacao"
          search={{ aba: "documentacao" }}
          className="inline-block pt-1 font-medium text-link hover:underline"
        >
          Ver a lógica completa na Documentação
        </Link>
      </Ajuda>
    );
  if (secao === "resultados")
    return (
      <Ajuda titulo="Como avaliamos">
        <AjudaItem nome="O que entrou">
          reservas feitas a partir do dia seguinte ao Aplicar no HQ, menos as canceladas.
        </AjudaItem>
        <AjudaItem nome="Previsto">
          o que o ano mais parecido vendeu nos mesmos dias, ao preço antigo, ajustado pelo ritmo da
          categoria nas datas em que ninguém mexeu.
        </AjudaItem>
        <AjudaItem nome="Funcionou">
          rendeu mais que o previsto, com folga de {FOLGA_CARROS} carro por data. Conferido{" "}
          {AVALIAR_APOS_DIAS} dias depois, ou na retirada.
        </AjudaItem>
        <AjudaItem nome="Dentro do previsto">
          a diferença é menor que essa folga: pode ser acaso, não o preço.
        </AjudaItem>
        <AjudaItem nome="Leitura">
          é uma estimativa: a procura também muda sozinha, não só pelo preço.
        </AjudaItem>
      </Ajuda>
    );
  if (secao === "gestao")
    return (
      <Ajuda titulo="Como avaliamos">
        <AjudaItem nome="Esperada">{ESPERADA}</AjudaItem>
        <AjudaItem nome="Gap">ocupação atual − esperada, em p.p.</AjudaItem>
        <AjudaItem nome="Cores">
          dentro = ±{DEFAULT_BANDS.mild} p.p.; abaixo/acima = além disso; muito = além de ±
          {DEFAULT_BANDS.strong} p.p.
        </AjudaItem>
        <AjudaItem nome="Diagnóstico">
          cruza ocupação, diária contra a do ano de referência (±{TOL_PADRAO.precoPct}%) e ritmo dos
          últimos 14 dias (±{TOL_PADRAO.ritmoPct}%).
        </AjudaItem>
      </Ajuda>
    );
  if (secao === "faixa-preco")
    return (
      <Ajuda titulo="Como avaliamos">
        <AjudaItem nome="Cada ponto">
          uma data passada: diária média final contra faturamento por carro.
        </AjudaItem>
        <AjudaItem nome="Melhor faixa">
          a faixa de diária com maior faturamento por carro, entre as que têm o mínimo de datas.
        </AjudaItem>
        <AjudaItem nome="Cuidado">
          compare dentro da mesma época: misturando meses, a faixa mais cara ganha porque é a dos
          picos.
        </AjudaItem>
      </Ajuda>
    );
  if (secao === "competitividade")
    return (
      <Ajuda titulo="Como avaliamos">
        <AjudaItem nome="Mercado">
          mediana das locadoras com modelo pareado à categoria, coletas de até {MAX_AGE_DAYS} dias,
          na mesma moeda. A Rentcars é pesquisada aos domingos; nos outros dias vale o domingo mais
          próximo (o balão de cada cotação diz qual).
        </AjudaItem>
        <AjudaItem nome="Posição">alinhado = ±{d.mercadoPct}%, a mesma faixa da fila.</AjudaItem>
        <AjudaItem nome="Preço de cada locadora">
          o modelo mais barato dela na categoria (Allycar Fullsize: média dos modelos).
        </AjudaItem>
        <AjudaItem nome="Fora da comparação">modelos sem categoria nossa equivalente.</AjudaItem>
      </Ajuda>
    );
  if (secao === "demanda")
    return (
      <Ajuda titulo="Como avaliamos">
        <AjudaItem nome="Pickup">
          reservas já feitas contra o ano passado na mesma data. Mês: base mínima de {CFG.minBase}{" "}
          reservas; semana: {MIN_BASE_SEMANA}.
        </AjudaItem>
        <AjudaItem nome="ADR">diária média paga, com desconto, sem taxas e extras.</AjudaItem>
        <AjudaItem nome="Procura × preço">
          cada mês contra a média dos 12 meses em volta dele (sem a distorção do crescimento). Preço
          subindo menos que a procura no pico = espaço para cobrar mais.
        </AjudaItem>
      </Ajuda>
    );
  return null;
}
