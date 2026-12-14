import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Minus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CorpoDecisao, TituloDecisao } from "@/components/precificacao/LeituraDecisao";
import { JANELA_PADRAO } from "@/lib/captura-categoria";
import { MAX_AGE_DAYS } from "@/lib/competitiveness";
import { JANELA_MUDANCA_DIAS } from "@/lib/competitive-data";
import {
  ACAO_TXT,
  agruparBlocos,
  dataCurta,
  decidir,
  dinheiro,
  EPOCA_LOTA_MIN,
  grupoDe,
  PESO_CONFIANCA,
  pisoBaixar,
  regraAcao,
  regrasDe,
  SUBIR_MEDIO_PCT,
  SUBIR_MEDIO_PP,
  SUBIR_PASSO_PCT,
  tetoVendendoTudo,
  type GrupoAcao,
  type SinalHist,
  type SinalMerc,
} from "@/lib/decisao";
import { ACAO_MESA_PADRAO } from "@/lib/dinheiro-mesa";
import {
  GRUPOS_DOC,
  levaA,
  SECOES_DOC,
  secaoDoc,
  trecho,
  type SecaoDocId,
} from "@/lib/documentacao";
import { EXEMPLO, EXEMPLO_DADOS_DE } from "@/lib/documentacao-exemplo";
import { MUDANCA_MAX } from "@/lib/hq-precos";
import { lerDecisao } from "@/lib/leitura-decisao";
import { META_TOLERANCIA, SUBIR_MAX_PCT, SUBIR_MIN_USD } from "@/lib/meta-faturamento";
import { JANELA_RAIO } from "@/lib/occupancy-pace";
import { CONFIG_PADRAO } from "@/lib/padrao-aceite";
import { TOL_PADRAO } from "@/lib/preco-analise";
import { DEFAULT_CRIT } from "@/lib/prioridades";
import { useRegrasPrecificacao } from "@/lib/regras-precificacao";
import { AVALIAR_APOS_DIAS, FECHOU_PP, PERDEU_PP } from "@/lib/resultado-decisoes";

/** Abas que a documentação abre (as chaves do menu da Precificação). */
export type AbaDoc =
  | "prioridades"
  | "resultados"
  | "gestao"
  | "faixa-preco"
  | "mesa"
  | "competitividade"
  | "demanda"
  | "regras";

const pct = (v: number) => `${Math.round(v * 100)}%`;
const COR: Record<GrupoAcao, string> = {
  baixar: "text-info",
  subir: "text-success",
  manter: "text-foreground",
  "acao-comercial": "text-warning",
  verificar: "text-muted-foreground",
};
const ICONE = {
  baixar: ArrowDown,
  subir: ArrowUp,
  manter: Minus,
  "acao-comercial": Minus,
  verificar: Minus,
};

function Acao({ g, children }: { g: GrupoAcao; children: ReactNode }) {
  const Icone = ICONE[g];
  return (
    <span className={`inline-flex items-baseline gap-1 font-medium ${COR[g]}`}>
      <Icone className="size-3.5 shrink-0 self-center" aria-hidden />
      {children}
    </span>
  );
}

