import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CircleHelp, Copy, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Segmented } from "@/components/dashboard/Segmented";
import { DeltaBadge, Titulo } from "@/components/dashboard/painel";
import { axis, legendProps, tooltipStyle, usdAxis } from "@/components/dashboard/chart-theme";
import { InfoPopover } from "@/components/dashboard/KpiCard";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  ANOS,
  CENARIOS,
  chave,
  contaCenario,
  decidir,
  diasEsgotados,
  lerMes,
  proximoCarro,
  resumoAno,
  sazonalidade,
  type Cenario,
  type Decisao,
  type MesConta,
  type Modo,
} from "@/lib/planejamento-frota";
import {
  MESES,
  MESES_LONGOS,
  NOMES,
  ORDEM,
  SIM_PADRAO,
  VEREDITO,
  COR_CENARIO,
  custosDe,
  tom,
  corDias,
  listaMeses,
  premissasDe,
  usd,
  usdCurto,
  type Calculo,
  type PremissasFrota,
} from "./comum";
import { LegendaClicavel, Recolher } from "./pecas";
import { useSeries } from "./series";

type Ano = (typeof ANOS)[number];
const ULTIMO_ANO = ANOS[ANOS.length - 1]!;
const CUSTOS_TESTE = [200, 300, 400, 500, 600];
/** Frota média abaixo disso no mês: o faturamento por carro daquele mês engana (1 carro bom ou ruim decide). */
const FROTA_PEQUENA = 3;
const MODOS = [
  { value: "retirada", label: "Por retirada" },
  { value: "criacao", label: "Por criação" },
] as const;

const COR_ANO: Record<Ano, string> = { 2024: tom(35), 2025: tom(65), 2026: "var(--brand-vivid)" };

const AJUDA = {
  quadro:
    "À esquerda, cada categoria com a decisão (a mesma da aba Decisão), os dias esgotados do ano e uma faixa por mês (mais escuro = mais dias esgotados). A barra cinza é quanto um carro da frota faturou no ano; a verde, quanto um carro a mais faturaria. Clique numa categoria para ver os gráficos dela. Dias esgotados: ocupação de 90% ou mais (é a partir daí que o Comercial mais perde cliente por indisponibilidade); só nesses dias um carro a mais teria cliente. O cenário escolhe de que ano vem cada mês; a decisão não muda com ele (comprar olha o pior ano, “com risco” o último, vender o melhor). “Por retirada” conta o faturamento no mês em que o carro roda; “Por criação”, no mês em que a reserva foi feita. Isso muda só os gráficos: a decisão sempre usa retirada. A conta completa está na aba Documentação.",
  faixa:
    "A faixa vai do pior ao melhor faturamento por carro daquele mês entre 2024, 2025 e 2026: é dela que saem o pior e o melhor ano dos cenários. A linha é 2026.",
  falta:
    "Dias esgotados por mês em cada ano; passe o mouse para ver a ocupação e a frota. Vem do ritmo de ocupação: não muda com retirada ou criação.",
  proximos:
    "Cada carro a mais só aluga nos dias em que a frota esgotou, e os seguintes pegam cada vez menos desses dias.",
  firmeza: "Preço, revenda e anos de uso como estão nos Custos da frota (aba Decisão).",
  saz: "Faturamento por carro da frota inteira em cada mês. Mostra os picos e os vales do ano — e quando um carro novo precisa já estar rodando.",
};

type Props = {
  base: Calculo;
  vista: Calculo | null;
  modo: Modo;
  setModo: (m: Modo) => void;
  vistaErro: boolean;
  premissas: PremissasFrota;
  precoMedio: Map<string, number>;
  catInicial: string | null;
  antecedencia: Map<
    string,
    { mediana: number | null; n: number; porMes: (number | null)[] }
  > | null;
};

type Linha = {
  cat: string;
  frota: number;
  d: Decisao;
  esg: number[];
  /** Ano de cada mês no cenário (null = sem frota). */
  esgAnos: (number | null)[];
  esgAno: number;
  /** Quantos meses vieram de cada ano no cenário. */
  fontes: [number, number][];
  ganho: number;
  media: number | null;
  custoAno: number | null;
  fat: [number | null, number | null];
  muda: { cm: number; rotulo: string } | null;
};

