import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ArrowDown, ArrowUp, ChevronDown, Minus, Search, X } from "lucide-react";
import { Segmented } from "@/components/dashboard/Segmented";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CorpoDecisao, TituloDecisao, VotosCurtos } from "@/components/precificacao/LeituraDecisao";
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
  SUBIR_MEDIO_CARROS,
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
import {
  entradaDaSituacao,
  EXEMPLO,
  EXEMPLO_DADOS_DE,
  type Situacao,
} from "@/lib/documentacao-exemplo";
import { MUDANCA_MAX } from "@/lib/hq-precos";
import { lerDecisao } from "@/lib/leitura-decisao";
import { META_TOLERANCIA, SUBIR_MAX_PCT, SUBIR_MIN_USD } from "@/lib/meta-faturamento";
import { JANELA_RAIO } from "@/lib/occupancy-pace";
import { CONFIG_PADRAO } from "@/lib/padrao-aceite";
import { TOL_PADRAO } from "@/lib/preco-analise";
import { DEFAULT_CRIT } from "@/lib/prioridades";
import { useRegrasPrecificacao } from "@/lib/regras-precificacao";
import { FOLGA_CARROS } from "@/lib/mudancas-preco";
import { AVALIAR_APOS_DIAS } from "@/lib/resultado-decisoes";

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

