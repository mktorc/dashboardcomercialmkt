import { Fragment, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  CircleHelp,
  TriangleAlert,
} from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { InfoPopover } from "@/components/dashboard/KpiCard";
import { Contra, Titulo } from "@/components/dashboard/painel";
import { SortHeader, sortRows, type SortState } from "@/components/dashboard/SortHeader";
import { axis, CHART_PRIMARY, tooltipStyle, usdAxis } from "@/components/dashboard/chart-theme";
import { Skeleton } from "@/components/ui/skeleton";
import { brl, pct } from "@/lib/analytics";
import { rotuloAnterior, type SellerRow } from "@/lib/comercial";
import { commissionFor, formatPp, goalDeltaPp } from "@/lib/commercial-goals";
import { diasRestantes, nomeDoMes, resumoMeta } from "@/lib/resumo-meta";
import { cn } from "@/lib/utils";

const n = (v: number) => v.toLocaleString("pt-BR");
const sinal = (v: number) => `${v >= 0 ? "+" : "−"}${brl(Math.abs(v))}`;
const fmtVar = (v: number, pp = false) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${pp ? " p.p." : "%"}`;

/** Variação contra o período anterior; a seta acompanha a cor. */
function VsAnterior({ v, pp = false, rotulo }: { v: number; pp?: boolean; rotulo: string }) {
  const Seta = v >= 0 ? ArrowUp : ArrowDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap text-sm",
        v >= 0 ? "text-success" : "text-destructive",
      )}
    >
      <Seta aria-hidden className="size-3.5" />
      {fmtVar(v, pp)} <span className="text-muted-foreground">{rotulo}</span>
    </span>
  );
}

export type LinhaVendedor = SellerRow & {
  emAberto: number;
  atrasadas: number;
  /** Só no Gerencial: mediana da 1ª resposta (min) e atendimentos acima de 15 min. */
  respostaMin?: number | null;
  respostaAcima?: number;
  respostaTotal?: number;
};
type Metas = { revenue: number; ticket: number; discount: number; conversion: number };
type Ocupacao = {
  month: string;
  rate: number | undefined;
  yearAgo: number | undefined;
  goal: number | undefined;
};

export function PainelOperacional({
  kpis,
  metas,
  ritmo,
  from,
  to,
  hoje,
  vendedores,
  acumulado,
  ocupacao,
  atrasos,
  totalAtrasos,
  semTarefa,
  semVendedor,
  abrir,
  falhou,
  avisos,
  acoesVendedores,
  children,
}: {
  /** Gerencial: o que merece atenção, logo abaixo da placa. */
  avisos?: ReactNode;
  /** Controles ao lado do título Vendedores (Gerencial). */
  acoesVendedores?: ReactNode;
  /** Ausente enquanto carrega. */
  kpis:
    | {
        faturamento: number;
        reservas: number;
        oportunidades: number;
        oportunidadesVar: number;
        faturamentoVar: number;
        ticketVar: number;
        conversaoDiffPp: number;
        ticket: number;
        descontoPct: number;
        conversao: number;
      }
    | undefined;
  metas: Metas;
  /** Faturamento esperado até a data final do recorte. */
  ritmo: number;
  from: string;
  to: string;
  hoje: string;
  vendedores: LinhaVendedor[];
  acumulado: { dia: string; vendido: number | null; esperado: number | null }[];
  ocupacao: Ocupacao[];
  atrasos: { name: string; noTask: number }[];
  /** Ausentes enquanto carregam. */
  totalAtrasos: number | undefined;
  semTarefa: number | undefined;
  semVendedor: number | undefined;
  abrir: { atrasos: () => void; semTarefa: () => void; semVendedor: () => void };
  falhou: boolean;
  children?: ReactNode;
}) {
  if (!kpis && !falhou)
    return (
      <div role="status" aria-label="Carregando o painel" className="space-y-10">
        <Skeleton className="h-72 rounded-3xl" />
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  const resumo = kpis
    ? resumoMeta({ vendido: kpis.faturamento, meta: metas.revenue, from, to, hoje })
    : null;
  return (
    <div className="space-y-14">
      {kpis && resumo ? (
        <>
          <Pista
            variacao={kpis.faturamentoVar}
            rotulo={rotuloAnterior(from, to)}
            to={to}
            resumo={resumo}
            vendido={kpis.faturamento}
            meta={metas.revenue}
            ritmo={ritmo}
          />
          {avisos}
          <div className="grid gap-x-12 gap-y-10 lg:grid-cols-12">
            <section className="min-w-0 lg:col-span-7">
              <Titulo nota="Soma das reservas criadas, dia a dia.">Faturamento acumulado</Titulo>
              <Acumulado dados={acumulado} comRitmo={resumo.comparavel && metas.revenue > 0} />
            </section>
            <section className="lg:col-span-5">
              <Titulo nota="Média da equipe no período.">Qualidade da venda</Titulo>
              <Indicadores
                kpis={kpis}
                metas={metas}
                dias={diasEntre(from, to)}
                rotulo={rotuloAnterior(from, to)}
              />
            </section>
          </div>
          <Placar
            acoes={acoesVendedores}
            comResposta={vendedores.some((v) => v.respostaTotal !== undefined)}
            diasRest={resumo.comparavel ? diasRestantes(to, hoje) : 0}
            linhas={vendedores}
            equipe={metas.revenue > 0 ? kpis.faturamento / metas.revenue : 0}
            ritmo={resumo.comparavel && metas.revenue > 0 ? ritmo / metas.revenue : null}
            fator={
              resumo.projecao !== null && kpis.faturamento > 0
                ? resumo.projecao / kpis.faturamento
                : null
            }
          />
        </>
      ) : null}
      <div className="grid gap-x-12 gap-y-14 lg:grid-cols-12">
        <section className="lg:col-span-7">
          <Titulo nota="Carteira ativa inteira, sem filtro de datas.">Precisa de ação hoje</Titulo>
          <Pendencias
            atrasos={atrasos}
            totalAtrasos={totalAtrasos}
            semTarefa={semTarefa}
            semVendedor={semVendedor}
            abrir={abrir}
          />
        </section>
        <section className="lg:col-span-5">
          <Titulo nota="O que já está reservado. A marca branca é quanto o mês fechou no ano passado.">
            Ocupação da frota
          </Titulo>
          <Frota meses={ocupacao} />
        </section>
      </div>
      {children}
    </div>
  );
}

const diasEntre = (from: string, to: string) =>
  Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1);

/** A abertura: o mês como uma pista, com o ponto onde a equipe está e onde deveria estar hoje. */
function Pista({
  resumo,
  vendido,
  meta,
  ritmo,
  to,
  variacao,
  rotulo,
}: {
  variacao: number;
  rotulo: string;
  to: string;
  resumo: ReturnType<typeof resumoMeta>;
  vendido: number;
  meta: number;
  ritmo: number;
}) {
  const feito = meta > 0 ? Math.min(100, (vendido / meta) * 100) : 0;
  const alvo = meta > 0 ? Math.min(100, (ritmo / meta) * 100) : 0;
  const diferenca = vendido - ritmo;
  const Icone = diferenca >= 0 ? Check : TriangleAlert;
  return (
    <section aria-label="Meta da equipe" className="placa">
      <div className="px-3 py-3 sm:px-6 sm:py-5">
        <h2 className="max-w-[24ch] text-3xl font-bold leading-tight sm:text-5xl">
          {resumo.titulo}
        </h2>
        {resumo.detalhe ? (
          <p className="mt-3 max-w-[70ch] text-base sm:text-lg">{resumo.detalhe}</p>
        ) : null}
        <p className="mt-2 flex items-center gap-1.5 text-base font-medium">
          {variacao >= 0 ? (
            <ArrowUp aria-hidden className="size-4" />
          ) : (
            <ArrowDown aria-hidden className="size-4" />
          )}
          Faturamento {fmtVar(variacao)} {rotulo}
        </p>
        {resumo.projecao !== null ? (
          <div className="mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-white/25 pt-4">
            <p className="text-sm font-medium">Neste ritmo, {nomeDoMes(to)} fecha em</p>
            <p className="text-2xl font-bold tabular-nums sm:text-3xl">~{brl(resumo.projecao)}</p>
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold">
              {resumo.projecao >= meta ? (
                <Check aria-hidden className="size-4" />
              ) : (
                <TriangleAlert aria-hidden className="size-4" />
              )}
              {resumo.projecao >= meta
                ? "acima da meta"
                : `${brl(meta - resumo.projecao)} abaixo da meta`}
            </p>
          </div>
        ) : null}
        {resumo.comparavel ? (
          <>
            <div className="relative mt-12">
              {/* Rótulo do ritmo: ancora pela borda quando está perto das pontas. */}
              <p
                className="absolute -top-7 whitespace-nowrap text-sm font-medium"
                style={
                  alvo > 60
                    ? { right: `${100 - alvo}%` }
                    : { left: `${alvo}%`, transform: alvo < 25 ? undefined : "translateX(-50%)" }
                }
              >
                Esperado até aqui: {brl(ritmo)}
              </p>
              <div
                role="img"
                aria-label={`${pct(vendido / meta)} da meta; o esperado até aqui é ${pct(ritmo / meta)}`}
                className="pista"
              >
                <div className="pista-feito" style={{ width: `${feito}%` }} />
              </div>
              <div
                aria-hidden
                className="absolute -inset-y-1.5 w-0.5 -translate-x-1/2 bg-white"
                style={{ left: `${alvo}%` }}
              />
            </div>
            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <p className="flex items-center gap-2 text-base font-semibold">
                <Icone aria-hidden className="size-5" />
                {pct(vendido / meta)} da meta, {brl(Math.abs(diferenca))}{" "}
                {diferenca >= 0 ? "à frente do ritmo" : "atrás do ritmo"}
              </p>
              <p className="text-sm">Meta: {brl(meta)}</p>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

function Acumulado({
  dados,
  comRitmo,
}: {
  dados: { dia: string; vendido: number | null; esperado: number | null }[];
  comRitmo: boolean;
}) {
  const ultimo = [...dados].reverse().find((d) => d.vendido != null);
  return (
    <>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            // Sem a linha esperada, os dias que ainda não chegaram seriam só espaço vazio.
            data={comRitmo ? dados : dados.filter((d) => d.vendido != null)}
            margin={{ top: 24, right: 12, left: 0, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="dia" {...axis} tickLine={false} axisLine={false} minTickGap={28} />
            <YAxis {...axis} tickLine={false} axisLine={false} width={52} tickFormatter={usdAxis} />
            <Tooltip
              contentStyle={tooltipStyle}
              itemStyle={{ color: "var(--popover-foreground)" }}
              formatter={(v: number, nome: string) => [brl(v), nome]}
            />
            {comRitmo ? (
              <Line
                isAnimationActive={false}
                type="linear"
                dataKey="esperado"
                name="Esperado"
                stroke="var(--muted-foreground)"
                strokeWidth={2}
                strokeDasharray="2 6"
                strokeLinecap="round"
                dot={false}
              />
            ) : null}
            <Area
              isAnimationActive={false}
              type="linear"
              dataKey="vendido"
              name="Vendido"
              stroke={CHART_PRIMARY}
              strokeWidth={3}
              fill={CHART_PRIMARY}
              fillOpacity={0.08}
              dot={false}
            />
            {ultimo?.vendido != null ? (
              <ReferenceDot
                x={ultimo.dia}
                y={ultimo.vendido}
                r={5}
                fill={CHART_PRIMARY}
                stroke="var(--background)"
                strokeWidth={2}
              />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex gap-5 text-sm text-muted-foreground">
        <span className="flex items-center gap-2">
          <span aria-hidden className="h-1 w-5 rounded-full bg-[var(--brand-vivid)]" /> Vendido
        </span>
        {comRitmo ? (
          <span className="flex items-center gap-2">
            <span aria-hidden className="w-5 border-t-2 border-dotted border-muted-foreground" />
            Esperado para bater a meta
          </span>
        ) : null}
      </div>
    </>
  );
}

function Indicadores({
  kpis,
  metas,
  dias,
  rotulo,
}: {
  rotulo: string;
  kpis: {
    reservas: number;
    oportunidades: number;
    oportunidadesVar: number;
    ticketVar: number;
    conversaoDiffPp: number;
    ticket: number;
    descontoPct: number;
    conversao: number;
  };
  metas: Metas;
  dias: number;
}) {
  const conv = goalDeltaPp(kpis.conversao, metas.conversion);
  const desc = goalDeltaPp(kpis.descontoPct, metas.discount);
  const itens = [
    {
      nome: "Conversão",
      valor: pct(kpis.conversao),
      meta: metas.conversion > 0 ? `meta ${pct(metas.conversion)}` : "sem meta",
      contra: conv === null ? null : <Contra bom={conv >= 0}>{formatPp(conv)}</Contra>,
      vs: <VsAnterior v={kpis.conversaoDiffPp} pp rotulo={rotulo} />,
      ajuda: `Reservas ÷ oportunidades criadas no período.\n${n(kpis.reservas)} ÷ ${n(kpis.oportunidades)} = ${pct(kpis.conversao)}`,
    },
    {
      nome: "Ticket médio",
      valor: brl(kpis.ticket),
      meta: metas.ticket > 0 ? `meta ${brl(metas.ticket)}` : "sem meta",
      contra:
        metas.ticket > 0 ? (
          <Contra bom={kpis.ticket >= metas.ticket}>{sinal(kpis.ticket - metas.ticket)}</Contra>
        ) : null,
      ajuda: "Faturamento ÷ número de reservas do período.",
      vs: <VsAnterior v={kpis.ticketVar} rotulo={rotulo} />,
    },
    {
      nome: "Desconto médio",
      valor: pct(kpis.descontoPct),
      meta: metas.discount > 0 ? `limite ${pct(metas.discount)}` : "sem limite",
      contra: desc === null ? null : <Contra bom={desc <= 0}>{formatPp(desc)}</Contra>,
      ajuda: "Desconto ÷ (valor cobrado + desconto) nas reservas do período. Quanto menor, melhor.",
      vs: null,
    },
    {
      nome: "Oportunidades",
      valor: n(kpis.oportunidades),
      meta: `${n(Math.round(kpis.oportunidades / dias))} por dia`,
      contra: null,
      vs: <VsAnterior v={kpis.oportunidadesVar} rotulo={rotulo} />,
      ajuda: "Oportunidades criadas no ClickMassa no período, sem as de agência de viagem.",
    },
  ];
  return (
    <dl className="divide-y divide-border">
      {itens.map((i) => (
        <div key={i.nome} className="flex items-center justify-between gap-4 py-4 first:pt-1">
          <dt>
            <span className="flex items-center gap-1.5 text-base font-medium text-foreground">
              {i.nome}
              <InfoPopover icon={CircleHelp} ariaLabel={`O que é ${i.nome}`} text={i.ajuda} />
            </span>
            <span className="text-sm text-muted-foreground">{i.meta}</span>
          </dt>
          <dd className="text-right">
            <span className="block text-3xl font-semibold leading-none text-foreground">
              {i.valor}
            </span>
            {i.contra ? <span className="mt-1.5 block">{i.contra}</span> : null}
            {i.vs ? <span className="mt-1 block">{i.vs}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function useUsdBrl() {
  return useQuery({
    queryKey: ["usd-brl"],
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL");
      if (!res.ok) throw new Error("cotação indisponível");
      const bid = Number((await res.json())?.USDBRL?.bid);
      if (!Number.isFinite(bid) || bid <= 0) throw new Error("cotação inválida");
      return bid;
    },
  });
}

type ChavePlacar =
  | "name"
  | "faturamento"
  | "conversao"
  | "ticket"
  | "descontoPct"
  | "emAberto"
  | "atrasadas"
  | "respostaMin";

const COLUNAS: { k: ChavePlacar; label: string; help: string }[] = [
  {
    k: "conversao",
    label: "Conversão",
    help: "Reservas ÷ oportunidades criadas no período.",
  },
  {
    k: "ticket",
    label: "Ticket médio",
    help: "Valor vendido ÷ reservas, contra a meta de ticket.",
  },
  {
    k: "descontoPct",
    label: "Desconto",
    help: "Desconto médio do vendedor, contra o limite. Quanto menor, melhor.",
  },
  {
    k: "emAberto",
    label: "Em aberto",
    help: "Oportunidades ativas na carteira do vendedor hoje, sem filtro de datas.",
  },
  {
    k: "atrasadas",
    label: "Com atraso",
    help: "Oportunidades abertas com pelo menos uma tarefa vencida, de qualquer período.",
  },
];

const SO_DESKTOP = "hidden md:table-cell";

/** Um vendedor por linha, com tudo que antes estava espalhado em seis gráficos. */
function Placar({
  linhas,
  equipe,
  ritmo,
  diasRest,
  fator,
  comResposta,
  acoes,
}: {
  acoes?: ReactNode;
  comResposta: boolean;
  diasRest: number;
  /** Quanto o mês fecha em relação ao vendido até hoje, no ritmo atual; nulo fora do mês corrente. */
  fator: number | null;
  linhas: LinhaVendedor[];
  equipe: number;
  /** Parte da meta que já deveria estar vendida (0 a 1); nulo quando o recorte não se compara. */
  ritmo: number | null;
}) {
  const [sort, setSort] = useState<SortState<ChavePlacar>>({ key: "faturamento", dir: -1 });
  const [aberto, setAberto] = useState<string | null>(null);
  const { data: dolar } = useUsdBrl();
  return (
    <section>
      <div className="flex flex-wrap items-start justify-between gap-x-6">
        <Titulo nota="Clique em um vendedor para ver tarefas e comissão.">Vendedores</Titulo>
        {acoes}
      </div>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full text-base md:min-w-[920px]">
          <thead className="hidden text-sm text-muted-foreground md:table-header-group">
            <tr className="border-b border-border">
              <SortHeader
                k="name"
                label="Vendedor"
                sort={sort}
                onSort={setSort}
                left
                className="pl-4"
              />
              <SortHeader
                k="faturamento"
                label="Vendido na meta individual"
                help={
                  "Barra: quanto da meta individual já foi vendido.\nFaixa clara: onde fecha o mês se mantiver o ritmo de hoje.\nMarca branca: quanto deveria estar vendido até a data final do período."
                }
                sort={sort}
                onSort={setSort}
                left
                className="md:w-[34%]"
              />
              {COLUNAS.map((c) => (
                <SortHeader key={c.k} {...c} className={SO_DESKTOP} sort={sort} onSort={setSort} />
              ))}
              {comResposta ? (
                <SortHeader
                  k="respostaMin"
                  label="1ª resposta"
                  help={
                    "Mediana do tempo entre a 1ª mensagem do cliente e a 1ª resposta do vendedor, nos atendimentos do período. Só conta o tempo dentro do expediente do vendedor na Fila de Leads (fora dele, o relógio fica parado).\nEmbaixo: quantos passaram de 15 minutos, contando os ainda sem resposta."
                  }
                  className={SO_DESKTOP}
                  sort={sort}
                  onSort={setSort}
                />
              ) : null}
              <th className="w-10">
                <span className="sr-only">Detalhes</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sortRows(linhas, sort).map((r) => {
              const expandido = aberto === r.key;
              const pessoa = r.key !== "venda_direta" && r.key !== "sem_vendedor";
              const att = r.revenueGoal > 0 ? r.faturamento / r.revenueGoal : null;
              const atras =
                ritmo !== null && att !== null ? r.faturamento - r.revenueGoal * ritmo : null;
              const desc = r.reservas ? goalDeltaPp(r.descontoPct, r.discountGoal) : null;
              const proj = fator !== null && att !== null ? r.faturamento * fator : null;
              return (
                <Fragment key={r.key}>
                  <tr
                    onClick={() => setAberto(expandido ? null : r.key)}
                    className={cn(
                      "cursor-pointer border-b border-border/60 align-middle transition-colors hover:bg-card",
                      expandido && "border-transparent bg-card",
                    )}
                  >
                    <td className="whitespace-nowrap py-4 pl-4 pr-2 text-base font-semibold text-foreground sm:text-lg">
                      {r.name.split(" ")[0]}
                    </td>
                    <td className="px-3 py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-semibold text-foreground">{brl(r.faturamento)}</span>
                        <span className="text-sm text-muted-foreground">
                          {att === null ? "sem meta" : `${pct(att)} de ${brl(r.revenueGoal)}`}
                        </span>
                      </div>
                      {att !== null ? (
                        <>
                          <div className="relative mt-2 h-2.5 rounded-full bg-muted">
                            {proj !== null ? (
                              <div
                                aria-hidden
                                className="absolute inset-y-0 left-0 rounded-full bg-foreground/15"
                                style={{ width: `${Math.min(100, (proj / r.revenueGoal) * 100)}%` }}
                              />
                            ) : null}
                            <div
                              className={cn(
                                "relative h-full rounded-full",
                                atras !== null && atras < 0
                                  ? "bg-warning"
                                  : "bg-[var(--brand-vivid)]",
                              )}
                              style={{ width: `${Math.min(100, att * 100)}%` }}
                            />
                            {ritmo !== null ? (
                              <div
                                aria-hidden
                                className="absolute -inset-y-1 w-0.5 bg-foreground"
                                style={{ left: `${Math.min(100, ritmo * 100)}%` }}
                              />
                            ) : null}
                          </div>
                          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                            {diasRest > 0 && att < 1 ? (
                              <span className="text-muted-foreground">
                                Meta do dia:{" "}
                                <b className="font-semibold tabular-nums text-foreground">
                                  {brl((r.revenueGoal - r.faturamento) / diasRest)}
                                </b>
                              </span>
                            ) : (
                              <span />
                            )}
                            {atras !== null ? (
                              <Contra bom={atras >= 0}>
                                {brl(Math.abs(atras))} {atras >= 0 ? "à frente" : "atrás"} do ritmo
                              </Contra>
                            ) : null}
                          </div>
                          {proj !== null ? (
                            <p className="mt-1 text-sm text-muted-foreground">
                              Neste ritmo, fecha em{" "}
                              <b
                                className={cn(
                                  "font-semibold tabular-nums",
                                  proj >= r.revenueGoal ? "text-success" : "text-foreground",
                                )}
                              >
                                ~{brl(proj)}
                              </b>{" "}
                              · {pct(proj / r.revenueGoal)} da meta
                            </p>
                          ) : null}
                        </>
                      ) : null}
                    </td>
                    <td className={cn(SO_DESKTOP, "px-3 py-4 text-right text-foreground")}>
                      {pessoa && r.oportunidades ? pct(r.conversao) : "—"}
                      <span className="block text-sm text-muted-foreground">
                        {n(r.reservas)} de {n(r.oportunidades)}
                      </span>
                    </td>
                    <td className={cn(SO_DESKTOP, "px-3 py-4 text-right text-foreground")}>
                      {r.reservas ? brl(r.ticket) : "—"}
                      {r.reservas && r.ticketGoal > 0 ? (
                        <span className="block">
                          <Contra bom={r.ticket >= r.ticketGoal}>
                            {sinal(r.ticket - r.ticketGoal)}
                          </Contra>
                        </span>
                      ) : null}
                    </td>
                    <td className={cn(SO_DESKTOP, "px-3 py-4 text-right text-foreground")}>
                      {r.reservas ? pct(r.descontoPct) : "—"}
                      {desc !== null ? (
                        <span className="block">
                          <Contra bom={desc <= 0}>{formatPp(desc)}</Contra>
                        </span>
                      ) : null}
                    </td>
                    <td className={cn(SO_DESKTOP, "px-3 py-4 text-right text-foreground")}>
                      {n(r.emAberto)}
                    </td>
                    <td
                      className={cn(
                        SO_DESKTOP,
                        "px-3 py-4 text-right",
                        r.atrasadas ? "font-semibold text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {n(r.atrasadas)}
                    </td>
                    {comResposta ? (
                      <td className={cn(SO_DESKTOP, "px-3 py-4 text-right text-foreground")}>
                        {r.respostaMin != null ? (
                          <span
                            className={cn(
                              "tabular-nums",
                              r.respostaMin > 15 && "font-semibold text-warning",
                            )}
                          >
                            {minutos(r.respostaMin)}
                          </span>
                        ) : (
                          "—"
                        )}
                        {r.respostaTotal ? (
                          <span
                            className={cn(
                              "block whitespace-nowrap text-sm",
                              (r.respostaAcima ?? 0) * 3 >= r.respostaTotal
                                ? "text-warning"
                                : "text-muted-foreground",
                            )}
                          >
                            {n(r.respostaAcima ?? 0)} de {n(r.respostaTotal)} acima
                          </span>
                        ) : null}
                      </td>
                    ) : null}
                    <td className="py-4 pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        aria-expanded={expandido}
                        aria-label={`Detalhes de ${r.name}`}
                        onClick={() => setAberto(expandido ? null : r.key)}
                        className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                      >
                        <ChevronDown
                          className={cn(
                            "size-5 transition-transform duration-150",
                            expandido && "rotate-180",
                          )}
                        />
                      </button>
                    </td>
                  </tr>
                  {expandido ? (
                    <tr className="border-b border-border/60 bg-card">
                      <td colSpan={comResposta ? 9 : 8} className="px-4 pb-6 pt-2">
                        <Detalhe linha={r} equipe={equipe} dolar={dolar} fator={fator} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
            {!linhas.length ? (
              <tr>
                <td
                  colSpan={comResposta ? 9 : 8}
                  className="py-10 text-center text-muted-foreground"
                >
                  Nenhuma venda ou oportunidade no período.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const minutos = (m: number) =>
  m < 1
    ? "< 1 min"
    : m < 60
      ? `${Math.round(m)} min`
      : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, "0")}`;