export function Analise({
  base,
  vista,
  modo,
  setModo,
  vistaErro,
  premissas,
  precoMedio,
  catInicial,
  antecedencia,
}: Props) {
  const [cen, setCen] = useState<Cenario>("pior");
  const preenchido = base.cats.every((c) => (premissas.custos[c]?.custoMes ?? 0) > 0);
  const custos = custosDe(premissas, precoMedio);
  const pr = premissasDe(SIM_PADRAO);

  // A decisão com cada custo de teste (e os salvos): a mesma conta da aba Decisão.
  const porCusto = useMemo(() => {
    const salvos = base.cats.map((c) => premissas.custos[c]?.custoMes ?? 0).filter((v) => v > 0);
    const valores = [...new Set([...CUSTOS_TESTE, ...salvos])];
    return new Map(
      valores.map((cm) => [
        cm,
        new Map(
          decidir(base, (cat) => ({ ...custos(cat), custoMes: cm }), pr, premissas.orcamento).map(
            (d) => [d.cat, d],
          ),
        ),
      ]),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, premissas, precoMedio]);
  const decisoes = useMemo(
    () => new Map(decidir(base, custos, pr, premissas.orcamento).map((d) => [d.cat, d])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, premissas, precoMedio],
  );

  const linhas = useMemo((): Linha[] => {
    return base.cats
      .map((cat) => {
        const d = decisoes.get(cat)!;
        const cu = custos(cat);
        const conta = contaCenario(base.h, cat, base.refs.get(cat)!, cen);
        const vereditos = CUSTOS_TESTE.map((cm) => porCusto.get(cm)!.get(cat)!.veredito);
        const i = vereditos.findIndex((v, k) => k > 0 && v !== vereditos[k - 1]);
        return {
          cat,
          frota: base.frota.get(cat) ?? 0,
          d,
          esg: conta.meses.map((m) => m?.esg ?? 0),
          esgAnos: conta.meses.map((m) => m?.ano ?? null),
          esgAno: conta.dias,
          fontes: conta.anos,
          ganho: conta.ganho,
          media: d.veredito === "novo" ? null : conta.frota,
          custoAno:
            cu.custoMes > 0
              ? cu.custoMes * 12 + (cu.preco * (1 - cu.revendaPct / 100)) / Math.max(1, cu.anosUso)
              : null,
          fat: [
            resumoAno(base.h, cat, 2025).porCarro,
            resumoAno(base.h, cat, ULTIMO_ANO).porCarro,
          ] as [number | null, number | null],
          muda:
            i > 0
              ? { cm: CUSTOS_TESTE[i]!, rotulo: VEREDITO[vereditos[i]!].rotulo.toLowerCase() }
              : null,
        };
      })
      .sort((a, b) => {
        const novo = Number(a.d.veredito === "novo") - Number(b.d.veredito === "novo");
        if (novo) return novo;
        const virada = (l: Linha) => l.d.viradaPior ?? l.d.viradaUltimo ?? -1;
        return (
          (preenchido
            ? ORDEM.indexOf(a.d.veredito) - ORDEM.indexOf(b.d.veredito)
            : virada(b) - virada(a)) || a.cat.localeCompare(b.cat)
        );
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, decisoes, porCusto, cen, preenchido]);

  const analisaveis = linhas.filter((l) => l.d.veredito !== "novo");
  const [escolhida, setEscolhida] = useState<string | null>(catInicial);
  // Veio da Decisão ("Ver a conta"): abre já na categoria.
  useEffect(() => {
    if (catInicial)
      setTimeout(
        () =>
          document
            .getElementById("por-dentro")
            ?.scrollIntoView({ behavior: "smooth", block: "start" }),
        300,
      );
  }, [catInicial]);
  const cat = escolhida ?? analisaveis[0]?.cat ?? base.cats[0]!;
  const escolher = (c: string) => {
    setEscolhida(c);
    // No celular a lista fica em cima do detalhe: leva até ele.
    if (window.matchMedia("(max-width: 1023px)").matches)
      document.getElementById("por-dentro")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="space-y-24">
      <section aria-label="Análise por categoria">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 [&>div:first-child]:mb-0">
          <Titulo ajuda={AJUDA.quadro}>Por categoria</Titulo>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label="Cenário dos números"
              value={cen}
              onChange={setCen}
              options={CENARIOS.map((c) => ({ value: c, label: NOMES[c] }))}
            />
            <Segmented
              label="Contar o faturamento"
              value={modo}
              onChange={setModo}
              options={MODOS}
            />
            <button
              type="button"
              onClick={() =>
                void navigator.clipboard
                  .writeText(resumo(linhas, cen, preenchido))
                  .then(() => toast.success("Resumo copiado. É só colar no WhatsApp."))
                  .catch(() => toast.error("Não deu para copiar"))
              }
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-link hover:bg-secondary/60"
            >
              <Copy aria-hidden className="size-4" /> Copiar resumo
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-x-12 gap-y-12 lg:grid-cols-[19rem_minmax(0,1fr)]">
          <Lista linhas={linhas} cen={cen} preenchido={preenchido} cat={cat} escolher={escolher} />
          <div id="por-dentro" className="min-w-0 scroll-mt-6">
            {vistaErro ? (
              <p className="text-sm text-destructive">
                Não deu para carregar as reservas por data de criação. Volte para “Por retirada” ou
                recarregue a página.
              </p>
            ) : !vista ? (
              <div role="status" aria-label="Carregando as reservas" className="space-y-6">
                <Skeleton className="h-24 rounded-xl" />
                <Skeleton className="h-80 rounded-xl" />
              </div>
            ) : (
              <PorDentro
                base={base}
                vista={vista}
                cat={cat}
                linha={linhas.find((l) => l.cat === cat)!}
                porCusto={porCusto}
                salvo={premissas.custos[cat]?.custoMes ?? null}
                preenchido={preenchido}
                cen={cen}
              />
            )}
          </div>
        </div>
      </section>

      <section aria-label="A frota inteira" className="space-y-20">
        {vista ? <Sazonalidade vista={vista} /> : null}
        <Antecedencia ante={antecedencia} cats={linhas.map((l) => l.cat)} />
      </section>
    </div>
  );
}

const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const nomeCurto = (c: string) => c.replace(" Seats", "");
const mesAberto = () => new Date().toISOString().slice(0, 7);
const comSinal = (n: number) => (n ? ` ${n > 0 ? "+" : "−"}${Math.abs(n)}` : "");

/* A lista das categorias (escolhe o detalhe ao lado) ------------------------------------------ */

function Lista({
  linhas,
  cen,
  preenchido,
  cat,
  escolher,
}: {
  linhas: Linha[];
  cen: Cenario;
  preenchido: boolean;
  cat: string;
  escolher: (c: string) => void;
}) {
  const escala = Math.max(
    1,
    ...linhas.filter((l) => l.d.veredito !== "novo").map((l) => Math.max(l.media ?? 0, l.ganho)),
  );
  return (
    <div className="lg:sticky lg:top-4 lg:self-start">
      <p className="mb-2 flex justify-between gap-3 px-3 text-xs text-muted-foreground">
        <span>Dias esgotados por mês</span>
        <span>{NOMES[cen]}</span>
      </p>
      <ul className="space-y-1">
        {linhas.map((l) => {
          const novo = l.d.veredito === "novo";
          const ativo = l.cat === cat && !novo;
          return (
            <li key={l.cat}>
              <button
                type="button"
                disabled={novo}
                aria-pressed={ativo}
                onClick={() => escolher(l.cat)}
                className={cn(
                  "w-full rounded-lg px-3 py-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  ativo ? "bg-secondary" : "hover:bg-secondary/50",
                  novo && "cursor-default hover:bg-transparent",
                )}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate font-semibold text-foreground">{l.cat}</span>
                  <SeloCurto d={l.d} preenchido={preenchido} />
                </span>
                {novo ? (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    Só {l.d.mesesHistorico} {l.d.mesesHistorico === 1 ? "mês" : "meses"} de
                    histórico
                  </span>
                ) : (
                  <>
                    <span className="mt-2 flex items-center gap-2">
                      <span className="w-8 text-sm font-semibold text-foreground">{l.esgAno}</span>
                      <span aria-hidden className="grid flex-1 grid-cols-12 gap-0.5">
                        {l.esg.map((d, i) => (
                          <span
                            key={i}
                            className="h-3 rounded-sm"
                            style={{ background: corDias(d) }}
                          />
                        ))}
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className="relative mt-2.5 block h-1.5 rounded-full bg-secondary"
                    >
                      <span
                        className="absolute inset-y-0 left-0 rounded-full bg-foreground/25"
                        style={{ width: `${((l.media ?? 0) / escala) * 100}%` }}
                      />
                      <span
                        className="absolute inset-y-0 left-0 rounded-full bg-[var(--brand-vivid)]"
                        style={{ width: `${(l.ganho / escala) * 100}%` }}
                      />
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      1 carro a mais: {usdCurto(l.ganho)} de {l.media ? usdCurto(l.media) : "—"}
                    </span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** O veredito em uma palavra, para a lista. */
function SeloCurto({ d, preenchido }: { d: Decisao; preenchido: boolean }) {
  if (d.veredito === "novo" || preenchido) {
    const v = VEREDITO[d.veredito];
    return (
      <span className={cn("shrink-0 whitespace-nowrap text-xs font-semibold", v.cor)}>
        {v.rotulo}
        {comSinal(d.carros)}
      </span>
    );
  }
  const virada = d.viradaPior ?? d.viradaUltimo;
  return (
    <span className="shrink-0 whitespace-nowrap text-right text-xs text-muted-foreground">
      {virada == null ? "não vale" : `até ${usd(virada)}/mês`}
      {virada != null && d.viradaPior == null ? (
        <span className="block">se {ULTIMO_ANO} repetir</span>
      ) : null}
    </span>
  );
}

/** A decisão como na aba Decisão: com custos, o veredito; sem, até quanto comprar vale. */
function Selo({ d, preenchido }: { d: Decisao; preenchido: boolean }) {
  const v = VEREDITO[d.veredito];
  const Icone = v.icone;
  if (d.veredito === "novo" || preenchido)
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold",
          v.fundo,
          v.cor,
        )}
      >
        <Icone aria-hidden className="size-3.5" />
        {v.rotulo}
        {comSinal(d.carros)}
      </span>
    );
  const virada = d.viradaPior ?? d.viradaUltimo;
  if (virada == null)
    return <span className="text-sm text-muted-foreground">Comprar não vale</span>;
  return (
    <span className="text-sm text-foreground">
      Comprar vale até <strong className="whitespace-nowrap">{usd(virada)}/mês</strong>
      {d.viradaPior == null ? (
        <span className="block text-xs text-muted-foreground">só se {ULTIMO_ANO} se repetir</span>
      ) : null}
    </span>
  );
}

/** Uma linha por categoria, para colar no WhatsApp (negrito com *). */
function resumo(linhas: Linha[], cen: Cenario, preenchido: boolean) {
  const decisao = (d: Decisao) => {
    if (d.veredito === "novo" || preenchido)
      return `${VEREDITO[d.veredito].rotulo}${comSinal(d.carros)}`;
    const v = d.viradaPior ?? d.viradaUltimo;
    if (v == null) return "comprar não vale";
    return `comprar vale até ${usd(v)}/mês${d.viradaPior == null ? ` só se ${ULTIMO_ANO} se repetir` : ""}`;
  };
  return [
    `*Frota ${ANOS[ANOS.length - 1]! + 1} — números no ${NOMES[cen].toLowerCase()}*`,
    ...linhas.map((l) =>
      l.d.veredito === "novo"
        ? `• *${l.cat}*: ${decisao(l.d)} (${l.d.mesesHistorico} meses de histórico)`
        : `• *${l.cat}*: ${decisao(l.d)} — ${l.esgAno} dias esgotados; 1 carro a mais faturaria ${usdCurto(l.ganho)}/ano${l.media ? ` (um da frota: ${usdCurto(l.media)})` : ""}`,
    ),
  ].join("\n");
}

/* Por dentro de uma categoria ------------------------------------------------------------------ */

function PorDentro({
  base,
  vista,
  cat,
  linha,
  porCusto,
  salvo,
  preenchido,
  cen,
}: {
  base: Calculo;
  vista: Calculo;
  cat: string;
  linha: Linha;
  porCusto: Map<number, Map<string, Decisao>>;
  salvo: number | null;
  preenchido: boolean;
  cen: Cenario;
}) {
  const kpis = [
    { rotulo: "Dias esgotados", valor: String(linha.esgAno), nota: "no ano" },
    {
      rotulo: "Um carro da frota faturou",
      valor: linha.media ? usdCurto(linha.media) : "—",
      nota: "por ano",
    },
    {
      rotulo: "Um carro a mais faturaria",
      valor: usdCurto(linha.ganho),
      nota: linha.media
        ? `${Math.round((linha.ganho / linha.media) * 100)}% de um da frota`
        : "por ano",
    },
    ...(linha.custoAno
      ? [{ rotulo: "Custo de um carro novo", valor: usdCurto(linha.custoAno), nota: "por ano" }]
      : []),
  ];
  return (
    <section aria-label={`Por dentro de ${cat}`}>
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-3xl font-bold text-foreground">{cat}</h2>
          <Selo d={linha.d} preenchido={preenchido} />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {linha.frota} carros hoje · ocupação de {pct(linha.d.ocupMedia)} em {ULTIMO_ANO}
          {linha.d.cheios.length ? ` · acima de 90% em ${listaMeses(linha.d.cheios)}` : ""}
        </p>
      </header>

      <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.rotulo}>
            <dt className="text-xs text-muted-foreground">{k.rotulo}</dt>
            <dd className="mt-1 text-2xl font-bold text-foreground">{k.valor}</dd>
            <dd className="text-xs text-muted-foreground">
              {k.nota} · {NOMES[cen].toLowerCase()}
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-14 grid grid-cols-1 gap-x-12 gap-y-14 xl:grid-cols-2 [&>*]:min-w-0">
        <Faixa vista={vista} cat={cat} />
        <Falta base={base} cat={cat} />
        <Proximos base={base} cat={cat} linha={linha} />
        <div className="space-y-12">
          <Firmeza cat={cat} porCusto={porCusto} salvo={salvo} />
          <AnoAAno vista={vista} cat={cat} />
        </div>
      </div>

      <div className="mt-10 flex flex-wrap gap-x-8">
        <Recolher rotulo="Ver a conta do carro a mais, mês a mês">
          <Conta base={base} cat={cat} cen={cen} />
        </Recolher>
      </div>
      <Recolher rotulo={`Ver ${cat} mês a mês, em tabela`} className="mt-1">
        <MesAMes vista={vista} cat={cat} />
      </Recolher>
    </section>
  );
}

/** Título de um gráfico; a explicação fica na interrogação. */
function SubTitulo({ children, nota }: { children: ReactNode; nota: string }) {
  return (
    <h3 className="mb-4 flex items-center gap-1.5 text-lg font-semibold text-foreground">
      {children}
      <InfoPopover icon={CircleHelp} ariaLabel="O que é este gráfico" text={nota} />
    </h3>
  );
}

type PontoFaixa = {
  m: string;
  faixa: [number, number] | null;
  atual: number | null;
  pior: { pv: number | null; ano: number | null };
  melhor: { pv: number | null; ano: number | null };
  fragil: boolean;
};

function Faixa({ vista, cat }: { vista: Calculo; cat: string }) {
  const ref = vista.refs.get(cat)!;
  const aberto = mesAberto();
  const dados: PontoFaixa[] = MESES.map((m, i) => {
    const p = ref.pior[i]!;
    const b = ref.melhor[i]!;
    const pequeno = (a: number | null) =>
      a != null && lerMes(vista.h, cat, a, i + 1).frota < FROTA_PEQUENA;
    const emAberto = vista.modo === "criacao" && chave(ULTIMO_ANO, i + 1) >= aberto;
    return {
      m,
      faixa: p.pv != null && b.pv != null ? [p.pv, b.pv] : null,
      atual: emAberto ? null : lerMes(vista.h, cat, ULTIMO_ANO, i + 1).porVeiculo,
      pior: p,
      melhor: b,
      fragil: pequeno(p.ano) || pequeno(b.ano),
    };
  });
  const frageis = dados.flatMap((d, i) => (d.fragil ? [i] : []));
  return (
    <div>
      <SubTitulo nota={AJUDA.faixa}>Faturamento por carro: do pior ao melhor ano</SubTitulo>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={dados} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="m" {...axis} tickLine={false} axisLine={false} />
            <YAxis {...axis} tickLine={false} axisLine={false} width={52} tickFormatter={usdAxis} />
            <Tooltip content={<DicaFaixa />} cursor={{ stroke: "var(--border)" }} />
            <Legend {...legendProps} />
            <Area
              dataKey="faixa"
              name="Do pior ao melhor ano"
              fill={tom(30)}
              stroke={tom(45)}
              isAnimationActive={false}
            />
            <Line
              dataKey="atual"
              name={String(ULTIMO_ANO)}
              stroke="var(--brand-vivid)"
              strokeWidth={2.5}
              dot={{ r: 3, fill: "var(--brand-vivid)", strokeWidth: 0 }}
              activeDot={{ r: 6, strokeWidth: 2, stroke: "var(--background)" }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {frageis.length || vista.modo === "criacao" ? (
        <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
          {frageis.length ? (
            <li className="flex items-start gap-1.5">
              <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
              Faixa frágil em {listaMeses(frageis)}: o pior ou o melhor ano tinha menos de{" "}
              {FROTA_PEQUENA} carros nesta categoria.
            </li>
          ) : null}
          {vista.modo === "criacao" ? (
            <li>O mês em andamento fica fora: por criação ele ainda não fechou.</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

function DicaFaixa({
  active,
  payload,
}: {
  active?: boolean;
  payload?: readonly { payload?: PontoFaixa }[];
}) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  return (
    <div style={tooltipStyle} className="space-y-1 px-3 py-2 text-xs tabular-nums">
      <p className="font-semibold">{d.m}</p>
      <p>
        Melhor: {usd(d.melhor.pv)}
        {d.melhor.ano ? ` (${d.melhor.ano})` : ""}
      </p>
      <p>
        Pior: {usd(d.pior.pv)}
        {d.pior.ano ? ` (${d.pior.ano})` : ""}
      </p>
      <p>
        {ULTIMO_ANO}: {usd(d.atual)}
      </p>
      {d.fragil ? <p>Faixa com um ano de menos de {FROTA_PEQUENA} carros</p> : null}
    </div>
  );
}

function Falta({ base, cat }: { base: Calculo; cat: string }) {
  const grade = ANOS.map((ano) => ({
    ano,
    meses: MESES.map((_, i) => {
      const m = lerMes(base.h, cat, ano, i + 1);
      return {
        frota: m.frota,
        ocup: m.ocupacao,
        esg: m.frota ? diasEsgotados(base.h, cat, ano, i + 1) : null,
      };
    }),
  }));
  const tot = grade.map((g) => g.meses.reduce((s, m) => s + (m.esg ?? 0), 0));
  return (
    <div>
      <SubTitulo nota={AJUDA.falta}>Quando faltou carro</SubTitulo>
      <table className="w-full table-fixed border-separate border-spacing-[3px] text-xs tabular-nums">
        <thead>
          <tr className="text-muted-foreground">
            <th className="w-11" />
            {MESES.map((m) => (
              <th key={m} className="pb-1 text-center font-medium">
                {m[0]}
              </th>
            ))}
            <th className="w-10 pb-1 text-right font-medium">Ano</th>
          </tr>
        </thead>
        <tbody>
          {grade.map((g, k) => (
            <tr key={g.ano}>
              <th scope="row" className="pr-1 text-left font-medium text-foreground">
                {g.ano}
              </th>
              {g.meses.map((c, i) => (
                <td
                  key={i}
                  title={
                    c.esg == null
                      ? `${MESES[i]}/${g.ano}: sem frota`
                      : `${MESES[i]}/${g.ano}: ${c.esg} dias esgotados · ${pct(c.ocup)} de ocupação · ${c.frota.toFixed(1)} carros`
                  }
                  className={cn(
                    "h-10 rounded-md text-center font-medium",
                    c.esg == null
                      ? "text-muted-foreground/50"
                      : c.esg / 31 > 0.55
                        ? "text-background"
                        : "text-foreground",
                  )}
                  style={{ background: c.esg == null ? "transparent" : corDias(c.esg) }}
                >
                  {c.esg ?? "·"}
                </td>
              ))}
              <td className="text-right font-semibold text-foreground">{tot[k]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Proximos({ base, cat, linha }: { base: Calculo; cat: string; linha: Linha }) {
  const pr = premissasDe(SIM_PADRAO);
  const dados = Array.from({ length: 6 }, (_, k) => ({
    k: `${k + 1}º`,
    ...Object.fromEntries(
      CENARIOS.map((c) => [
        c,
        proximoCarro(base.h, cat, base.refs.get(cat)!, base.frota.get(cat)!, k, pr, c),
      ]),
    ),
  })) as ({ k: string } & Record<Cenario, number>)[];
  return (
    <div>
      <SubTitulo nota={AJUDA.proximos}>Quanto rendem os próximos carros</SubTitulo>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={dados} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="k" {...axis} tickLine={false} axisLine={false} />
            <YAxis {...axis} tickLine={false} axisLine={false} width={52} tickFormatter={usdAxis} />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.4 }}
              contentStyle={tooltipStyle}
              itemStyle={{ color: "var(--popover-foreground)" }}
              formatter={(v: number, n: string) => [`${usd(v)}/ano`, n]}
              labelFormatter={(k: string) => `${k} carro a mais`}
            />
            <Legend {...legendProps} />
            {CENARIOS.map((c) => (
              <Bar
                key={c}
                dataKey={c}
                name={NOMES[c]}
                fill={COR_CENARIO[c]}
                radius={[4, 4, 0, 0]}
                maxBarSize={22}
                isAnimationActive={false}
              />
            ))}
            {linha.custoAno ? (
              <ReferenceLine
                y={linha.custoAno}
                stroke="var(--warning)"
                strokeWidth={2}
                label={{
                  value: "custo por ano",
                  position: "insideTopRight",
                  fill: "var(--warning)",
                  fontSize: 11,
                }}
              />
            ) : null}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** A conta do 1º carro a mais, mês a mês, para conferir à mão: dias esgotados × diária média do mês de referência. */
function Conta({ base, cat, cen }: { base: Calculo; cat: string; cen: Cenario }) {
  const c = contaCenario(base.h, cat, base.refs.get(cat)!, cen);
  const { meses, dias, ganho, frota } = c;
  const ok = meses.filter((m): m is MesConta => m != null);
  const linhas: {
    nome: string;
    v: (m: NonNullable<(typeof meses)[number]>) => string;
    total: string;
    forte?: boolean;
  }[] = [
    { nome: `Ano usado (${NOMES[cen].toLowerCase()})`, v: (m) => String(m.ano), total: "" },
    { nome: "Dias esgotados", v: (m) => String(m.esg), total: String(dias) },
    { nome: "Diária média", v: (m) => usd(m.dm), total: dias ? usd(ganho / dias) : "—" },
    {
      nome: "Um carro a mais faturaria",
      v: (m) => usd(m.ganho),
      total: usd(ganho),
      forte: true,
    },
    { nome: "Um carro da frota faturou", v: (m) => usd(m.pv), total: usd(frota) },
  ];
  return (
    <div>
      <p className="mb-3 text-sm text-muted-foreground">
        Carro a mais = dias esgotados × diária média, até o que um carro da frota fez no mês. Cada
        mês vem do ano que o {NOMES[cen].toLowerCase()} escolheu.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-sm tabular-nums">
          <thead>
            <tr className="border-b border-border text-xs text-muted-foreground">
              <th className="py-2 pr-3 text-left font-medium">
                <span className="sr-only">Linha</span>
              </th>
              {MESES.map((m) => (
                <th key={m} className="px-2 py-2 text-right font-medium">
                  {m}
                </th>
              ))}
              <th className="py-2 pl-3 text-right font-medium text-foreground">Ano</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {linhas.map((l) => (
              <tr key={l.nome} className={cn(l.forte && "bg-secondary/40")}>
                <td
                  className={cn(
                    "whitespace-nowrap py-2.5 pr-3",
                    l.forte ? "font-semibold text-foreground" : "text-muted-foreground",
                  )}
                >
                  {l.nome}
                </td>
                {meses.map((m, i) => (
                  <td
                    key={i}
                    className={cn(
                      "px-2 py-2.5 text-right",
                      l.forte ? "font-semibold text-foreground" : "text-foreground/90",
                    )}
                  >
                    {m ? l.v(m) : "—"}
                  </td>
                ))}
                <td className="py-2.5 pl-3 text-right font-semibold text-foreground">{l.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Firmeza({
  cat,
  porCusto,
  salvo,
}: {
  cat: string;
  porCusto: Map<number, Map<string, Decisao>>;
  salvo: number | null;
}) {
  const valores = [...new Set([...CUSTOS_TESTE, ...(salvo ? [salvo] : [])])].sort((a, b) => a - b);
  return (
    <div>
      <SubTitulo nota={AJUDA.firmeza}>Se o carro custasse por mês…</SubTitulo>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {valores.map((cm) => {
          const d = porCusto.get(cm)?.get(cat);
          if (!d) return null;
          const v = VEREDITO[d.veredito];
          const Icone = v.icone;
          return (
            <li
              key={cm}
              className={cn(
                "flex items-center justify-between gap-3 rounded-lg px-3 py-2.5",
                v.fundo,
                cm === salvo && "ring-2 ring-foreground/40",
              )}
            >
              <span className="text-sm tabular-nums text-foreground">
                {usd(cm)}
                {cm === salvo ? <span className="text-muted-foreground"> · salvo</span> : null}
              </span>
              <span className={cn("inline-flex items-center gap-1.5 text-xs font-semibold", v.cor)}>
                <Icone aria-hidden className="size-3.5" />
                {v.rotulo}
                {comSinal(d.carros)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AnoAAno({ vista, cat }: { vista: Calculo; cat: string }) {
  const r = ANOS.map((a) => resumoAno(vista.h, cat, a));
  const linhas: {
    nome: string;
    v: (x: (typeof r)[number]) => number | null;
    fmt: (v: number) => string;
    modo: "percent" | "pp";
    neutro?: boolean;
  }[] = [
    {
      nome: "Frota média",
      v: (x) => (x.meses ? x.frota : null),
      fmt: (v) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }),
      modo: "percent",
      neutro: true,
    },
    { nome: "Ocupação", v: (x) => x.ocupacao, fmt: (v) => pct(v), modo: "pp" },
    { nome: "Diária média", v: (x) => x.diaria, fmt: (v) => usd(v), modo: "percent" },
    { nome: "Fatura por carro", v: (x) => x.porCarro, fmt: (v) => usdCurto(v), modo: "percent" },
  ];
  return (
    <div>
      <h3 className="mb-3 text-lg font-semibold text-foreground">Ano a ano</h3>
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th className="py-2 text-left font-medium">
              <span className="sr-only">Medida</span>
            </th>
            {ANOS.map((a) => (
              <th key={a} className="py-2 text-right font-medium">
                {a}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {linhas.map((l) => {
            const vs = r.map(l.v);
            const ult = vs.length - 1;
            return (
              <tr key={l.nome}>
                <td className="py-2.5 text-muted-foreground">{l.nome}</td>
                {vs.map((v, k) => (
                  <td key={k} className="py-2.5 text-right align-top">
                    <span className={cn(k === ult && "font-semibold text-foreground")}>
                      {v == null ? "—" : l.fmt(v)}
                    </span>
                    {k === ult && !l.neutro ? (
                      <div>
                        <DeltaBadge current={v} previous={vs[k - 1]} mode={l.modo} />
                      </div>
                    ) : null}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MesAMes({ vista, cat }: { vista: Calculo; cat: string }) {
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-xs text-muted-foreground">
        US$ por carro no mês; embaixo, carros e ocupação.
      </p>
      <table className="w-full min-w-[1000px] text-sm tabular-nums">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th className="py-2 pr-3 text-left font-medium">Ano</th>
            {MESES.map((m) => (
              <th key={m} className="px-2 py-2 text-right font-medium">
                {m}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {ANOS.map((ano) => (
            <tr key={ano}>
              <td className="py-2.5 pr-3 font-medium text-foreground">{ano}</td>
              {MESES.map((_, i) => {
                const m = lerMes(vista.h, cat, ano, i + 1);
                return (
                  <td key={i} className="px-2 py-2.5 text-right">
                    {m.porVeiculo == null ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <>
                        <span className="text-foreground">
                          {Math.round(m.porVeiculo).toLocaleString("pt-BR")}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {m.frota.toFixed(0)} · {pct(m.ocupacao)}
                        </span>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* A frota inteira mês a mês -------------------------------------------------------------------- */

const SERIES_ANO = ANOS.map((a) => ({ chave: String(a), rotulo: String(a), cor: COR_ANO[a] }));

function Sazonalidade({ vista }: { vista: Calculo }) {
  const aberto = mesAberto();
  const [mes, setMes] = useState<number | null>(null);
  const { oculta, alternar } = useSeries(SERIES_ANO);
  const series = ANOS.map((a) => ({
    a,
    v: sazonalidade(vista.h, vista.cats, a).map((x, i) =>
      vista.modo === "criacao" && chave(a, i + 1) >= aberto ? null : x,
    ),
  }));
  const dados = MESES.map((m, i) => ({
    m,
    ...Object.fromEntries(series.map((s) => [s.a, s.v[i]])),
  }));
  return (
    <section aria-label="A frota inteira, mês a mês">
      <Titulo ajuda={AJUDA.saz}>A frota inteira, mês a mês</Titulo>
      <LegendaClicavel series={SERIES_ANO} oculta={oculta} alternar={alternar} />
      <div className="mt-3 h-80">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={dados}
            margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
            className="cursor-pointer"
            onClick={(e) => {
              const i = e?.activeTooltipIndex;
              if (typeof i === "number") setMes((m) => (m === i + 1 ? null : i + 1));
            }}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="m" {...axis} tickLine={false} axisLine={false} />
            <YAxis {...axis} tickLine={false} axisLine={false} width={56} tickFormatter={usdAxis} />
            <Tooltip
              contentStyle={tooltipStyle}
              itemStyle={{ color: "var(--popover-foreground)" }}
              formatter={(v: number, n: string) => [`${usd(v)} por carro`, n]}
            />
            {ANOS.map((a) => (
              <Line
                key={a}
                dataKey={String(a)}
                hide={oculta(String(a))}
                name={String(a)}
                stroke={COR_ANO[a]}
                strokeWidth={a === ULTIMO_ANO ? 2.5 : 2}
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--background)" }}
                isAnimationActive={false}
              />
            ))}
            {mes ? (
              <ReferenceLine x={MESES[mes - 1]!} stroke="var(--foreground)" strokeDasharray="3 3" />
            ) : null}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Ver um mês por categoria:</span>
        <div role="group" aria-label="Mês por categoria" className="flex flex-wrap gap-1">
          {MESES.map((m, i) => (
            <button
              key={m}
              type="button"
              aria-pressed={mes === i + 1}
              onClick={() => setMes((x) => (x === i + 1 ? null : i + 1))}
              className={cn(
                "min-h-9 min-w-10 rounded-md border px-2 text-sm",
                mes === i + 1
                  ? "border-[var(--brand-vivid)] bg-[var(--brand-vivid)]/15 font-semibold text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      {mes ? <MesPorCategoria vista={vista} mes={mes} /> : null}
    </section>
  );
}

/** Um mês da frota inteira aberto por categoria: faturamento por carro e ocupação, nos três anos. */
function MesPorCategoria({ vista, mes }: { vista: Calculo; mes: number }) {
  const aberto = mesAberto();
  const linhas = vista.cats
    .map((cat) => ({
      cat,
      anos: ANOS.map((a) =>
        vista.modo === "criacao" && chave(a, mes) >= aberto ? null : lerMes(vista.h, cat, a, mes),
      ),
    }))
    .sort((a, b) => (b.anos.at(-1)?.porVeiculo ?? -1) - (a.anos.at(-1)?.porVeiculo ?? -1));
  const escala = Math.max(1, ...linhas.flatMap((l) => l.anos.map((x) => x?.porVeiculo ?? 0)));
  return (
    <div className="mt-6 overflow-x-auto">
      <p className="mb-3 text-base font-semibold text-foreground">
        {MESES_LONGOS[mes - 1]}, categoria por categoria
        <span className="ml-2 text-sm font-normal text-muted-foreground">
          faturamento por carro · ocupação
        </span>
      </p>
      <table className="w-full min-w-[720px] text-sm tabular-nums">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="py-2 pr-4 font-medium">Categoria</th>
            {ANOS.map((a) => (
              <th key={a} className="px-4 py-2 font-medium">
                {a}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {linhas.map((l) => (
            <tr key={l.cat}>
              <td className="py-2 pr-4 font-medium text-foreground">{l.cat}</td>
              {l.anos.map((x, i) => (
                <td key={ANOS[i]} className="px-4 py-2">
                  {x?.porVeiculo != null ? (
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="h-2 rounded-sm"
                        style={{
                          width: `${(x.porVeiculo / escala) * 80}px`,
                          background: COR_ANO[ANOS[i]!],
                        }}
                      />
                      <span className="text-foreground">{usd(x.porVeiculo)}</span>
                      <span className="text-muted-foreground">· {pct(x.ocupacao)}</span>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Quantos dias antes da retirada o cliente reserva: o carro precisa estar à venda no HQ esse tempo antes. */
function Antecedencia({
  ante,
  cats,
}: {
  ante: Map<string, { mediana: number | null; n: number; porMes: (number | null)[] }> | null;
  cats: string[];
}) {
  if (!ante)
    return (
      <section aria-label="Antecedência das reservas">
        <Titulo>Com quanta antecedência o cliente reserva</Titulo>
        <Skeleton className="h-64 rounded-xl" />
      </section>
    );
  const linhas = cats.map((cat) => ({ cat, ...ante.get(cat)! })).filter((l) => l.n);
  const todos = linhas.flatMap((l) => l.porMes.filter((v): v is number => v != null));
  const max = Math.max(1, ...todos);
  const ord = [...linhas].sort((a, b) => (b.mediana ?? 0) - (a.mediana ?? 0));
  return (
    <section aria-label="Antecedência das reservas">
      <Titulo ajuda="Dias entre a criação da reserva e a retirada (mediana: metade das reservas foi feita com mais antecedência que isso). Por mês de retirada; vazio = menos de 5 reservas. Reservas confirmadas desde 2024.">
        Com quanta antecedência o cliente reserva
      </Titulo>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm tabular-nums">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-2 pr-4 font-medium">Categoria</th>
              <th className="px-3 py-2 text-right font-medium">Mediana</th>
              {MESES.map((m) => (
                <th key={m} className="px-0.5 py-2 text-center font-medium">
                  {m}
                </th>
              ))}
              <th className="py-2 pl-3 text-right font-medium">Reservas</th>
            </tr>
          </thead>
          <tbody>
            {ord.map((l) => (
              <tr key={l.cat} className="border-b border-border">
                <td className="py-1.5 pr-4 font-medium text-foreground">{l.cat}</td>
                <td className="px-3 py-1.5 text-right font-semibold text-foreground">
                  {l.mediana != null ? `${Math.round(l.mediana)} dias` : "—"}
                </td>
                {l.porMes.map((v, i) => (
                  <td key={i} className="px-0.5 py-1.5">
                    <span
                      title={
                        v != null
                          ? `${MESES_LONGOS[i]}: ${Math.round(v)} dias`
                          : `${MESES_LONGOS[i]}: poucas reservas`
                      }
                      className={cn(
                        "flex h-8 items-center justify-center rounded-sm text-xs",
                        v != null && v / max > 0.6
                          ? "font-semibold text-[var(--background)]"
                          : "text-foreground",
                      )}
                      style={{ background: v != null ? tom(8 + (v / max) * 82) : "transparent" }}
                    >
                      {v != null ? Math.round(v) : "·"}
                    </span>
                  </td>
                ))}
                <td className="py-1.5 pl-3 text-right text-muted-foreground">
                  {l.n.toLocaleString("pt-BR")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