/** Comparação em barras: rótulo, tamanho (0–1) e o que está escrito ao lado. */
function Barras({
  itens,
}: {
  itens: { nome: string; v: number; texto: ReactNode; cor?: string }[];
}) {
  return (
    <dl className="max-w-2xl space-y-2 text-sm">
      {itens.map((x) => (
        <div
          key={x.nome}
          className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[13rem_1fr_9rem]"
        >
          <dt className="text-foreground/85">{x.nome}</dt>
          <dd className="contents">
            <span className="block h-4 overflow-hidden rounded bg-muted/50" aria-hidden>
              <span
                className={`block h-full rounded ${x.cor ?? "bg-link/70"}`}
                style={{ width: `${Math.min(1, Math.max(0, x.v)) * 100}%` }}
              />
            </span>
            <span className="font-medium tabular-nums">{x.texto}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

const SITUACAO: {
  [K in keyof Situacao]: { pergunta: string; opcoes: { value: Situacao[K]; label: string }[] };
} = {
  ocupacao: {
    pergunta: "Como está vendendo, contra o melhor ano?",
    opcoes: [
      { value: "muito-atras", label: "Muito atrás" },
      { value: "atras", label: "Atrás" },
      { value: "ritmo", label: "No ritmo" },
      { value: "frente", label: "À frente" },
    ],
  },
  previsto: {
    pergunta: "Sem mexer no preço, chega à meta?",
    opcoes: [
      { value: "falta", label: "Não chega" },
      { value: "chega", label: "Chega" },
    ],
  },
  mercado: {
    pergunta: "Nosso preço contra os concorrentes",
    opcoes: [
      { value: "acima", label: "Mais caro" },
      { value: "alinhado", label: "Igual" },
      { value: "abaixo", label: "Mais barato" },
    ],
  },
  historico: {
    pergunta: "Nosso preço contra a faixa que mais rendeu",
    opcoes: [
      { value: "acima", label: "Acima" },
      { value: "dentro", label: "Dentro" },
      { value: "abaixo", label: "Abaixo" },
    ],
  },
};
const PORQUE: Record<GrupoAcao, SecaoDocId> = {
  baixar: "desconto",
  subir: "aumento",
  "acao-comercial": "baixar",
  manter: "decisao",
  verificar: "decisao",
};

/** Monte uma situação e veja a decisão: usa a mesma regra da fila, com os números da aba Regras. */
function Simulador({ d, ir }: { d: ReturnType<typeof regrasDe>; ir: Ir }) {
  const [x, setX] = useState<Situacao>({
    ocupacao: "atras",
    previsto: "falta",
    mercado: "acima",
    historico: "dentro",
  });
  const dec = useMemo(() => decidir(entradaDaSituacao(x), d), [x, d]);
  if (!dec) return null;
  const l = lerDecisao(agruparBlocos([dec])[0]!);
  const g = grupoDe(dec.acao);
  const porque = dec.noRitmo ? "ritmo" : PORQUE[g];
  const campo = <K extends keyof Situacao>(k: K) => (
    <div className="space-y-1.5">
      <p className="text-sm text-muted-foreground">{SITUACAO[k].pergunta}</p>
      <Segmented
        label={SITUACAO[k].pergunta}
        value={x[k]}
        onChange={(v) => setX((s) => ({ ...s, [k]: v }))}
        options={SITUACAO[k].opcoes}
      />
    </div>
  );
  return (
    <Card className="grid gap-x-10 gap-y-6 p-5 lg:grid-cols-[auto_1fr]">
      <div className="space-y-4">
        <h3 className="font-semibold">Monte uma situação</h3>
        {campo("ocupacao")}
        {campo("previsto")}
        {campo("mercado")}
        {campo("historico")}
      </div>
      <div className="space-y-4 border-t border-border pt-5 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
        <h3 className="font-semibold">O que a fila diria</h3>
        <div className="space-y-4" aria-live="polite">
          <TituloDecisao l={l} />
          <VotosCurtos l={l} />
          <p className="max-w-[60ch]">{l.conclusao}</p>
          <p className="text-sm">
            <Ligacao id={porque} ir={ir}>
              Por quê: {secaoDoc(porque).titulo.toLowerCase()}
            </Ligacao>
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          Exemplo com 20 carros e tarifa de US$ 60, faltando 52 dias. A conta é a mesma da fila, sem
          as travas de época, dia isolado e piso.
        </p>
      </div>
    </Card>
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
            Lotar barato e ficar com carro parado são dois jeitos de perder dinheiro. Um número só
            compara os dois:
          </p>
          <Conta>
            Faturamento por carro por dia = valor das diárias do dia ÷ carros da categoria na frota
          </Conta>
          <p>Com 18 carros na frota, estes dois dias valem o mesmo:</p>
          <Barras
            itens={[
              { nome: "9 alugados a US$ 60", v: 0.5, texto: "US$ 30 por carro" },
              { nome: "15 alugados a US$ 36", v: 0.5, texto: "US$ 30 por carro" },
            ]}
          />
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
                "Reservas e frota: ao vivo. Histórico e cancelamentos: 1 vez por dia",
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
            Olhamos a mesma época nos 2 anos anteriores ({JANELA_RAIO} dias antes e depois, no mesmo
            dia da semana). Vale o ano que mais faturou por carro, mesmo que tenha vendido menos. Um
            caso real, do Midsize em fevereiro:
          </p>
          <Barras
            itens={[
              { nome: "2025: 16 de 18 carros", v: 48 / 60, texto: "US$ 48 por carro" },
              {
                nome: "2026: 10 de 18 carros",
                v: 55 / 60,
                texto: "US$ 55, a meta",
                cor: "bg-success",
              },
            ]}
          />
          <p>
            Ano em que a categoria tinha menos de um terço da frota de hoje não conta: 1 carro com 1
            reserva já seria “100% ocupado”. Se nenhum ano serve, a decisão é Verificar dados.
          </p>
          <p>
            Carnaval e Semana Santa são comparados com o mesmo dia do feriado, e um dia comum nunca
            é comparado com um feriado. O {L("ocupacao", "sinal de ocupação")} usa sempre esse mesmo
            ano.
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
            Responde a uma pergunta: <b>e se eu não mexer no preço?</b> Os carros que ainda entram
            vêm do ano anterior que vendia mais parecido com agora.
          </p>
          <h4 className="pt-2 font-semibold">
            Por que {pct(1 - META_TOLERANCIA)} da meta já segura o preço
          </h4>
          <Barras
            itens={[
              { nome: "Meta", v: 1, texto: "US$ 60 por carro" },
              { nome: "Previsto", v: 0.95, texto: "US$ 57, não baixa", cor: "bg-success" },
            ]}
          />
          <p>
            Para buscar os US$ 3 que faltam com desconto, todos os carros que ainda vão entrar
            pagariam menos, e poderíamos terminar abaixo dos US$ 57.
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
          <p>
            A Rentcars é pesquisada só nas retiradas de domingo. Nos outros dias da semana vale a
            cotação do domingo mais próximo, até 3 dias antes ou depois.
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
            Categoria que não vendeu nesta época nos anos anteriores não tem meta. Nesse caso a fila
            pede para conferir e decidir olhando o mercado.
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
            faixa. Sem os dois, a fila pede para conferir.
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
          <p>O tamanho sai do atraso da {L("ocupacao", "ocupação")}:</p>
          <Barras
            itens={casos.map(([a, p]) => ({
              nome: a,
              v: (p ?? d.passoMaxPct) / 20,
              texto: p == null ? `até ${d.passoMaxPct}%` : `pelo menos ${p}%`,
              cor: "bg-info",
            }))}
          />
          <p>
            Se as reservas da categoria no mês estão em {pct(d.pickupMuitoAtras)} ou menos do ano
            anterior, o desconto sobe um degrau.
          </p>
          <h4 className="pt-2 font-semibold">Dias seguidos, um desconto só</h4>
          <p>
            Dias seguidos que pedem para baixar recebem o mesmo desconto: a média do que cada um
            pediria, com mais peso para quem tem mais carro livre. Feriado e data quase esgotada (1
            carro livre ou até 10% da frota) ficam separados.
          </p>
          <h4 className="pt-2 font-semibold">O limite: a meta precisa continuar possível</h4>
          <p>
            Vendendo <b>todos</b> os carros livres com esse desconto, bate a {L("meta", "meta")}? Se
            não bate, ele desce para o maior destes com que ainda dá: {d.baixarFortePct}%,{" "}
            {d.baixarMedioPct}%, {d.baixarPoucoPct}% ou {d.minMudancaPct}%.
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
            “Ver detalhes” estima os carros a mais e quantos são precisos para o desconto se pagar,
            só nas categorias em que a reação ao preço é estável. É uma informação: não muda a
            sugestão.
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
          <Barras
            itens={[
              [`Até ${SUBIR_MEDIO_PP} pontos`, SUBIR_PASSO_PCT] as const,
              [`De ${SUBIR_MEDIO_PP} a ${d.subirFortePp} pontos`, SUBIR_MEDIO_PCT] as const,
              [`${d.subirFortePp} pontos ou mais`, d.subirFortePct] as const,
            ].map(([nome, v]) => ({
              nome,
              v: v / 20,
              texto: `pelo menos ${v}%`,
              cor: "bg-success",
            }))}
          />
          <p>
            Os dois degraus de cima também pedem carros de verdade a mais: {SUBIR_MEDIO_CARROS} no
            do meio e {d.subirForteCarros} no mais alto. Em frota pequena, 1 carro já dá muitos
            pontos.
          </p>
          <p>
            <b>Quando vai faltar carro</b>, ou seja, quando o ritmo aponta pelo menos 1 carro
            inteiro de procura além da frota, o aumento pode ser maior. Nas categorias em que
            conhecemos a reação do cliente ao preço, subimos até a procura caber na frota. Nas
            outras, vamos até o que os 10% que mais pagaram já pagaram nesta época, ou até o preço
            do mercado, o que for maior.
          </p>
          <p>
            <b>O mercado segura esse salto.</b> Com cotação confiável, ele não leva o preço a mais
            de {d.mercadoMuitoPct}% acima dos concorrentes. Se já estamos acima disso, vale só o
            degrau.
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
                <b key="a">Hoje</b>,
              ],
              ["Última chance", `Falta entrar menos de ${pct(j.ultima)}`, <b key="u">Hoje</b>],
              ["Tarde", `Falta entrar ${pct(j.tarde)} ou menos`, "Já passou"],
            ]}
          />
        </>
      );
    case "confianca":
      return (
        <>
          <p>
            Compara a {L("decisao", "decisão")} com os três sinais. Não muda a decisão, só quanto o
            dinheiro dela vale na ordem da fila.
          </p>
          <Barras
            itens={[
              {
                nome: "Alta: os três concordam",
                v: PESO_CONFIANCA.alta,
                texto: `vale ${pct(PESO_CONFIANCA.alta)}`,
                cor: "bg-success",
              },
              {
                nome: "Média: um falta ou não ajuda",
                v: PESO_CONFIANCA.media,
                texto: `vale ${pct(PESO_CONFIANCA.media)}`,
              },
              {
                nome: "Baixa: um discorda",
                v: PESO_CONFIANCA.baixa,
                texto: `vale ${pct(PESO_CONFIANCA.baixa)}`,
                cor: "bg-warning",
              },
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
            A coluna “Em jogo” é a parte do que falta para a {L("meta", "meta")} que depende das
            vendas dos próximos 14 dias. É ela que ordena a fila.
          </p>
          <Conta>
            Em jogo = o que falta para a meta, limitado aos carros que ainda devem entrar × parte
            das reservas que entra em 14 dias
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
            ordem e pode ajustar o preço sugerido, sempre com aviso na linha.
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
              "Em jogo",
              <>
                A parte do dinheiro que depende das vendas dos próximos 14 dias. É o que ordena a
                fila. {L("fila", "Como é calculado")}
              </>,
            ],
            [
              "Previsto: 72% da meta",
              <>
                Cheio: já reservado. Claro: {L("previsto", "onde vai terminar")}. O fim da barra é o{" "}
                {L("meta", "melhor ano")}.
              </>,
            ],
            [
              "Setas dos três sinais",
              <>
                O que cada um pede, sozinho. Âmbar discorda da decisão. Com a linha aberta, clique
                no nome para ver os números daquela data.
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
              "Vários dias na mesma linha",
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
                `Lê no HQ a diária de cada dia, aplica nela o percentual sugerido, mostra o preço atual e o novo e só muda depois da sua confirmação. Reservas já feitas não mudam. Mudança acima de ${Math.round(MUDANCA_MAX * 100)}% de uma vez não é enviada.`,
              ],
              [
                "Várias de uma vez",
                "Marque a caixa das decisões e clique em Conferir e aplicar. Uma janela mostra todas as datas, com o preço atual e o novo, e só muda depois da sua confirmação.",
              ],
              [
                "Outro preço",
                "Você escolhe o valor. A fila registra a diferença e aprende com ela.",
              ],
              ["Não vou mexer", "Também fica registrado, e ajuda a fila a aprender."],
            ]}
          />
          <p>
            A aba Resultados acompanha cada preço mudado pelo Aplicar no HQ, ou aceito na fila e
            mudado direto lá: soma o que entrou de reserva desde o dia seguinte e compara com o
            previsto ao preço antigo. O previsto é o que o ano mais parecido vendeu nos mesmos dias,
            ajustado pelo ritmo da categoria nas datas em que ninguém mexeu. O veredito sai em{" "}
            {AVALIAR_APOS_DIAS} dias, ou na retirada. Diferença de até {FOLGA_CARROS} carro por data
            é tratada como acaso: fica “dentro do previsto”. É uma estimativa, porque a procura
            também muda sozinha.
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
                    A fila já estima quantos carros a mais o desconto traz, mas só onde a reação ao
                    preço é estável no histórico. Hoje, só a Mini Van 8 Seats. Nas outras, ela diz
                    quantos carros seriam necessários. As mudanças de preço registradas na aba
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
            [
              "Tarifa",
              "A diária do próprio dia no HQ. A dos concorrentes é a média de uma locação de 7 diárias.",
            ],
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
      <p>E a decisão fica assim:</p>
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

/** Texto de uma seção, mesmo recolhida: junta os pedaços com espaço (textContent colaria parágrafos e células). */
function textoDe(el: Element | null | undefined): string {
  if (!el) return "";
  const partes: string[] = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) partes.push(w.currentNode.textContent ?? "");
  return partes
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/ ([.,;:)%])/g, "$1");
}