const FAIXAS = [
  { taxa: 0.0125, rotulo: "até 85%" },
  { taxa: 0.014, rotulo: "85% da meta" },
  { taxa: 0.0155, rotulo: "100% da meta" },
  { taxa: 0.0175, rotulo: "+ meta geral" },
];

function Detalhe({
  linha: r,
  equipe,
  dolar,
  fator,
}: {
  linha: LinhaVendedor;
  equipe: number;
  dolar: number | undefined;
  fator: number | null;
}) {
  const c = commissionFor(r.faturamento, r.revenueGoal, equipe);
  // Mesmo ritmo para o vendedor e para a equipe (a faixa de 1,75% depende da meta geral).
  const p =
    fator !== null ? commissionFor(r.faturamento * fator, r.revenueGoal, equipe * fator) : null;
  const reais = (v: number) =>
    dolar ? (v * dolar).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : null;
  const taxa = (v: number) =>
    `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  return (
    <div className="grid gap-x-12 gap-y-6 md:grid-cols-2">
      <dl className="grid grid-cols-2 gap-4 md:hidden">
        {(
          [
            ["Conversão", r.oportunidades ? pct(r.conversao) : "—"],
            ["Ticket médio", r.reservas ? brl(r.ticket) : "—"],
            ["Desconto", r.reservas ? pct(r.descontoPct) : "—"],
            ["Em aberto", n(r.emAberto)],
            ["Com tarefa em atraso", n(r.atrasadas)],
          ] as const
        ).map(([nome, valor]) => (
          <div key={nome}>
            <dt className="text-sm text-muted-foreground">{nome}</dt>
            <dd className="text-xl font-semibold text-foreground">{valor}</dd>
          </div>
        ))}
      </dl>
      <div>
        <h3 className="flex items-center gap-1.5 text-base font-semibold text-foreground">
          Comissão estimada
          <InfoPopover
            icon={CircleHelp}
            ariaLabel="Níveis de comissão"
            text={
              "Comissão = valor vendido × percentual da faixa.\nAbaixo de 85% da meta: 1,25%\n85% da meta: 1,40%\n100% da meta: 1,55%\n100% da meta e meta geral atingida: 1,75%"
            }
          />
        </h3>
        <div className={cn("mt-3 grid gap-4", p && "grid-cols-2")}>
          <div>
            <p className="text-sm text-muted-foreground">Até hoje</p>
            <p className="text-2xl font-semibold tabular-nums text-foreground">
              {brl(c.commission)}
            </p>
            <p className="text-sm tabular-nums text-muted-foreground">
              {reais(c.commission) ?? "dólar indisponível"}
            </p>
          </div>
          {p ? (
            <div className="border-l border-border pl-6">
              <p className="text-sm text-muted-foreground">Fim do mês, neste ritmo</p>
              <p className="text-2xl font-bold tabular-nums text-[var(--brand-vivid)]">
                ~{brl(p.commission)}
              </p>
              <p className="text-sm tabular-nums text-muted-foreground">
                {reais(p.commission) ? `~${reais(p.commission)} · ` : ""}vendendo ~
                {brl(r.faturamento * fator!)}
              </p>
            </div>
          ) : null}
        </div>
        {r.revenueGoal > 0 ? (
          <ol className="mt-4 grid grid-cols-4 gap-1" aria-label="Faixas de comissão">
            {FAIXAS.map((f) => {
              const atual = c.rate === f.taxa;
              const proj = p?.rate === f.taxa;
              return (
                <li key={f.taxa} className="text-center">
                  <div
                    className={cn(
                      "h-1.5 rounded-full",
                      proj ? "bg-[var(--brand-vivid)]" : atual ? "bg-foreground/60" : "bg-muted",
                    )}
                  />
                  <p
                    className={cn(
                      "mt-1 text-sm tabular-nums",
                      atual || proj ? "font-semibold text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {taxa(f.taxa)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {atual && proj
                      ? "hoje e no fim"
                      : atual
                        ? "hoje"
                        : proj
                          ? "no fim do mês"
                          : f.rotulo}
                  </p>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Sem meta individual cadastrada.</p>
        )}
      </div>
      <div>
        <h3 className="text-base font-semibold text-foreground">Tarefas do período</h3>
        <dl className="mt-2 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {(
            [
              ["Total", r.tasksTotal],
              ["Concluídas", r.done],
              ["Atrasadas", r.overdue],
              ["Sem tarefa", r.noTask],
            ] as const
          ).map(([nome, valor]) => (
            <div key={nome}>
              <dd className="text-2xl font-semibold text-foreground">{n(valor)}</dd>
              <dt className="text-sm text-muted-foreground">{nome}</dt>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function Pendencias({
  atrasos,
  totalAtrasos,
  semTarefa,
  semVendedor,
  abrir,
}: {
  atrasos: { name: string; noTask: number }[];
  totalAtrasos: number | undefined;
  semTarefa: number | undefined;
  semVendedor: number | undefined;
  abrir: { atrasos: () => void; semTarefa: () => void; semVendedor: () => void };
}) {
  const maior = Math.max(1, ...atrasos.map((a) => a.noTask));
  const item = (valor: number | undefined, texto: string, acao: () => void) => (
    <button
      type="button"
      onClick={acao}
      disabled={!valor}
      className="group flex min-h-14 w-full items-center gap-4 py-2 text-left disabled:cursor-default"
    >
      <span
        className={cn(
          "w-16 shrink-0 text-3xl font-semibold",
          valor ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {valor === undefined ? "—" : n(valor)}
      </span>
      <span className="flex-1 text-base text-foreground">{texto}</span>
      {valor ? (
        <span className="inline-flex items-center gap-1 text-sm font-medium text-link group-hover:underline">
          Ver lista <ArrowRight aria-hidden className="size-4" />
        </span>
      ) : null}
    </button>
  );
  return (
    <div>
      {item(totalAtrasos, "oportunidades com tarefa em atraso", abrir.atrasos)}
      {atrasos.length ? (
        <ul className="mb-4 mt-1 space-y-2.5 sm:pl-20">
          {atrasos.map((a) => (
            <li key={a.name} className="grid grid-cols-[6.5rem_1fr_2.5rem] items-center gap-3">
              <span className="truncate text-sm text-foreground" title={a.name}>
                {a.name}
              </span>
              <span className="h-2 rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-warning"
                  style={{ width: `${(a.noTask / maior) * 100}%` }}
                />
              </span>
              <span className="text-right text-sm font-semibold text-foreground">
                {n(a.noTask)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="divide-y divide-border border-t border-border">
        {item(semTarefa, "oportunidades sem nenhuma tarefa", abrir.semTarefa)}
        {item(semVendedor, "oportunidades sem vendedor", abrir.semVendedor)}
      </div>
    </div>
  );
}

function Frota({ meses }: { meses: Ocupacao[] }) {
  return (
    <ul className="space-y-7">
      {meses.map((m) => {
        const pp = m.rate === undefined ? null : goalDeltaPp(m.rate, m.goal);
        return (
          <li key={m.month}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-base font-medium text-foreground first-letter:uppercase">
                {nomeDoMes(m.month)}
              </span>
              <span className="text-3xl font-semibold leading-none text-foreground">
                {m.rate === undefined ? "—" : pct(m.rate)}
              </span>
            </div>
            <div className="relative mt-3 h-2.5 rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-[var(--brand-vivid)]"
                style={{ width: `${Math.min(100, (m.rate ?? 0) * 100)}%` }}
              />
              {m.yearAgo !== undefined ? (
                <div
                  aria-hidden
                  className="absolute -inset-y-1 w-0.5 bg-foreground"
                  style={{ left: `${Math.min(100, m.yearAgo * 100)}%` }}
                />
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 text-sm text-muted-foreground">
              <span>
                {m.yearAgo === undefined
                  ? "Sem histórico do ano passado"
                  : `Marca branca: ${pct(m.yearAgo)} no ano passado`}
              </span>
              {pp !== null ? (
                <Contra bom={pp >= 0}>
                  {formatPp(pp)} da meta de {pct(m.goal ?? 0)}
                </Contra>
              ) : m.rate === undefined ? null : (
                <span>Sem meta</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