function Tabela({
  legenda,
  colunas,
  linhas,
}: {
  legenda: string;
  colunas: ReactNode[];
  linhas: ReactNode[][];
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[34rem] text-left text-sm">
        <caption className="sr-only">{legenda}</caption>
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            {colunas.map((c, i) => (
              <th key={i} scope="col" className="px-3 py-2 font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {linhas.map((l, i) => (
            <tr key={i} className="align-top">
              {l.map((c, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className="px-3 py-2.5 font-medium">
                    {c}
                  </th>
                ) : (
                  <td key={j} className="px-3 py-2.5">
                    {c}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Conta em uma linha: o resultado e as partes que o formam. */
function Conta({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg bg-muted/50 px-4 py-3 text-sm font-medium tabular-nums">{children}</p>
  );
}

function Passos({ itens }: { itens: { nome: string; texto: ReactNode }[] }) {
  return (
    <ol className="divide-y divide-border border-y border-border">
      {itens.map((x, i) => (
        <li
          key={x.nome}
          className="grid items-baseline gap-x-4 gap-y-1 py-3 sm:grid-cols-[1.5rem_11rem_1fr]"
        >
          <span className="hidden text-sm tabular-nums text-muted-foreground sm:block">
            {i + 1}
          </span>
          <span className="font-medium">
            <span className="tabular-nums text-muted-foreground sm:hidden">{i + 1}. </span>
            {x.nome}
          </span>
          <span className="text-foreground/85">{x.texto}</span>
        </li>
      ))}
    </ol>
  );
}

function Termos({ itens }: { itens: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-border border-y border-border">
      {itens.map(([t, x]) => (
        <div key={t} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[12rem_1fr]">
          <dt className="font-medium">{t}</dt>
          <dd className="text-foreground/85">{x}</dd>
        </div>
      ))}
    </dl>
  );
}

type Ir = (id: SecaoDocId) => void;

function Ligacao({ id, ir, children }: { id: SecaoDocId; ir: Ir; children?: ReactNode }) {
  return (
    <a
      href={`#${id}`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        ir(id);
      }}
      className="rounded-sm text-link underline decoration-link/40 underline-offset-4 hover:decoration-link focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      {children ?? secaoDoc(id).titulo}
    </a>
  );
}

/** O caminho inteiro, do dado à fila: cada parada leva à seção que a explica. */
const CAMINHO: { pergunta: string; ids: SecaoDocId[] }[] = [
  { pergunta: "Quanto queremos faturar?", ids: ["meta"] },
  { pergunta: "Onde vamos terminar assim?", ids: ["previsto"] },
  { pergunta: "O que os sinais dizem?", ids: ["ocupacao", "mercado", "historico"] },
  { pergunta: "Mexe no preço?", ids: ["decisao", "ritmo", "baixar"] },
  { pergunta: "Quanto?", ids: ["desconto", "aumento", "travas"] },
  { pergunta: "Qual vem primeiro?", ids: ["quando", "confianca", "fila"] },
];

function Caminho({ ir }: { ir: Ir }) {
  return (
    <ol className="grid overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2 xl:grid-cols-3">
      {CAMINHO.map((p, i) => (
        <li
          key={p.pergunta}
          className="relative -mb-px -mr-px flex flex-col gap-2 border-b border-r border-border p-4"
        >
          <span className="flex items-center gap-2 font-semibold">
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs tabular-nums text-primary-foreground">
              {i + 1}
            </span>
            {p.pergunta}
            {i < CAMINHO.length - 1 ? (
              <ArrowRight className="ml-auto size-4 text-muted-foreground" aria-hidden />
            ) : null}
          </span>
          <span className="flex flex-col items-start gap-1 pl-8 text-sm">
            {p.ids.map((id) => (
              <Ligacao key={id} id={id} ir={ir} />
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}

const MERC: [SinalMerc, string][] = [
  ["acima", "Mais caros que o mercado"],
  ["alinhado", "No preço do mercado"],
  ["abaixo", "Mais baratos que o mercado"],
];
const HIST: [SinalHist, string][] = [
  ["acima", "Acima da nossa melhor faixa"],
  ["dentro", "Dentro da melhor faixa"],
  ["abaixo", "Abaixo da melhor faixa"],
];

function Conteudo({
  id,
  d,
  ir,
}: {
  id: SecaoDocId;
  d: ReturnType<typeof regrasDe>;
  ir: Ir;
}): ReactNode {
  const j = JANELA_PADRAO;
  const L = (x: SecaoDocId, t: string) => (
    <Ligacao id={x} ir={ir}>
      {t}
    </Ligacao>
  );
  switch (id) {
    case "objetivo":
      return (
        <>
          <p>
            Lotar barato e vender caro com carro parado são dois jeitos de perder dinheiro. Para
            comparar os dois na mesma régua, usamos um número só:
          </p>
          <Conta>
            Faturamento por carro por dia = valor das diárias do dia ÷ carros da categoria na frota
          </Conta>
          <p>
            Ele divide pela frota toda, inclusive pelos carros parados. Com 18 carros, 9 alugados a
            US$ 60 rendem US$ 30 por carro. É o mesmo que 15 alugados a US$ 36.
          </p>
          <p>
            A comparação é sempre dentro da mesma categoria e da mesma época. E a resposta é sempre
            uma de três: baixar, manter ou subir o preço.
          </p>
        </>
      );
    case "dados":
      return (
        <>
          <Tabela
            legenda="Fontes de dados da precificação"
            colunas={["Dado", "De onde vem", "Quando atualiza", "Onde é usado"]}
            linhas={[
              [
                "Reservas, diárias pagas e frota",
                "HQ, desde 2024",
                "Toda madrugada, ou no botão Sincronizar",
                <>
                  {L("meta", "Meta")}, {L("previsto", "previsto")} e {L("ocupacao", "ocupação")}
                </>,
              ],
              [
                "Nossa tarifa",
                "Nosso site e tabela do HQ",
                "Nas coletas de preço",
                <>Ponto de partida de toda sugestão</>,
              ],
              [
                "Preço dos concorrentes",
                "Site de cada locadora e, para as grandes, a Rentcars",
                `2 coletas por dia. Cada preço vale por até ${MAX_AGE_DAYS} dias`,
                L("mercado", "Mercado"),
              ],
              [
                "Reservas da categoria no mês",
                "HQ, aba Demanda & Preço",
                "Com as reservas",
                <>
                  {L("desconto", "Desconto")} e {L("confianca", "confiança")}
                </>,
              ],
            ]}
          />
          <p>
            A tarifa do site e o valor que o cliente paga são diferentes, por causa de descontos e
            canais. O sistema mede essa diferença em cada categoria e converte antes de comparar.
            Assim a tarifa nunca é comparada direto com o valor pago.
          </p>
        </>
      );
    case "meta":
      return (
        <>
          <p>
            Para cada data olhamos o mesmo período nos 2 anos anteriores: a data e os {JANELA_RAIO}{" "}
            dias antes e depois, no mesmo dia da semana. O ano com maior faturamento por carro vira
            a meta.
          </p>
          <p>
            O ano escolhido pode ter vendido menos carros. Um caso real, do Midsize em fevereiro:
            2025 vendeu 16 de 18 carros e rendeu US$ 48 por carro. 2026 vendeu 10 de 18 e rendeu US$
            55. A meta é 2026.
          </p>
          <p>
            Em feriados que mudam de data, como Carnaval e Semana Santa, comparamos com o mesmo dia
            do feriado, não com o mesmo dia do calendário.
          </p>
          <p>
            Esse mesmo ano também serve de referência no {L("ocupacao", "sinal de ocupação")}. As
            duas contas usam sempre o mesmo ano.
          </p>
        </>
      );
    case "previsto":
      return (
        <>
          <Conta>
            Previsto = já reservado + carros que ainda costumam entrar × diária que o cliente paga
            hoje
          </Conta>
          <p>
            Para saber quantos carros ainda entram, vemos qual dos 2 anos anteriores vendia mais
            parecido com agora, e quanto ele vendeu desta altura até a data. Se os dois estão quase
            iguais, usamos a média.
          </p>
          <p>
            O previsto responde a uma pergunta só: <b>e se eu não mexer no preço?</b> Ele não conta
            os carros a mais que um desconto traria. Por isso o cartão de baixar mostra, em “Se
            baixar”, quanto daria com os mesmos carros, com 2 a mais e com todos vendidos.
          </p>
          <p>
            Essa quantidade de carros é a única do sistema: a {L("fila", "fila")} usa a mesma para
            calcular o dinheiro em jogo.
          </p>
          <h4 className="pt-2 font-semibold">
            Por que {pct(1 - META_TOLERANCIA)} da meta já segura o preço
          </h4>
          <p>
            A {L("meta", "meta")} continua sendo 100%. Mas, quando vendemos menos carros que o
            melhor ano e o previsto já chega a {pct(1 - META_TOLERANCIA)} dela, não baixamos.
          </p>
          <p>
            Exemplo: a meta é US$ 60 por carro e o previsto é US$ 57. Faltam US$ 3. Para buscá-los
            com desconto, todos os carros que ainda vão entrar pagariam menos, e poderíamos terminar
            abaixo dos US$ 57. Tão perto da meta, o desconto arrisca mais do que pode trazer.
          </p>
        </>
      );
    case "ocupacao":
      return (
        <>
          <p>
            Comparamos os carros vendidos hoje com os que o ano da {L("meta", "meta")} tinha vendido
            quando faltavam os mesmos dias. Faltando 50 dias, comparamos com o que ele tinha 50 dias
            antes, não com o resultado final.
          </p>
          <Termos
            itens={[
              [
                "No ritmo",
                `Diferença de até ${TOL_PADRAO.ocupPp} pontos percentuais, ou de até ${TOL_PADRAO.ocupCarros} carro. Vale o maior dos dois, para frota pequena não disparar alarme por um carro.`,
              ],
              ["Atrás", "Vendeu menos que isso. Pede para baixar."],
              ["À frente", "Vendeu mais que isso. Pede para subir."],
            ]}
          />
        </>
      );
    case "mercado":
      return (
        <>
          <p>
            De cada locadora pegamos o modelo equivalente mais barato. Depois ordenamos os preços e
            usamos o do meio (a mediana), para uma oferta fora da curva não puxar a conta.
          </p>
          <Termos
            itens={[
              ["No preço do mercado", `Até ${d.mercadoPct}% de diferença. Não pede mudança.`],
              ["Mais caros", "Acima disso. Pede para baixar."],
              ["Mais baratos", "Abaixo disso. Pede para subir."],
            ]}
          />
          <p>
            Com menos de {d.minConcorrentes} concorrentes ou coleta com mais de {d.idadeMaxDias}{" "}
            dias, a cotação não é confiável. O sinal ainda pede baixar ou subir, mas o preço do
            mercado pesa menos no tamanho da mudança. Veja {L("aberto", "o que ainda não fecha")}.
          </p>
        </>
      );
    case "historico":
      return (
        <>
          <p>
            Juntamos as datas passadas da mesma categoria e do mesmo mês em faixas de US${" "}
            {d.histLargura} de diária. A melhor faixa é a que mais rendeu por carro, desde que tenha
            pelo menos {d.histMinDatas} datas. Se o mês tem pouca venda, usamos as datas da mesma
            temporada.
          </p>
          <p>
            A nossa tarifa está “dentro” quando fica nessa faixa, com folga de {d.histMargemPct}%
            para cada lado. Acima pede para baixar, abaixo pede para subir.
          </p>
        </>
      );
    case "decisao":
      return (
        <>
          <p>
            São duas perguntas. A {L("ocupacao", "ocupação")} está atrás, no ritmo ou à frente? E o{" "}
            {L("previsto", "previsto")} chega à {L("meta", "meta")}?
          </p>
          <Tabela
            legenda="Decisão pela ocupação e pelo faturamento previsto"
            colunas={["Ocupação", "Previsto não chega à meta", "Previsto chega à meta"]}
            linhas={[
              [
                "Atrás",
                <>
                  <Acao g="baixar">Baixar</Acao> ou <Acao g="acao-comercial">revisar canais</Acao>
                  <br />
                  {L("baixar", "Como escolher entre os dois")}
                </>,
                <>
                  <Acao g="manter">Manter</Acao>
                  <br />
                  Menos carros, mas a diária compensa
                </>,
              ],
              [
                "No ritmo",
                <>
                  <Acao g="subir">Subir pouco</Acao> ou <Acao g="manter">manter</Acao>
                  <br />
                  Depende do que falta: {L("ritmo", "diária ou carros")}
                </>,
                <>
                  <Acao g="manter">Manter</Acao>
                  <br />
                  Está tudo certo
                </>,
              ],
              [
                "À frente",
                <>
                  <Acao g="subir">Subir</Acao>
                  <br />
                  Está saindo barato: a procura aguenta mais
                </>,
                <>
                  <Acao g="subir">Subir</Acao>
                  <br />
                  Sobra procura para os carros que restam
                </>,
              ],
            ]}
          />
          <p>
            À frente, subimos mesmo já sendo mais caros que o mercado: se está vendendo assim, o
            cliente está aceitando o preço. Sem carro livre, mantemos, porque não há o que vender.
          </p>
          <p>
            Três situações saem do quadro quando a ocupação está no ritmo: época que costuma lotar e
            mês que já esgotou cedo podem pedir para subir mesmo com a meta no alvo (
            {L("travas", "ver regras")}), e preço bem acima do mercado e do nosso histórico pode
            pedir para baixar um pouco.
          </p>
          <p>
            Categoria que não vendeu nesta época nos anos anteriores não tem meta. Nesse caso o
            cartão pede para conferir e decidir olhando o mercado.
          </p>
        </>
      );
    case "ritmo": {
      const casos: [string, ReactNode, ReactNode][] = [
        [
          "Vamos vender a mesma quantidade de carros, cobrando menos que o melhor ano",
          <Acao key="a" g="subir">
            Subir até {SUBIR_PASSO_PCT}%
          </Acao>,
          "Vender igual e faturar menos é diária baixa",
        ],
        [
          "A previsão é terminar com menos carros",
          <Acao key="b" g="manter">
            Manter
          </Acao>,
          "Falta venda. Preço maior afastaria mais clientes",
        ],
        [
          "A diária de hoje já é a do melhor ano",
          <Acao key="c" g="manter">
            Manter
          </Acao>,
          "A diferença vem de reservas antigas, mais baratas, ou de um carro a menos",
        ],
        [
          "Já somos mais caros que o mercado, ou acima da nossa melhor faixa",
          <Acao key="d" g="manter">
            Manter
          </Acao>,
          "A venda está só no ritmo: subir poderia travar",
        ],
        [
          "Não há carro livre",
          <Acao key="e" g="manter">
            Manter
          </Acao>,
          "Não há o que vender mais caro",
        ],
      ];
      return (
        <>
          <p>
            Chegamos aqui com a {L("ocupacao", "ocupação")} no ritmo e o {L("previsto", "previsto")}{" "}
            abaixo da {L("meta", "meta")}. O faturamento por carro é a quantidade vendida vezes a
            diária, então falta quantidade, diária ou as duas. Para saber, calculamos:
          </p>
          <Conta>
            Diária do melhor ano = faturamento por carro ÷ ocupação com que ele terminou
          </Conta>
          <p>
            Exemplo: o melhor ano rendeu US$ 134 por carro e terminou com 93% da frota alugada. Cada
            carro alugado pagou US$ 144. Se hoje o cliente paga US$ 126, estamos vendendo mais
            barato.
          </p>
          <Tabela
            legenda="O que fazer com a ocupação no ritmo e o previsto abaixo da meta"
            colunas={["O que está acontecendo", "Decisão", "Por quê"]}
            linhas={casos}
          />
          <p>
            “Mesma quantidade” aceita até 1 carro ou 5% da frota de diferença, o que for maior. O
            aumento vai em direção à diária do melhor ano e nunca passa dela. É menor que o de quem
            está à frente, porque aqui a procura não está sobrando.
          </p>
          <p>
            Se depois do aumento a venda sair do ritmo, a data passa para “atrás” e a decisão é
            refeita por {L("baixar", "baixar ou revisar canais")}.
          </p>
        </>
      );
    }
    case "baixar":
      return (
        <>
          <p>
            Chegamos aqui com a ocupação atrás e o previsto abaixo da meta. A pergunta agora é se o
            preço é o culpado. Cruzamos {L("mercado", "mercado")} e {L("historico", "histórico")}:
          </p>
          <Tabela
            legenda="Ação com a ocupação atrás, por mercado e histórico"
            colunas={["Nossa tarifa está", ...HIST.map(([, t]) => t)]}
            linhas={MERC.map(([m, t]) => [
              t,
              ...HIST.map(([h]) => {
                const a = regraAcao("abaixo", m, h).acao;
                return (
                  <Acao key={h} g={grupoDe(a)}>
                    {a === "baixar-pouco" ? `Baixar até ${d.baixarPoucoPct}%` : ACAO_TXT[a]}
                  </Acao>
                );
              }),
            ])}
          />
          <p>
            <b>Revisar canais</b> quer dizer manter o preço e procurar o problema em outro lugar:
            anúncio, disponibilidade no site e nas agências, restrição travando a venda.
          </p>
          <p>
            <b>O atraso grande muda a tabela.</b> Com {d.baixarMedioPp} pontos ou mais de atraso,
            “revisar canais” vira “baixar”. A exceção é quando já somos mais baratos que o mercado,
            com cotação confiável: aí continua em revisar canais, porque baixar só perderia receita.
          </p>
          <p>
            Sem cotação, o mercado conta como alinhado. Sem histórico, a tarifa conta como dentro da
            faixa. Sem os dois, o cartão pede para conferir.
          </p>
        </>
      );
    case "desconto": {
      const casos = [
        [`Até ${d.baixarMedioPp} pontos`, null],
        [
          `De ${d.baixarMedioPp} a ${d.baixarFortePp} pontos, com ${d.baixarMedioCarros} carros a menos ou mais`,
          pisoBaixar(-d.baixarMedioPp, null, null, d),
        ],
        [
          `${d.baixarFortePp} pontos ou mais, com ${d.baixarForteCarros} carros a menos ou mais`,
          pisoBaixar(-d.baixarFortePp, null, null, d),
        ],
      ] as const;
      return (
        <>
          <p>
            O tamanho sai do atraso da {L("ocupacao", "ocupação")}. Passo pequeno em atraso grande
            não muda a venda.
          </p>
          <Tabela
            legenda="Desconto pelo atraso da ocupação"
            colunas={["Atraso", "Desconto"]}
            linhas={casos.map(([a, p]) => [
              a,
              p == null
                ? `Até ${d.passoMaxPct}%, em direção ao mercado e à nossa melhor faixa`
                : `Pelo menos ${p}%`,
            ])}
          />
          <p>
            Se as reservas da categoria no mês estão em {pct(d.pickupMuitoAtras)} ou menos do ano
            anterior, o desconto sobe um degrau.
          </p>
          <h4 className="pt-2 font-semibold">Dias seguidos, um desconto só</h4>
          <p>
            Dias seguidos da mesma categoria que pedem para baixar formam um grupo e recebem o mesmo
            desconto: a média do que cada dia pediria. Quem tem mais carro livre pesa mais.
          </p>
          <p>
            Um dia fica fora do grupo quando é diferente: feriado ou evento ao lado de dia comum, ou
            data quase esgotada, com 1 carro livre ou até 10% da frota. O piso de preço continua
            valendo para cada data.
          </p>
          <h4 className="pt-2 font-semibold">O limite: a meta precisa continuar possível</h4>
          <p>
            Antes de sugerir, fazemos uma conta: se eu vender <b>todos</b> os carros livres com esse
            desconto, bato a {L("meta", "meta")}? No grupo, somamos as metas e os carros livres de
            todos os dias. Se não bate, o desconto desce para o maior destes com que ainda dá:{" "}
            {d.baixarFortePct}%, {d.baixarMedioPct}%, {d.baixarPoucoPct}% ou {d.minMudancaPct}%.
          </p>
          <Termos
            itens={[
              ["Nenhum desconto cabe", "Vira manter o preço e revisar canais."],
              [
                "Nem no preço de hoje dá",
                "O desconto fica como a regra pediu: a meta já não é possível, mas ainda dá para diminuir a diferença.",
              ],
            ]}
          />
          <h4 className="pt-2 font-semibold">Quantos carros o desconto traz</h4>
          <p>
            Em “Ver detalhes”, o cartão estima os carros a mais e compara com quantos são precisos
            para o desconto se pagar. A conta usa a reação que a categoria já teve a mudanças de
            preço, e só aparece quando essa medida é estável. Senão, o cartão diz “ainda sem dados
            para prever”.
          </p>
          <p>
            É uma informação para você decidir. Ela não muda a sugestão nem o tamanho do desconto.
          </p>
        </>
      );
    }
    case "aumento":
      return (
        <>
          <p>
            <b>Vendendo à frente do melhor ano</b>, o tamanho sai do adiantamento da{" "}
            {L("ocupacao", "ocupação")}:
          </p>
          <Tabela
            legenda="Aumento pelo adiantamento da ocupação"
            colunas={["Adiantamento", "Aumento de pelo menos"]}
            linhas={[
              [`Até ${SUBIR_MEDIO_PP} pontos`, `${SUBIR_PASSO_PCT}%`],
              [`De ${SUBIR_MEDIO_PP} a ${d.subirFortePp} pontos`, `${SUBIR_MEDIO_PCT}%`],
              [`${d.subirFortePp} pontos ou mais`, `${d.subirFortePct}%`],
            ]}
          />
          <p>
            <b>Quando vai faltar carro</b>, ou seja, quando o ritmo aponta mais procura do que
            frota, o aumento pode ser maior. Nas categorias em que conhecemos a reação do cliente ao
            preço, subimos até a procura caber na frota. Nas outras, vamos até o que os 10% que mais
            pagaram já pagaram nesta época, ou até o preço do mercado, o que for maior.
          </p>
          <p>
            À frente, todo aumento é de pelo menos US$ {SUBIR_MIN_USD} e no máximo {SUBIR_MAX_PCT}%
            de uma vez. Se continuar vendendo à frente, a próxima rodada sobe de novo.
          </p>
          <p>
            <b>Vendendo no ritmo, mas mais barato que o melhor ano</b>, o aumento é de{" "}
            {d.minMudancaPct}% a {SUBIR_PASSO_PCT}%, até a diária daquele ano.{" "}
            {L("ritmo", "Ver quando vale")}.
          </p>
        </>
      );
    case "travas":
      return (
        <>
          <p>
            Depois de calculado o tamanho, estas regras são conferidas em ordem. A de baixo pode
            mudar o que a de cima decidiu.
          </p>
          <Passos
            itens={[
              {
                nome: "Mês que já esgotou cedo",
                texto: (
                  <>
                    Se esgotou antes da hora em {ACAO_MESA_PADRAO.minAnos} anos ou mais, não
                    baixamos. Com {d.travaAtrasoPp} pontos ou mais de atraso, a trava solta. Se a
                    data está vendendo bem acima do normal para esta altura, sugerimos subir.{" "}
                  </>
                ),
              },
              {
                nome: "Época que lota",
                texto: (
                  <>
                    Quinzena em que a categoria costuma passar de {pct(EPOCA_LOTA_MIN)} de ocupação:
                    mesma regra. Se a data está no ritmo e o preço não está alto, sugerimos subir um
                    pouco.
                  </>
                ),
              },
              {
                nome: "Dia isolado",
                texto: (
                  <>
                    Se menos de {pct(DEFAULT_CRIT.vizFrac)} das datas vizinhas (
                    {DEFAULT_CRIT.vizRaio} antes e {DEFAULT_CRIT.vizRaio} depois) também estão
                    atrás, é caso pontual: manter, com qualquer atraso.
                  </>
                ),
              },
              {
                nome: "Desconto pelo atraso",
                texto: <>Os degraus de {L("desconto", "quanto baixar")} entram aqui.</>,
              },
              {
                nome: "Piso de preço",
                texto: (
                  <>
                    Não baixamos além do piso da categoria (aba Regras) nem do mínimo histórico da
                    época. Com {d.travaAtrasoPp} pontos ou mais de atraso, só vale o da categoria.
                  </>
                ),
              },
              {
                nome: "Mudança recente",
                texto: (
                  <>
                    Se a tarifa já mudou 5% ou mais no mesmo sentido nos últimos{" "}
                    {JANELA_MUDANCA_DIAS} dias, esperamos o efeito antes de mexer de novo.
                  </>
                ),
              },
              {
                nome: "Limite da meta",
                texto: (
                  <>
                    O desconto para no ponto em que a meta ainda é possível.{" "}
                    {L("desconto", "Ver a conta")}.
                  </>
                ),
              },
              {
                nome: "Mudança mínima",
                texto: <>Menos de {d.minMudancaPct}% vira manter: não muda a venda.</>,
              },
            ]}
          />
        </>
      );
    case "quando":
      return (
        <>
          <p>
            Cada categoria tem seu costume: em alguns meses o cliente reserva cedo, em outros em
            cima da hora. A média das datas já encerradas mostra <b>quando</b> as reservas entram.{" "}
            <b>Quantos</b> carros entram vem sempre do {L("previsto", "previsto")}.
          </p>
          <Tabela
            legenda="Janelas de ação"
            colunas={["Situação", "Quando", "Onde aparece"]}
            linhas={[
              [
                "Cedo",
                `Os próximos 14 dias trazem menos de ${pct(j.agora14)} das reservas`,
                "Ainda cedo",
              ],
              [
                "Agora",
                `Os próximos 14 dias trazem ${pct(j.agora14)} ou mais`,
                <b key="a">Decidir hoje</b>,
              ],
              [
                "Última chance",
                `Falta entrar menos de ${pct(j.ultima)}`,
                <b key="u">Decidir hoje</b>,
              ],
              ["Tarde", `Falta entrar ${pct(j.tarde)} ou menos`, "Fora da lista do dia"],
            ]}
          />
        </>
      );
    case "confianca":
      return (
        <>
          <p>
            Compara a {L("decisao", "decisão")} com os três sinais. Ela não muda a decisão: muda a
            posição na fila.
          </p>
          <Tabela
            legenda="Níveis de confiança e peso na fila"
            colunas={["Confiança", "Quando", "Peso na ordem"]}
            linhas={[
              ["Alta", "Os três sinais sustentam a decisão", pct(PESO_CONFIANCA.alta)],
              ["Média", "Um sinal falta ou não ajuda a decidir", pct(PESO_CONFIANCA.media)],
              ["Baixa", "Um sinal aponta para o lado contrário", pct(PESO_CONFIANCA.baixa)],
            ]}
          />
          <p>
            Quando uma {L("travas", "trava")} segura o preço, a confiança é média. As reservas da
            categoria no mês também contam. Se vamos baixar, mas a categoria vende pelo menos{" "}
            {pct(d.pickupTol)} mais que no ano passado, a confiança cai para baixa. Se elas apontam
            para o mesmo lado da decisão, uma confiança média sobe para alta.
          </p>
        </>
      );
    case "fila":
      return (
        <>
          <p>
            O cartão mostra dois valores. Em cima, quanto falta para a {L("meta", "meta")} somando a
            frota e os dias. Embaixo, a parte que depende das vendas dos próximos 14 dias. É o valor
            de baixo que ordena a fila.
          </p>
          <Conta>
            Valor de baixo = o que falta para a meta, limitado aos carros que ainda devem entrar ×
            parte das reservas que entra em 14 dias
          </Conta>
          <p>
            Os carros que ainda devem entrar são os mesmos do {L("previsto", "previsto")}. Em baixar
            e revisar canais contamos pelo menos 1 carro livre, porque a ação busca justamente uma
            venda além do previsto.
          </p>
          <p>
            Em “subir” conta só o aumento, porque a tarifa atual entraria de qualquer jeito. Por
            isso as subidas costumam ficar mais abaixo.
          </p>
          <p>Esse valor vezes o peso da {L("confianca", "confiança")} dá a posição e o nível:</p>
          <Termos
            itens={[
              ["Crítica", `US$ ${d.jogoAlto} ou mais`],
              ["Atenção", `Abaixo de US$ ${d.jogoAlto}, ainda com ação para decidir`],
              [
                "Monitorar",
                "Sem ação agora: ainda cedo, tarde demais, dia isolado ou dado a conferir",
              ],
            ]}
          />
          <p>
            <b>A fila aprende com você.</b> Depois de {CONFIG_PADRAO.minDecisoes} decisões do mesmo
            tipo, as que você costuma aceitar sobem e as que costuma ignorar descem. Isso muda a
            ordem e pode ajustar o preço sugerido, sempre com aviso no cartão.
          </p>
        </>
      );
    case "cartao":
      return (
        <Termos
          itens={[
            [
              "Baixar 9%",
              <>
                A decisão e a tarifa de hoje para a sugerida.{" "}
                {L("decisao", "De onde sai a decisão")}
              </>,
            ],
            [
              "Faltam US$ X para a meta",
              <>
                A distância no cartão inteiro, e a parte que se decide agora.{" "}
                {L("fila", "Como é calculado")}
              </>,
            ],
            [
              "Hoje, Previsto, Meta",
              <>
                Faturamento por carro por dia: já reservado, {L("previsto", "onde vai terminar")} e{" "}
                {L("meta", "melhor ano")}.
              </>,
            ],
            [
              "Ocupação, Mercado, Histórico",
              <>
                O que cada sinal pede, sozinho. Clique no nome para abrir a aba com os números
                daquela data. Âmbar quer dizer que o sinal discorda da decisão.
              </>,
            ],
            [
              "A frase de conclusão",
              "Em Ver detalhes: a conta que fecha a decisão, o que precisa acontecer.",
            ],
            [
              "Por que este %",
              <>
                O que o atraso pediu e, se parou antes, o motivo.{" "}
                {L("desconto", "Degraus e limite")}
              </>,
            ],
            [
              "Promoção aérea",
              "Em Ver detalhes: passagem para Orlando ou Miami em promoção nessas datas. É só um aviso, não entra na conta. A lista fica em Demanda & Preço.",
            ],
            [
              "Vários dias no mesmo cartão",
              "Datas seguidas com a mesma decisão e o mesmo %. Os números são a média dos dias.",
            ],
          ]}
        />
      );
    case "exemplo":
      return <Exemplo d={d} ir={ir} />;
    case "depois":
      return (
        <>
          <Termos
            itens={[
              [
                "Aplicar no HQ",
                `Mostra cada data com o preço atual e o novo, e só muda depois da sua confirmação. Reservas já feitas não mudam. Mudança acima de ${Math.round(MUDANCA_MAX * 100)}% de uma vez não é enviada.`,
              ],
              [
                "Outro preço",
                "Você escolhe o valor. A fila registra a diferença e aprende com ela.",
              ],
              ["Não vou mexer", "Também fica registrado, e ajuda a fila a aprender."],
            ]}
          />
          <p>
            Depois de {AVALIAR_APOS_DIAS} dias, a aba Resultados confere a ocupação contra a
            esperada. Um “baixar” deu certo se a diferença melhorou {FECHOU_PP} pontos ou mais. Um
            “subir” deu certo se ela não caiu mais de {PERDEU_PP}. Compare sempre as sugestões
            seguidas com as não seguidas, porque a procura também muda sozinha.
          </p>
        </>
      );
    case "aberto":
      return (
        <>
          <p>O que a lógica ainda não resolve por inteiro, com a situação de 12/12/2026.</p>
          <Passos
            itens={[
              {
                nome: "O efeito do desconto",
                texto: (
                  <>
                    O cartão já estima quantos carros a mais o desconto traz, mas só onde a reação
                    ao preço é estável no histórico. Hoje, só a Mini Van 8 Seats. Nas outras, ele
                    diz quantos carros seriam necessários. As mudanças de preço registradas na aba
                    Resultados vão permitir medir as demais. Até lá, a estimativa não muda a
                    decisão. {L("desconto", "Ver a estimativa")}.
                  </>
                ),
              },
            ]}
          />
        </>
      );
    case "glossario":
      return (
        <Termos
          itens={[
            [
              "Antecedência (D-30)",
              "Quantos dias faltam para a retirada. D-30 é faltando 30 dias.",
            ],
            [
              "Ponto percentual (p.p.)",
              "Diferença entre duas porcentagens. De 50% para 40% de ocupação são 10 pontos.",
            ],
            ["Tarifa", "O preço que está no nosso site."],
            ["Diária paga", "O que o cliente pagou de fato, com desconto, sem taxas e extras."],
            ["Ocupação esperada", "O que o ano da meta tinha vendido a esta mesma altura."],
            ["Mediana", "O preço do meio, com metade dos concorrentes acima e metade abaixo."],
            [
              "Carros livres",
              "Carros da categoria ainda sem reserva na data. É o máximo que dá para vender.",
            ],
            [
              "Ritmo",
              "Reservas que entraram nos últimos 14 dias, contra o ano de referência na mesma altura.",
            ],
            ["Pickup", "Reservas já feitas para o mês, contra o ano passado no mesmo dia."],
            [
              "Janela",
              <>O período em que mexer no preço ainda muda a venda. {L("quando", "Ver janelas")}</>,
            ],
          ]}
        />
      );
  }
}

/** O caso real, passo a passo: todos os números saem da mesma decisão que a fila calcula. */
function Exemplo({ d, ir }: { d: ReturnType<typeof regrasDe>; ir: Ir }) {
  const dec = useMemo(() => decidir(EXEMPLO, d), [d]);
  if (!dec || !EXEMPLO.meta || EXEMPLO.tarifa == null) return null;
  const l = lerDecisao(agruparBlocos([dec])[0]!);
  const m = EXEMPLO.meta;
  const t = EXEMPLO.tarifa;
  const [y, mes, dia] = EXEMPLO.date.split("-");
  const degrau = pisoBaixar(EXEMPLO.gapPp, null, EXEMPLO.gapCarros, d);
  const x = { frota: EXEMPLO.frota, vagos: EXEMPLO.vagos, tarifa: t, meta: m };
  const teto = (p: number) => tetoVendendoTudo(x, Math.round(t * (1 - p / 100)));
  const L = (id: SecaoDocId, texto: string) => (
    <Ligacao id={id} ir={ir}>
      {texto}
    </Ligacao>
  );
  return (
    <>
      <p>
        {EXEMPLO.category}, retirada em {dia}/{mes}/{y}, com os dados de{" "}
        {EXEMPLO_DADOS_DE.split("-").reverse().join("/")}. Faltavam {EXEMPLO.lead} dias.
      </p>
      <Passos
        itens={[
          {
            nome: "Meta",
            texto: (
              <>
                O melhor ano foi {m.anoMeta}: <b>{dinheiro(m.revMeta)}</b> por carro.{" "}
                {L("meta", "Como escolhe")}
              </>
            ),
          },
          {
            nome: "Hoje",
            texto: (
              <>
                {EXEMPLO.frota - EXEMPLO.vagos} de {EXEMPLO.frota} carros reservados. Dá{" "}
                <b>{dinheiro(m.revJa)}</b> por carro.
              </>
            ),
          },
          {
            nome: "Previsto",
            texto: (
              <>
                Ainda costumam entrar uns {Math.round(m.entra * EXEMPLO.frota)} carros a{" "}
                {dinheiro(m.diariaPaga)}. Termina em <b>{dinheiro(m.revPrevista)}</b>,{" "}
                {pct(m.razao)} da meta. {L("previsto", "A conta")}
              </>
            ),
          },
          {
            nome: "Sinais",
            texto: (
              <>
                {l.sinais.map((s) => `${s.nome}: ${s.texto}`).join(". ")}.{" "}
                {L("baixar", "Como se combinam")}
              </>
            ),
          },
          ...(degrau
            ? [
                {
                  nome: "Quanto baixar",
                  texto: (
                    <>
                      Está {Math.round(Math.abs(EXEMPLO.gapPp ?? 0))} pontos atrás, então a regra
                      pede pelo menos <b>{degrau}%</b>. {L("desconto", "Os degraus")}
                    </>
                  ),
                },
                {
                  nome: "Limite da meta",
                  texto: (
                    <>
                      {EXEMPLO.grupo ? (
                        <>
                          Os {EXEMPLO.grupo.dias} dias de {dataCurta(EXEMPLO.grupo.de)} a{" "}
                          {dataCurta(EXEMPLO.grupo.ate)} pedem para baixar e recebem um desconto
                          só.{" "}
                        </>
                      ) : null}
                      Nesta data, vendendo todos os {EXEMPLO.vagos} carros livres com {degrau}% de
                      desconto, daria {dinheiro(teto(degrau))}. A meta é {dinheiro(m.revMeta)}.{" "}
                      {dec.limiteMotivo && dec.sugerido ? (
                        <>
                          Não chega. Somando os dias, o maior desconto que ainda permite a meta é{" "}
                          <b>
                            {EXEMPLO.grupo?.pct ?? Math.round((1 - dec.sugerido.min / t) * 100)}%
                          </b>
                          : aqui, com a tarifa a {dinheiro(dec.sugerido.min)}, daria{" "}
                          {dinheiro(tetoVendendoTudo(x, dec.sugerido.min))}.
                        </>
                      ) : (
                        <>O desconto fica como a regra pediu.</>
                      )}
                    </>
                  ),
                },
              ]
            : []),
          {
            nome: "Ordem na fila",
            texto: (
              <>
                {l.jogo ? `${l.jogo.titulo}. ${l.jogo.parte}` : "Sem dinheiro em jogo agora"}.{" "}
                {L("fila", "Como ordena")}
              </>
            ),
          },
        ]}
      />
      <p>E o cartão fica assim:</p>
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
        <TituloDecisao l={l} />
        <CorpoDecisao l={l} moeda="USD" />
      </div>
    </>
  );
}

/** Aba em que cada seção pode ser vista com os números de hoje. */
const VER_NA_ABA: Partial<Record<SecaoDocId, [AbaDoc, string]>> = {
  ocupacao: ["gestao", "Gestão de Ocupação"],
  mercado: ["competitividade", "Competitividade"],
  historico: ["faixa-preco", "Faixa de preço"],
  desconto: ["regras", "Regras"],
  aumento: ["regras", "Regras"],
  travas: ["mesa", "Mesa e pátio"],
  confianca: ["demanda", "Demanda & Preço"],
  fila: ["prioridades", "Prioridades"],
  cartao: ["prioridades", "Prioridades"],
  depois: ["resultados", "Resultados"],
};

function Busca({ raiz, ir }: { raiz: React.RefObject<HTMLDivElement | null>; ir: Ir }) {
  const [q, setQ] = useState("");
  const achados = useMemo(() => {
    if (q.trim().length < 2) return null;
    return SECOES_DOC.flatMap((s) => {
      // innerText separa parágrafos e células (textContent colaria as palavras).
      const el = raiz.current?.querySelector<HTMLElement>(`[data-doc="${s.id}"]`);
      const texto = (el?.innerText ?? "").replace(/\s+/g, " ");
      const t = trecho(texto, q);
      const noTitulo = !!trecho(s.titulo, q);
      return t || noTitulo ? [{ s, t, noTitulo }] : [];
    }).sort((a, b) => Number(b.noTitulo) - Number(a.noTitulo));
  }, [q, raiz]);
  return (
    <div className="max-w-xl space-y-2" role="search">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQ("");
            if (e.key === "Enter" && achados?.[0]) ir(achados[0].s.id);
          }}
          placeholder="Buscar uma dúvida: limite, piso, concorrente…"
          aria-label="Buscar na documentação"
          className="px-9"
        />
        {q ? (
          <button
            type="button"
            onClick={() => setQ("")}
            aria-label="Limpar busca"
            className="absolute right-2 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      {achados ? (
        <div
          className="max-h-80 overflow-y-auto rounded-lg border border-border bg-popover text-sm"
          aria-live="polite"
        >
          {achados.length ? (
            <ul className="divide-y divide-border">
              {achados.map(({ s, t }) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => ir(s.id)}
                    className="w-full px-3 py-2.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  >
                    <span className="font-medium">{s.titulo}</span>
                    {t ? (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {t.antes}
                        <mark className="rounded-sm bg-primary/25 text-foreground">{t.achado}</mark>
                        {t.depois}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2.5 text-muted-foreground">
              Nada com “{q.trim()}”. Tente uma palavra mais curta ou veja o glossário no fim.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function Documentacao({ onAbrirAba }: { onAbrirAba: (aba: AbaDoc) => void }) {
  const d = regrasDe(useRegrasPrecificacao().data);
  const raiz = useRef<HTMLDivElement>(null);
  const [atual, setAtual] = useState<SecaoDocId>("objetivo");
  const indice = useRef<HTMLDivElement>(null);

  // O índice não cabe inteiro em tela baixa: rola junto para a seção em leitura ficar à vista (só ele, nunca a página).
  useEffect(() => {
    const caixa = indice.current;
    const item = caixa?.querySelector<HTMLElement>("[aria-current]");
    if (!caixa || !item) return;
    const c = caixa.getBoundingClientRect();
    const i = item.getBoundingClientRect();
    if (i.top < c.top + 24 || i.bottom > c.bottom - 24)
      caixa.scrollTop += i.top - c.top - c.height / 2;
  }, [atual]);

  const ir: Ir = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: calmo ? "auto" : "smooth", block: "start" });
    el.querySelector("h3")?.focus({ preventScroll: true });
    // O endereço guarda a seção: dá para mandar o link direto para ela. Pelo protótipo, sem passar pelo roteador: a restauração de
    // rolagem dele interromperia a rolagem suave no meio do caminho.
    History.prototype.replaceState.call(window.history, window.history.state, "", `#${id}`);
  };

  // Link direto (#secao): depois que a página já voltou ao topo na troca de aba.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!SECOES_DOC.some((s) => s.id === id)) return;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView(), 80);
    return () => clearTimeout(t);
  }, []);

  // Seção em leitura: a última cujo título já passou do alto da tela.
  useEffect(() => {
    let quadro = 0;
    const ler = () => {
      quadro = 0;
      let id: SecaoDocId = "objetivo";
      for (const s of SECOES_DOC) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= 140) id = s.id;
      }
      const fim = window.innerHeight + window.scrollY >= document.body.scrollHeight - 4;
      setAtual(fim ? SECOES_DOC[SECOES_DOC.length - 1]!.id : id);
    };
    const aoRolar = () => {
      if (!quadro) quadro = requestAnimationFrame(ler);
    };
    window.addEventListener("scroll", aoRolar, { passive: true });
    return () => {
      window.removeEventListener("scroll", aoRolar);
      cancelAnimationFrame(quadro);
    };
  }, []);

  return (
    <div ref={raiz} className="space-y-10 px-2 pb-24 sm:px-0">
      <div className="space-y-6">
        <div className="max-w-[68ch] space-y-2">
          <h2 className="text-balance text-2xl font-semibold">Como a precificação decide</h2>
          <p className="text-foreground/85">
            Todas as regras num lugar só, na ordem em que acontecem. Cada seção diz de onde parte e
            aonde leva. Os números saem das regras em vigor: mudou na aba Regras, muda aqui.
          </p>
        </div>
        <Busca raiz={raiz} ir={ir} />
        <Caminho ir={ir} />
      </div>

      <div className="grid gap-10 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label="Seções da documentação" className="hidden lg:block">
          <div
            ref={indice}
            className="sticky top-6 max-h-[calc(100vh-3rem)] space-y-4 overflow-y-auto pb-4 text-sm"
          >
            {GRUPOS_DOC.map((g) => (
              <div key={g} className="space-y-1">
                <p className="px-2 text-xs text-muted-foreground">{g}</p>
                <ul>
                  {SECOES_DOC.filter((s) => s.grupo === g).map((s) => (
                    <li key={s.id}>
                      <a
                        href={`#${s.id}`}
                        aria-current={atual === s.id ? "location" : undefined}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey) return;
                          e.preventDefault();
                          ir(s.id);
                        }}
                        className={`block rounded-md px-2 py-1 transition-colors focus-visible:outline-2 ${
                          atual === s.id
                            ? "bg-muted font-medium text-foreground"
                            : "text-foreground/75 hover:bg-muted/60 hover:text-foreground"
                        }`}
                      >
                        {s.titulo}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        <div className="min-w-0 space-y-14">
          {SECOES_DOC.map((s) => {
            const leva = levaA(s.id);
            const aba = VER_NA_ABA[s.id];
            return (
              <section
                key={s.id}
                id={s.id}
                aria-labelledby={`${s.id}-titulo`}
                className="scroll-mt-20 space-y-4 lg:scroll-mt-6"
              >
                <div data-doc={s.id} className="space-y-4">
                  <div className="max-w-[68ch] space-y-1.5">
                    <h3
                      id={`${s.id}-titulo`}
                      tabIndex={-1}
                      className="text-balance text-xl font-semibold outline-none"
                    >
                      {s.titulo}
                    </h3>
                    <p className="text-foreground/85">{s.resumo}</p>
                  </div>
                  <div className="space-y-4 text-[0.9375rem] leading-relaxed [&>h4]:max-w-[68ch] [&>p]:max-w-[68ch]">
                    <Conteudo id={s.id} d={d} ir={ir} />
                  </div>
                </div>
                {s.parteDe.length || leva.length || aba ? (
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                    {s.parteDe.length ? (
                      <p className="text-muted-foreground">
                        Parte de{" "}
                        {s.parteDe.map((id, i) => (
                          <span key={id}>
                            {i ? ", " : ""}
                            <Ligacao id={id} ir={ir} />
                          </span>
                        ))}
                      </p>
                    ) : null}
                    {leva.length ? (
                      <p className="text-muted-foreground">
                        Leva a{" "}
                        {leva.map((id, i) => (
                          <span key={id}>
                            {i ? ", " : ""}
                            <Ligacao id={id} ir={ir} />
                          </span>
                        ))}
                      </p>
                    ) : null}
                    {aba ? (
                      <Button size="sm" variant="outline" onClick={() => onAbrirAba(aba[0])}>
                        Abrir {aba[1]}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