function Busca({ raiz, ir }: { raiz: React.RefObject<HTMLDivElement | null>; ir: Ir }) {
  const [q, setQ] = useState("");
  const achados = useMemo(() => {
    if (q.trim().length < 2) return null;
    return SECOES_DOC.flatMap((s) => {
      const texto = textoDe(raiz.current?.querySelector(`[data-doc="${s.id}"]`));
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
  const [abertas, setAbertas] = useState<ReadonlySet<SecaoDocId>>(new Set());
  const tudo = abertas.size === SECOES_DOC.length;
  const alternar = (id: SecaoDocId) =>
    setAbertas((x) => {
      const n = new Set(x);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  /** Abre a seção e leva até ela. */
  const ir: Ir = (id) => {
    // flushSync: a seção precisa já estar aberta para a rolagem parar no lugar certo.
    flushSync(() => setAbertas((x) => new Set(x).add(id)));
    const el = document.getElementById(id);
    if (!el) return;
    const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: calmo ? "auto" : "smooth", block: "start" });
    el.querySelector("button")?.focus({ preventScroll: true });
    // O endereço guarda a seção: dá para mandar o link direto para ela. Pelo protótipo, sem passar pelo roteador: a restauração de
    // rolagem dele interromperia a rolagem suave no meio do caminho.
    History.prototype.replaceState.call(window.history, window.history.state, "", `#${id}`);
  };

  // Link direto (#secao): depois que a página já voltou ao topo na troca de aba.
  useEffect(() => {
    const id = SECOES_DOC.find((s) => s.id === window.location.hash.slice(1))?.id;
    if (!id) return;
    setAbertas(new Set([id]));
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView(), 80);
    return () => clearTimeout(t);
  }, []);

  return (
    <div ref={raiz} className="space-y-6 pb-24">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold">Como a precificação decide</h2>
          <p className="text-sm text-muted-foreground">
            Os números são os das regras em vigor: mudou na aba Regras, muda aqui.
          </p>
        </div>
        <div className="w-full sm:w-96">
          <Busca raiz={raiz} ir={ir} />
        </div>
      </div>

      <Simulador d={d} ir={ir} />

      <div className="flex justify-end">
        <button
          type="button"
          className="text-xs font-medium text-link hover:underline"
          onClick={() => setAbertas(tudo ? new Set() : new Set(SECOES_DOC.map((s) => s.id)))}
        >
          {tudo ? "Fechar tudo" : "Abrir tudo"}
        </button>
      </div>

      {GRUPOS_DOC.map((g) => (
        <Card key={g} className="p-4">
          <h3 className="pb-2 font-semibold">{g}</h3>
          {SECOES_DOC.filter((s) => s.grupo === g).map((s) => {
            const aberta = abertas.has(s.id);
            const leva = levaA(s.id);
            const aba = VER_NA_ABA[s.id];
            return (
              <section
                key={s.id}
                id={s.id}
                data-doc={s.id}
                className="scroll-mt-20 border-t border-border lg:scroll-mt-6"
              >
                <button
                  type="button"
                  aria-expanded={aberta}
                  aria-controls={`${s.id}-corpo`}
                  onClick={() => alternar(s.id)}
                  className="grid w-full grid-cols-[1fr_1rem] items-center gap-x-4 gap-y-0.5 py-3 text-left text-sm hover:bg-muted/40 sm:grid-cols-[15rem_1fr_1rem]"
                >
                  <span className="font-medium">{s.titulo}</span>
                  <span className="order-last col-span-2 text-muted-foreground sm:order-none sm:col-span-1">
                    {s.resumo}
                  </span>
                  <ChevronDown
                    aria-hidden
                    className={`size-4 text-muted-foreground transition-transform ${aberta ? "rotate-180" : ""}`}
                  />
                </button>
                <div
                  id={`${s.id}-corpo`}
                  hidden={!aberta}
                  className="space-y-4 pb-6 pt-1 text-[0.9375rem] leading-relaxed sm:pl-[16rem] [&>h4]:max-w-[68ch] [&>p]:max-w-[68ch]"
                >
                  <Conteudo id={s.id} d={d} ir={ir} />
                  {leva.length || aba ? (
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                      {aba ? (
                        <Button size="sm" variant="outline" onClick={() => onAbrirAba(aba[0])}>
                          Ver na aba {aba[1]}
                        </Button>
                      ) : null}
                      {leva.length ? (
                        <p className="text-muted-foreground">
                          Continue em{" "}
                          {leva.slice(0, 3).map((id, i) => (
                            <span key={id}>
                              {i ? ", " : ""}
                              <Ligacao id={id} ir={ir} />
                            </span>
                          ))}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </section>
            );
          })}
        </Card>
      ))}
    </div>
  );
}
