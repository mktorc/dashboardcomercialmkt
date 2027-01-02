import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useMemo, useState, type ReactElement, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Maximize2,
  ArrowLeft,
  Target,
  CircleHelp,
  Calculator,
  ExternalLink,
  MessageSquareQuote,
} from "lucide-react";

import { guardPage } from "@/lib/roles";
import { SyncButton } from "@/components/dashboard/SyncButton";
import { InfoPopover } from "@/components/dashboard/KpiCard";
import {
  axis,
  CHART_PRIMARY,
  CHART_SECONDARY,
  colorByName,
  legendProps,
  tooltipStyle,
  usdAxis,
} from "@/components/dashboard/chart-theme";
import { Card } from "@/components/ui/card";
import { PeriodoPicker } from "@/components/PeriodoPicker";
import { Button } from "@/components/ui/button";
import {
  ContraAnoPassado,
  MereceAtencao,
  SemanaASemana,
  type LinhaAnoPassado,
} from "@/components/comercial/PainelGerencial";
import {
  avisoFrota,
  avisoPrecificacao,
  avisosComercial,
  avisosMarketing,
} from "@/lib/avisos-comercial";
import { avisosDoFunil } from "@/lib/avisos-marketing";
import { semanasComercial } from "@/lib/semanas-comercial";
import { PainelOperacional } from "@/components/comercial/PainelOperacional";
import { diasNoMes, nomeDoMes, serieAcumulada } from "@/lib/resumo-meta";
import { GoalsPanel, GoalsReadOnly } from "@/components/comercial/GoalsBoard";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  brl,
  buildMarketingFunnel,
  fetchAnalytics,
  filterAnalyticsByOrigin,
  getPreviousPeriodDates,
  pct,
  type AnalyticsData,
} from "@/lib/analytics";
import {
  computeComercial,
  computeMonthlyCommercial,
  rotuloAnterior,
  fetchHistoricoMensal,
  inicioMesAntes,
  computeOpportunityTotalsBySeller,
  filterOperationalData,
  fetchComercial,
  fetchActiveOpportunities,
  fetchOverdueTasksByLead,
  fetchOverdueTasksByOpportunity,
  fetchLeadOrigins,
  filterNonAgencyData,
  keepNonAgencyOpps,
  sellerKey,
  fetchPrimeiraResposta,
  fetchExpedientes,
  resumirRespostas,
  type COpp,
} from "@/lib/comercial";
import { fetchOccupancy } from "@/lib/occupancy";
import { cn } from "@/lib/utils";
import { Segmented } from "@/components/dashboard/Segmented";
import { ObjecoesPanel } from "@/components/comercial/ObjecoesPanel";
import {
  OCCUPANCY_GOAL,
  expectedRevenueByDate,
  isGeneralGoal,
  previousYearDate,
  revenueAndTicketGoals,
} from "@/lib/commercial-goals";

export const Route = createFileRoute("/_authenticated/comercial")({
  beforeLoad: () => guardPage("comercial"),
  head: () => ({
    meta: [
      { title: "Gerencial | Orlando Rent Car Analytics" },
      {
        name: "description",
        content:
          "Desempenho individual e da equipe de vendas: oportunidades, conversão, ticket, tarefas e metas.",
      },
      { property: "og:title", content: "Gerencial | Orlando Rent Car Analytics" },
      {
        property: "og:description",
        content: "Vendas por vendedor cruzando ClickMassa e HQ Rentals.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <ComercialPage />,
});

const FALHOU = "Não foi possível carregar.";
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function ComercialPage({
  title = "Comercial Gerencial",
  active = "comercial",
  publicView = false,
}: {
  title?: string;
  active?: "comercial" | "comercial-operacional";
  /** Acesso sem login: sem menu lateral nem botão de sincronização. */
  publicView?: boolean;
} = {}) {
  const now = new Date();
  const [from, setFrom] = useState(ymd(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(ymd(now));
  const [noTaskOpen, setNoTaskOpen] = useState(false);
  const [overdueOpen, setOverdueOpen] = useState(false);
  const [tab, setTab] = useState<"visao" | "metas" | "objecoes">("visao");
  const showGoals = tab === "metas";
  const operacional = active === "comercial-operacional";

  const { data, isLoading, error } = useQuery({
    queryKey: ["comercial", from, to],
    queryFn: () => fetchComercial(from, to),
  });
  const { data: activeOppsData } = useQuery({
    queryKey: ["comercial", "active-opportunities"],
    queryFn: fetchActiveOpportunities,
  });
  const { data: overdueByOpp } = useQuery({
    queryKey: ["comercial", "overdue-tasks-by-opportunity"],
    queryFn: fetchOverdueTasksByOpportunity,
  });
  const { data: overdueByLead } = useQuery({
    queryKey: ["comercial", "overdue-tasks-by-lead"],
    queryFn: fetchOverdueTasksByLead,
  });
  // Abas Comercial e Operacional: só oportunidades de origens que não são agência de viagem.
  // Só os leads das oportunidades carregadas (não a tabela inteira de leads).
  const originLeadIds = useMemo(() => {
    if (!data || !activeOppsData) return null;
    const ids = new Set<string>();
    const add = (rows: { lead_id: string | null }[]) =>
      rows.forEach((o) => o.lead_id && ids.add(o.lead_id));
    add(data.opportunities);
    add(data.yearOpportunities);
    add(data.prevData.opportunities as { lead_id: string | null }[]);
    add(activeOppsData);
    return [...ids].sort();
  }, [data, activeOppsData]);
  const { data: leadOrigins, error: originsError } = useQuery({
    queryKey: ["comercial", "lead-origins", from, to, originLeadIds?.length ?? 0],
    queryFn: () => fetchLeadOrigins(originLeadIds ?? []),
    enabled: !!originLeadIds,
    placeholderData: (prev) => prev,
  });
  // Aviso cruzado com a aba Objeções: cotações sem carro nas datas (função agregada, sem expor conversa).
  const { data: semCarro } = useQuery({
    queryKey: ["comercial", "sem-carro", from, to],
    queryFn: async () => {
      const ate = new Date(`${to}T00:00:00`);
      ate.setDate(ate.getDate() + 1);
      const { data, error } = await (supabase as unknown as SupabaseClient).rpc(
        "demanda_recusada",
        {
          de: new Date(`${from}T00:00:00`).toISOString(),
          ate: ate.toISOString(),
        },
      );
      if (error) throw error;
      return (data as { cotacoes: number }[]).reduce((t, r) => t + Number(r.cotacoes), 0);
    },
    enabled: !operacional,
  });
  // Lugar único de avisos: Marketing (mesma conta da tela de Marketing) e Precificação entram no Gerencial.
  const prevPeriodo = getPreviousPeriodDates(from, to);
  const { data: mktAtual } = useQuery({
    queryKey: ["analytics-atual", from, to],
    queryFn: () => fetchAnalytics(from, to),
    staleTime: 10 * 60 * 1000,
    enabled: !operacional,
  });
  const { data: mktAnt } = useQuery({
    queryKey: ["analytics-prev", prevPeriodo.from, prevPeriodo.to],
    queryFn: () => fetchAnalytics(prevPeriodo.from, prevPeriodo.to),
    staleTime: 10 * 60 * 1000,
    enabled: !operacional,
  });
  const { data: precif } = useQuery({
    queryKey: ["comercial", "aviso-precificacao"],
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as SupabaseClient).rpc(
        "aviso_precificacao",
      );
      if (error) throw error;
      return ((data ?? []) as { alta: number; dias_sem_decisao: number | null }[])[0] ?? null;
    },
    enabled: !operacional,
  });
  const avisosOutros = useMemo(() => {
    if (operacional) return [];
    const funil = (d: AnalyticsData, canal: "meta" | "google") =>
      buildMarketingFunnel(filterAnalyticsByOrigin(d, canal), canal, d.reservations, false);
    const mkt =
      mktAtual && mktAnt
        ? (["google", "meta"] as const)
            .flatMap((c) => avisosDoFunil(c, funil(mktAtual, c), funil(mktAnt, c)))
            .sort((x, y) => y.perda - x.perda)
        : [];
    const p = avisoPrecificacao(precif);
    return [...avisosMarketing(mkt), ...(p ? [p] : [])];
  }, [operacional, mktAtual, mktAnt, precif]);
  const teamData = useMemo(() => {
    if (!data) return null;
    const base = filterOperationalData(data);
    return leadOrigins ? filterNonAgencyData(base, leadOrigins) : base;
  }, [data, leadOrigins]);
  const view = useMemo(
    () =>
      teamData
        ? computeComercial(
            { ...teamData, goals: teamData.goals.filter((g) => !isGeneralGoal(g)) },
            from,
            to,
            "all",
            active === "comercial-operacional",
          )
        : null,
    [teamData, from, to, active],
  );
  const { data: occ } = useQuery({
    queryKey: ["occupancy", from, to],
    queryFn: () => fetchOccupancy(from, to),
    enabled: active === "comercial" || active === "comercial-operacional",
  });
  // Cards de ocupação não consideram o filtro de período: sempre mês atual, seguinte e +2.
  const { data: occCards } = useQuery({
    queryKey: ["occupancy", "cards"],
    queryFn: () => fetchOccupancy(),
    enabled: active === "comercial" || active === "comercial-operacional",
  });
  const k = view?.kpis;
  const hoje = ymd(now);
  const { data: respostasRaw } = useQuery({
    queryKey: ["comercial", "primeira-resposta", from, to],
    queryFn: () => fetchPrimeiraResposta(from, to),
    enabled: !operacional,
    staleTime: 10 * 60 * 1000,
  });
  const { data: expedientes } = useQuery({
    queryKey: ["fila", "expedientes"],
    queryFn: fetchExpedientes,
    enabled: !operacional,
    staleTime: 60 * 60 * 1000,
  });
  // Só o tempo dentro do expediente de cada vendedor (Fila de Leads) conta como espera.
  const [foraExpediente, setForaExpediente] = useState(false);
  const respostas = useMemo(
    () =>
      respostasRaw
        ? resumirRespostas(respostasRaw, Date.now(), foraExpediente ? undefined : expedientes)
        : null,
    [respostasRaw, expedientes, foraExpediente],
  );
  const { data: hist } = useQuery({
    queryKey: ["comercial", "historico", hoje],
    queryFn: () => fetchHistoricoMensal(hoje),
    enabled: !operacional,
    staleTime: 10 * 60 * 1000,
  });
  const { data: histOrigins } = useQuery({
    queryKey: ["comercial", "historico-origens", hoje, hist?.opportunities.length ?? 0],
    queryFn: () =>
      fetchLeadOrigins(hist!.opportunities.flatMap((o) => (o.lead_id ? [o.lead_id] : []))),
    enabled: !!hist,
    staleTime: 10 * 60 * 1000,
  });
  const { data: occHist } = useQuery({
    queryKey: ["occupancy", "historico", hoje],
    queryFn: () => fetchOccupancy(inicioMesAntes(hoje, 11), hoje),
    enabled: !operacional,
    staleTime: 10 * 60 * 1000,
  });
  const sellerColor = colorByName([
    ...(view?.dailyOpportunityKeys ?? []),
    ...(view?.dailyRevenueKeys ?? []),
  ]);
  const cardGoals = revenueAndTicketGoals(teamData?.goals ?? [], from, to);
  const revenuePace = expectedRevenueByDate(teamData?.goals ?? [], from, to);

  const activeOpps = activeOppsData ?? [];
  const chartActiveOpps = leadOrigins ? keepNonAgencyOpps(activeOpps, leadOrigins) : activeOpps;
  const noTaskMap = new Map<string, { name: string; noTask: number }>();
  activeOpps
    .filter((o) => o.total_tasks === 0 && o.seller_name?.trim())
    .forEach((o) => {
      const k = sellerKey(o.seller_name);
      const row = noTaskMap.get(k) ?? { name: o.seller_name!.trim().split(/\s+/)[0]!, noTask: 0 };
      row.noTask++;
      noTaskMap.set(k, row);
    });
  const noTaskList = activeOpps
    .filter((o) => o.total_tasks === 0 && o.seller_name?.trim())
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((o) => ({ ...o, owner: o.seller_name!.trim().split(/\s+/)[0]! }));
  // Atrasadas: recalculadas das tarefas por oportunidade (data + hora de Brasília, como o filtro
  // "tarefas vencidas" do ClickMassa). O countDelayed gravado é só reserva: envelhece quando o
  // vendedor remarca tarefas.
  const overdueCount = (o: COpp) =>
    overdueByOpp && overdueByOpp.size > 0
      ? (overdueByOpp.get(o.opportunity_id) ?? 0)
      : o.delayed_tasks != null
        ? o.delayed_tasks
        : o.lead_id
          ? (overdueByLead?.get(o.lead_id) ?? 0)
          : 0;
  const overdueList = activeOpps
    .filter((o) => o.seller_name?.trim() && overdueCount(o) > 0)
    .map((o) => ({
      ...o,
      owner: o.seller_name!.trim().split(/\s+/)[0]!,
      overdueTasks: overdueCount(o),
    }))
    .sort((a, b) => b.overdueTasks - a.overdueTasks || a.created_at.localeCompare(b.created_at));
  const overdueMap = new Map<string, { name: string; noTask: number }>();
  overdueList.forEach((o) => {
    const k = sellerKey(o.seller_name);
    const row = overdueMap.get(k) ?? { name: o.owner, noTask: 0 };
    row.noTask++;
    overdueMap.set(k, row);
  });
  const overdueRows = [...overdueMap.values()].sort((a, b) => b.noTask - a.noTask);
  // Total = soma exata dos vendedores exibidos no gráfico.
  const overdueTotal = overdueRows.reduce((sum, r) => sum + r.noTask, 0);
  // Sem vendedor = oportunidades sem nenhum responsável atribuído (campo vazio), de todos os períodos.
  const noSellerOpportunities = chartActiveOpps
    .filter((o) => !o.seller_name?.trim())
    .sort((x, y) => y.created_at.localeCompare(x.created_at));
  const allTimeOpportunityRows: {
    name: string;
    oportunidades: number;
    reservas: number;
    key: string;
    selectKey?: string;
  }[] = [
    ...computeOpportunityTotalsBySeller(chartActiveOpps.filter((o) => o.seller_name?.trim())),
    ...(noSellerOpportunities.length
      ? [
          {
            key: "__none",
            name: "Sem vendedor",
            oportunidades: noSellerOpportunities.length,
            reservas: 0,
            selectKey: "__none",
          },
        ]
      : []),
  ].sort((x, y) => y.oportunidades - x.oportunidades);
  const [noSellerOpen, setNoSellerOpen] = useState(false);
  const selectedMonths = new Set<string>();
  for (
    const month = new Date(`${from.slice(0, 7)}-01T00:00:00Z`),
      last = new Date(`${to.slice(0, 7)}-01T00:00:00Z`);
    month <= last;
    month.setUTCMonth(month.getUTCMonth() + 1)
  ) {
    selectedMonths.add(
      `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, "0")}`,
    );
  }
  const occupancyMonths = (occ?.months ?? []).filter((month) => selectedMonths.has(month.month));
  const occupancyComparisons = occupancyMonths.map((month) => {
    const [year, monthNumber] = month.month.split("-");
    const previousKey = `${Number(year) - 1}-${monthNumber}`;
    return {
      ...month,
      yearAgoRate: occ?.months.find((previous) => previous.month === previousKey)?.rate,
    };
  });

  // Gerencial: o período contra os mesmos dias do ano anterior.
  // Gráficos mês a mês: sempre os últimos 12 meses, cada um contra o mesmo mês do ano anterior.
  const historico = useMemo(() => {
    if (!hist || !histOrigins) return [];
    const opps = keepNonAgencyOpps(hist.opportunities, histOrigins);
    const ini = inicioMesAntes(hoje, 11);
    // shortcut: corte do ano anterior pelo dia em UTC; o último dia pode errar por fuso.
    const limite = previousYearDate(hoje);
    const ate = <T extends { created_at: string }>(rows: T[]) =>
      rows.filter((x) => x.created_at.slice(0, 10) <= limite);
    const atual = computeMonthlyCommercial(opps, hist.reservations, "all", ini, hoje);
    const antes = computeMonthlyCommercial(
      ate(opps),
      ate(hist.reservations),
      "all",
      previousYearDate(ini),
      limite,
    );
    return atual.map((m, i) => ({
      ...m,
      yearAgoConversion: antes[i]?.conversao,
      yearAgoRevenue: antes[i]?.faturamento,
      yearAgoReservations: antes[i]?.reservas,
      yearAgoTicket: antes[i]?.ticket,
      yearAgoDiscount: antes[i]?.descontoPct,
    }));
  }, [hist, histOrigins, hoje]);
  // Últimas 6 semanas, da mesma base do histórico (equipe operacional, sem agências): equipe e cada vendedor.
  const semanas = useMemo(() => {
    if (!hist || !histOrigins) return [];
    const opps = keepNonAgencyOpps(hist.opportunities, histOrigins);
    const nomes = new Map<string, string>();
    [...opps, ...hist.reservations].forEach((r) => {
      const k = sellerKey(r.seller_name);
      if (k && !nomes.has(k)) nomes.set(k, (r.seller_name ?? "").trim().split(/\s+/)[0]!);
    });
    return [
      { nome: "Equipe", semanas: semanasComercial(opps, hist.reservations, hoje) },
      ...[...nomes]
        .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"))
        .map(([k, nome]) => ({
          nome,
          semanas: semanasComercial(
            opps.filter((o) => sellerKey(o.seller_name) === k),
            hist.reservations.filter((r) => sellerKey(r.seller_name) === k),
            hoje,
          ),
        })),
    ];
  }, [hist, histOrigins, hoje]);
  const ocupacaoHistorico = (occHist?.months ?? [])
    .filter((m) => m.month >= inicioMesAntes(hoje, 11).slice(0, 7) && m.month <= hoje.slice(0, 7))
    .map((m) => ({
      ...m,
      yearAgoRate: occHist?.months.find(
        (x) => x.month === `${Number(m.month.slice(0, 4)) - 1}${m.month.slice(4)}`,
      )?.rate,
    }));
  // Gerencial: o que merece atenção, contra o período anterior de mesmos dias.
  const avisos = useMemo(() => {
    if (operacional || !k || !teamData || !(leadOrigins || originsError)) return [];
    const anterior = new Map<string, { oportunidades: number; reservas: number }>();
    const soma = (key: string, campo: "oportunidades" | "reservas") => {
      const row = anterior.get(key) ?? { oportunidades: 0, reservas: 0 };
      row[campo]++;
      anterior.set(key, row);
    };
    const oppsAnt = teamData.prevData.opportunities as { seller_name: string | null }[];
    const resAnt = teamData.prevData.reservations.filter((r) => r.status === "confirmed");
    oppsAnt.forEach((o) => soma(sellerKey(o.seller_name), "oportunidades"));
    resAnt.forEach((r) => soma(sellerKey(r.seller_name), "reservas"));
    const passados = Number(hoje.slice(8, 10));
    const noMes =
      from.endsWith("-01") && to >= hoje && to.slice(0, 7) === hoje.slice(0, 7) && passados >= 3;
    const frota = avisoFrota(semCarro ?? 0, k.ticket);
    const lista = avisosComercial({
      vendedores: view?.rows ?? [],
      anterior,
      equipe: {
        oportunidades: k.oportunidades,
        reservas: k.reservas,
        ticket: k.ticket,
        oportunidadesAnt: oppsAnt.length,
        reservasAnt: resAnt.length,
      },
      ritmo: noMes ? { passados, diasNoMes: diasNoMes(hoje), mes: nomeDoMes(hoje) } : null,
      rotulo: rotuloAnterior(from, to).replace("vs. ", ""),
      respostas,
    });
    // Avisos de outras áreas (sem "em jogo") vêm depois dos que têm dinheiro estimado.
    return [
      ...(frota ? [...lista, frota] : lista).sort((a, b) => b.emJogo - a.emJogo),
      ...avisosOutros,
    ];
  }, [
    avisosOutros,
    operacional,
    k,
    teamData,
    leadOrigins,
    originsError,
    view,
    from,
    to,
    hoje,
    respostas,
    semCarro,
  ]);
  const anoAnt = view?.monthlyKpisPreviousYear ?? [];
  const somaAnt = (key: "faturamento" | "reservas" | "oportunidades") =>
    anoAnt.length ? anoAnt.reduce((t, m) => t + m[key], 0) : undefined;
  const fatAnt = somaAnt("faturamento");
  const resAnt = somaAnt("reservas");
  const oppAnt = somaAnt("oportunidades");
  const media = (v: (number | undefined)[]) =>
    v.length && v.every((x) => x !== undefined)
      ? (v as number[]).reduce((t, x) => t + x, 0) / v.length
      : undefined;
  const porMes = (
    props: Omit<Parameters<typeof MonthlyBarChart>[0], "data">,
    dados: object[] = historico,
  ) => (dados.length ? <MonthlyBarChart solto data={dados} {...props} /> : undefined);
  const anoPassado: LinhaAnoPassado[] = [
    {
      nome: "Faturamento",
      atual: k?.faturamento,
      anterior: fatAnt,
      fmt: brl,
      grafico: porMes({
        title: "Faturamento mensal",
        formula: "Soma do rack rate das reservas do mês",
        dataKey: "faturamento",
        valueName: "Faturamento",
        formatter: brl,
        currencyAxis: true,
        comparisonKey: "yearAgoRevenue",
      }),
    },
    {
      nome: "Reservas",
      atual: k?.reservas,
      anterior: resAnt,
      fmt: (v) => v.toLocaleString("pt-BR"),
      grafico: porMes({
        title: "Reservas mensais",
        formula: "Reservas confirmadas criadas no mês",
        dataKey: "reservas",
        valueName: "Reservas",
        formatter: (v) => v.toLocaleString("pt-BR"),
        integerAxis: true,
        comparisonKey: "yearAgoReservations",
      }),
    },
    {
      nome: "Ticket médio",
      atual: k?.ticket,
      anterior: fatAnt !== undefined && resAnt ? fatAnt / resAnt : undefined,
      fmt: brl,
      grafico: porMes({
        title: "Ticket médio mensal",
        formula: "Faturamento ÷ reservas do mês",
        dataKey: "ticket",
        valueName: "Ticket médio",
        formatter: brl,
        currencyAxis: true,
        comparisonKey: "yearAgoTicket",
      }),
    },
    {
      nome: "Conversão",
      atual: k?.conversao,
      anterior: resAnt !== undefined && oppAnt ? resAnt / oppAnt : undefined,
      fmt: pct,
      modo: "pp",
      grafico: porMes({
        title: "Taxa de conversão mensal",
        formula: "Reservas ÷ oportunidades do mês",
        dataKey: "conversao",
        valueName: "Conversão",
        formatter: pct,
        comparisonKey: "yearAgoConversion",
      }),
    },
    {
      nome: "Desconto médio",
      atual: k?.descontoPct,
      anterior:
        k && k.descontoYearDiff != null ? k.descontoPct - k.descontoYearDiff / 100 : undefined,
      fmt: pct,
      modo: "pp",
      invert: true,
      grafico: porMes({
        title: "Desconto médio mensal",
        formula: "Desconto ÷ (valor cobrado + desconto) do mês",
        dataKey: "descontoPct",
        valueName: "Desconto médio",
        formatter: pct,
        percentageAxis: true,
        comparisonKey: "yearAgoDiscount",
        lowerIsBetter: true,
      }),
    },
    {
      // shortcut: média simples dos meses do recorte, sem pesar pelo tamanho da frota.
      nome: "Ocupação",
      atual: media(occupancyComparisons.map((m) => m.rate)),
      anterior: media(occupancyComparisons.map((m) => m.yearAgoRate)),
      fmt: pct,
      modo: "pp",
      grafico: porMes(
        {
          title: "Taxa de ocupação mensal",
          formula: "Dias de aluguel dos veículos ÷ dias de frota disponíveis no mês",
          dataKey: "rate",
          valueName: "Ocupação",
          formatter: pct,
          comparisonKey: "yearAgoRate",
        },
        ocupacaoHistorico,
      ),
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-background lg:flex-row">
      <main className="min-w-0 flex-1 overflow-x-hidden">
        <header className="mx-auto flex max-w-[1360px] flex-wrap items-end justify-between gap-4 px-4 py-4 sm:px-6 sm:py-5">
          <div>
            <h1 className="text-xl font-semibold text-foreground sm:text-2xl">{title}</h1>
            <p className="text-sm text-foreground/70">
              Equipe de vendas, com dados do ClickMassa e do HQ Rentals
            </p>
          </div>
          <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/app">
                <ArrowLeft className="mr-1 size-4" /> Voltar aos Módulos
              </Link>
            </Button>
            {publicView ? null : <SyncButton />}
            <div className="flex h-9 items-center gap-0.5 rounded-md border border-input bg-card p-0.5">
              {(
                [
                  ["7 dias", [new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6), now]],
                  [
                    "15 dias",
                    [new Date(now.getFullYear(), now.getMonth(), now.getDate() - 14), now],
                  ],
                  ["Este mês", [new Date(now.getFullYear(), now.getMonth(), 1), now]],
                  [
                    "Mês passado",
                    [
                      new Date(now.getFullYear(), now.getMonth() - 1, 1),
                      new Date(now.getFullYear(), now.getMonth(), 0),
                    ],
                  ],
                ] as [string, [Date, Date]][]
              ).map(([label, [a, b]]) => {
                const active = from === ymd(a) && to === ymd(b);
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setFrom(ymd(a));
                      setTo(ymd(b));
                    }}
                    className={`h-full rounded px-2.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="text-xs text-foreground/70">
              Período
              <PeriodoPicker
                inicio={from}
                fim={to}
                className="mt-1 h-9 w-full bg-card sm:w-56"
                onChange={(i, f) => {
                  if (i && f) {
                    setFrom(i);
                    setTo(f);
                  }
                }}
              />
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-[1360px] space-y-6 p-4 sm:p-6 sm:pt-2">
          {
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={tab === "visao" ? "default" : "outline"}
                onClick={() => setTab("visao")}
              >
                Visão geral
              </Button>
              <Button
                size="sm"
                variant={tab === "metas" ? "default" : "outline"}
                onClick={() => setTab("metas")}
              >
                <Target className="mr-1 size-4" /> Metas
              </Button>
              {publicView || operacional ? null : (
                <Button
                  size="sm"
                  variant={tab === "objecoes" ? "default" : "outline"}
                  onClick={() => setTab("objecoes")}
                >
                  <MessageSquareQuote className="mr-1 size-4" /> Objeções
                </Button>
              )}
            </div>
          }
          {error ? (
            <Card className="border-destructive/40 p-4 text-sm text-destructive">
              Não foi possível carregar os dados comerciais agora.
              {error instanceof Error ? (
                <p className="mt-1 break-words text-xs">{error.message}</p>
              ) : null}
            </Card>
          ) : null}

          {tab === "objecoes" ? (
            <ObjecoesPanel from={from} to={to} />
          ) : showGoals ? (
            view ? (
              active === "comercial" ? (
                <GoalsPanel
                  sellers={view.sellers}
                  month={view.goalMonth}
                  goals={teamData?.goals ?? []}
                />
              ) : (
                <GoalsReadOnly
                  sellers={view.sellers}
                  month={view.goalMonth}
                  goals={teamData?.goals ?? []}
                />
              )
            ) : (
              <Card className="p-4 text-sm text-muted-foreground">
                {error ? FALHOU : "Carregando metas…"}
              </Card>
            )
          ) : (
            <PainelOperacional
              // Sem a origem dos leads as agências ainda entram na conta: espera para não piscar número errado.
              kpis={leadOrigins || originsError ? k : undefined}
              metas={cardGoals}
              ritmo={revenuePace}
              from={from}
              to={to}
              hoje={ymd(now)}
              vendedores={(view?.rows ?? []).map((row) => ({
                ...row,
                emAberto: allTimeOpportunityRows.find((a) => a.key === row.key)?.oportunidades ?? 0,
                atrasadas: overdueMap.get(row.key)?.noTask ?? 0,
                ...(respostas
                  ? {
                      respostaMin: Number.isNaN(respostas.get(row.key)?.mediana ?? NaN)
                        ? null
                        : respostas.get(row.key)!.mediana,
                      respostaAcima: respostas.get(row.key)?.acima ?? 0,
                      respostaTotal: respostas.get(row.key)?.total ?? 0,
                    }
                  : {}),
              }))}
              acumulado={serieAcumulada(
                view?.dailyRevenueBySeller ?? [],
                from,
                to,
                ymd(now),
                (dia) => expectedRevenueByDate(teamData?.goals ?? [], from, dia),
              )}
              ocupacao={[0, 1, 2].map((i) => {
                const mes = (ano: number) =>
                  ymd(new Date(now.getFullYear() - ano, now.getMonth() + i, 1)).slice(0, 7);
                const taxa = (m: string) => occCards?.months.find((x) => x.month === m)?.rate;
                return {
                  month: mes(0),
                  rate: taxa(mes(0)),
                  yearAgo: taxa(mes(1)),
                  goal: data?.goals.find(
                    (g) => g.seller_name === OCCUPANCY_GOAL && g.month === mes(0),
                  )?.discount_goal,
                };
              })}
              atrasos={overdueRows}
              totalAtrasos={activeOppsData ? overdueTotal : undefined}
              semTarefa={activeOppsData ? noTaskList.length : undefined}
              semVendedor={activeOppsData ? noSellerOpportunities.length : undefined}
              abrir={{
                atrasos: () => setOverdueOpen(true),
                semTarefa: () => setNoTaskOpen(true),
                semVendedor: () => setNoSellerOpen(true),
              }}
              falhou={!!error}
              avisos={operacional ? undefined : <MereceAtencao avisos={avisos} />}
              acoesVendedores={
                respostas ? (
                  <div className="flex items-center gap-3 text-sm text-muted-foreground">
                    <span>1ª resposta</span>
                    <Segmented
                      label="Como contar a 1ª resposta"
                      value={foraExpediente ? "corrido" : "expediente"}
                      onChange={(v) => setForaExpediente(v === "corrido")}
                      options={[
                        { value: "expediente", label: "Só expediente" },
                        { value: "corrido", label: "Tempo corrido" },
                      ]}
                    />
                  </div>
                ) : undefined
              }
            >
              {operacional ? null : (
                <>
                  <SemanaASemana grupos={semanas} />
                  <SellerLineChart
                    solto
                    title="Oportunidades por vendedor por dia"
                    data={view?.dailyOpportunitiesBySeller ?? []}
                    series={view?.dailyOpportunityKeys ?? []}
                    colorOf={sellerColor}
                    loading={isLoading && !error}
                    failed={!!error}
                  />
                  <SellerLineChart
                    solto
                    title="Valor fechado por vendedor por dia"
                    data={view?.dailyRevenueBySeller ?? []}
                    series={view?.dailyRevenueKeys ?? []}
                    colorOf={sellerColor}
                    loading={isLoading && !error}
                    failed={!!error}
                    currency
                  />
                  <ContraAnoPassado linhas={anoPassado} />
                  <MonthlyBarChart
                    solto
                    title="Faturamento do período por mês de retirada"
                    data={view?.revenueByPickupMonth ?? []}
                    dataKey="faturamento"
                    valueName="Faturamento"
                    formatter={brl}
                    currencyAxis
                    calc={
                      view
                        ? `${brl(view.revenueByPickupMonth.reduce((sum, m) => sum + m.faturamento, 0))} em ${view.revenueByPickupMonth.reduce((sum, m) => sum + m.reservas, 0).toLocaleString("pt-BR")} reservas criadas no período: ${view.revenueByPickupMonth.map((m) => `${m.mes} ${brl(m.faturamento)}`).join(" + ") || "sem reservas"}`
                        : undefined
                    }
                  />
                </>
              )}
              {view?.revenueBreakdown ? (
                <RevenueBreakdownChart data={view.revenueBreakdown} solto />
              ) : null}
            </PainelOperacional>
          )}
        </div>
      </main>
      <ListaOportunidades
        aberta={noSellerOpen}
        fechar={setNoSellerOpen}
        titulo="Oportunidades sem vendedor"
        linhas={noSellerOpportunities.map((o) => ({ ...o, owner: null }))}
      />
      <ListaOportunidades
        aberta={noTaskOpen}
        fechar={setNoTaskOpen}
        titulo="Oportunidades sem tarefa"
        linhas={noTaskList}
      />
      <ListaOportunidades
        aberta={overdueOpen}
        fechar={setOverdueOpen}
        titulo="Oportunidades com tarefa em atraso"
        linhas={overdueList}
      />
    </div>
  );
}

/** Entrega a largura real ao gráfico, para ele se adaptar ao espaço (celular ou janela estreita). */
function LarguraDoGrafico({ children }: { children: (largura: number) => ReactElement }) {
  const [largura, setLargura] = useState(0);
  return (
    <ResponsiveContainer width="100%" height="100%" onResize={(w) => setLargura(w)}>
      {children(largura)}
    </ResponsiveContainer>
  );
}

/** Mês curto ("fev"), com o ano embaixo só no primeiro mês e em janeiro. */
function TickMesCompacto({
  x = 0,
  y = 0,
  index = 0,
  payload,
}: {
  x?: number;
  y?: number;
  index?: number;
  payload?: { value: string };
}) {
  const [mes, ano] = String(payload?.value ?? "").split("/");
  return (
    <text x={x} y={y} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
      <tspan x={x} dy="0.71em">
        {mes}
      </tspan>
      {ano && (index === 0 || mes === "jan") ? (
        <tspan x={x} dy="1.3em">
          {ano}
        </tspan>
      ) : null}
    </text>
  );
}

function MonthlyBarChart({
  title,
  data,
  dataKey,
  valueName,
  formatter,
  comparisonKey,
  comparisonName = "Ano anterior",
  currencyAxis = false,
  integerAxis = false,
  percentageAxis = false,
  lowerIsBetter = false,
  calc,
  formula,
  solto = false,
}: {
  solto?: boolean;
  title: string;
  data: object[];
  calc?: string | undefined;
  /** Como o indicador é calculado; vira o cabeçalho da calculadora com os valores de cada mês. */
  formula?: string;
  dataKey: string;
  valueName: string;
  formatter: (value: number) => string;
  comparisonKey?: string;
  comparisonName?: string;
  currencyAxis?: boolean;
  integerAxis?: boolean;
  percentageAxis?: boolean;
  /** Variação negativa em relação ao ano anterior é positiva (ex.: desconto). */
  lowerIsBetter?: boolean;
}) {
  // Indicadores em percentual comparam em pontos percentuais; os em valor, em variação %.
  const isRatio = percentageAxis || dataKey === "rate" || dataKey === "conversao";
  const chartChange = (curr: number, prev: number) =>
    isRatio ? (curr - prev) * 100 : ((curr - prev) / prev) * 100;
  const monthLines = (data as Record<string, unknown>[]).map((row) => {
    const curr = Number(row[dataKey]);
    const prev = comparisonKey ? Number(row[comparisonKey]) : NaN;
    const change = Number.isFinite(prev) && prev > 0 ? chartChange(curr, prev) : null;
    const variation =
      change === null
        ? ""
        : ` (${comparisonName.toLowerCase()} ${formatter(prev)}, ${change > 0 ? "+" : ""}${change.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${isRatio ? " p.p." : "%"})`;
    return `${String(row[dataKey === "rate" ? "label" : "mes"])}: ${formatter(curr)}${variation}`;
  });
  const autoCalc =
    formula && monthLines.length ? `${formula}\n${monthLines.join("\n")}` : undefined;
  return (
    <ExpandableChartPanel
      solto={solto}
      title={title}
      calc={calc ?? autoCalc}
      expandable
      render={(expanded) => (
        <div className="mt-4 w-full" style={{ height: expanded ? "70vh" : 284, minHeight: 0 }}>
          <LarguraDoGrafico>
            {(largura) => {
              // No celular cada mês tem ~25px: rótulos lado a lado se atropelam.
              const compacto = largura > 0 && (largura - 84) / Math.max(1, data.length) < 64;
              return (
                <BarChart
                  data={data}
                  maxBarSize={112}
                  margin={
                    compacto
                      ? { top: comparisonKey ? 56 : 22, right: 4, left: 0, bottom: 8 }
                      : { top: 22, right: 24, left: 0, bottom: 8 }
                  }
                >
                  <CartesianGrid stroke="var(--border)" />
                  <XAxis
                    dataKey={dataKey === "rate" ? "label" : "mes"}
                    interval={0}
                    minTickGap={8}
                    {...axis}
                    {...(compacto ? { tick: <TickMesCompacto />, height: 36 } : {})}
                  />
                  <YAxis
                    {...axis}
                    {...(compacto ? { width: 48 } : {})}
                    allowDecimals={!integerAxis}
                    tickFormatter={(value: number) =>
                      currencyAxis
                        ? usdAxis(value)
                        : percentageAxis || dataKey === "rate" || dataKey === "conversao"
                          ? `${Math.round(value * 100)}%`
                          : value.toLocaleString("pt-BR")
                    }
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value: number, name: string) => [formatter(value), name]}
                  />
                  {comparisonKey ? <Legend {...legendProps} /> : null}
                  {comparisonKey ? (
                    <Bar
                      isAnimationActive={false}
                      dataKey={comparisonKey}
                      name={comparisonName}
                      fill={CHART_SECONDARY}
                      radius={[4, 4, 0, 0]}
                    />
                  ) : null}
                  <Bar
                    isAnimationActive={false}
                    dataKey={dataKey}
                    name={valueName}
                    fill={CHART_PRIMARY}
                    radius={[4, 4, 0, 0]}
                  >
                    {comparisonKey ? (
                      <LabelList
                        dataKey={dataKey}
                        content={(props) => {
                          const row = (data as Record<string, unknown>[])[props.index ?? -1];
                          const prev = Number(row?.[comparisonKey]);
                          const curr = Number(row?.[dataKey]);
                          if (
                            !row ||
                            !Number.isFinite(prev) ||
                            !(prev > 0) ||
                            !Number.isFinite(curr)
                          )
                            return null;
                          const variation = chartChange(curr, prev);
                          const good = lowerIsBetter ? variation <= 0 : variation >= 0;
                          const x = Number(props.x) + Number(props.width) / 2;
                          const y = Number(props.y) - 6;
                          return (
                            <text
                              x={x}
                              y={y}
                              {...(compacto
                                ? {
                                    textAnchor: "start",
                                    dominantBaseline: "central",
                                    transform: `rotate(-90 ${x} ${y})`,
                                  }
                                : { textAnchor: "middle" })}
                              fontSize={11}
                              fontWeight={600}
                              fill={good ? CHART_PRIMARY : "var(--destructive)"}
                            >
                              {`${variation > 0 ? "+" : ""}${variation.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${isRatio ? " p.p." : "%"}`}
                            </text>
                          );
                        }}
                      />
                    ) : null}
                  </Bar>
                </BarChart>
              );
            }}
          </LarguraDoGrafico>
        </div>
      )}
    />
  );
}

const CHART_HELP: Record<string, string> = {
  "Faturamento do período por mês de retirada":
    'Reservas confirmadas criadas no período selecionado, com o faturamento (rack rate) somado pelo mês em que o cliente retira o carro.\nMostra para quando foi o faturamento gerado agora. Reservas sem data de retirada ficam em "Sem data".',
  "Receita provisionada":
    "Faturamento (rack rate) de cada vendedor no período comparado com a meta individual.\nO % ao lado da barra é alcançado ÷ meta.",
  "Ticket médio":
    "Ticket médio de cada vendedor (faturamento ÷ reservas) contra a meta.\nO valor ao lado da barra é a diferença para a meta: verde se bateu, amarelo entre 50% e 99%, vermelho abaixo de 50%.",
  "Desconto médio (%)":
    "Desconto médio de cada vendedor contra o limite.\nO valor ao lado da barra é a diferença para o limite: verde se igual ou abaixo, vermelho se acima.",
  "Oportunidades por vendedor por dia":
    "Quantas oportunidades cada vendedor recebeu por dia no período, pela data de criação.\nClique na legenda para ocultar um vendedor.",
  "Valor fechado por vendedor por dia":
    "Valor das reservas fechadas por cada vendedor por dia, pela data de criação da reserva.\nClique na legenda para ocultar um vendedor.",
  "Taxa de ocupação mensal":
    "Ocupação da frota em cada mês do período, comparada com o mesmo mês do ano anterior.",
  "Taxa de conversão mensal":
    "Reservas ÷ oportunidades de cada mês, comparada com o mesmo mês do ano anterior.",
  "Faturamento mensal":
    "Faturamento (rack rate) de cada mês, comparado com o mesmo mês do ano anterior.",
  "Reservas mensais":
    "Número de reservas criadas em cada mês, comparado com o mesmo mês do ano anterior.",
  "Ticket médio mensal":
    "Faturamento ÷ reservas de cada mês, comparado com o mesmo mês do ano anterior.",
  "Desconto médio mensal":
    "Desconto ÷ (valor cobrado + desconto) de cada mês, comparado com o mesmo mês do ano anterior. Quanto menor, melhor.",
  "Oportunidades por vendedor":
    "Oportunidades ativas na base por vendedor (sem ganhas e perdidas), sem filtro de datas.",
  "Oportunidades vs. reservas por vendedor":
    "Oportunidades de cada vendedor e quantas viraram reserva no período.",
  "Oportunidades sem tarefas por vendedor":
    "Oportunidades ativas sem nenhuma tarefa cadastrada, por vendedor, sem filtro de datas.",
  "Faturamento mensal por componente (Time Comercial)":
    "Faturamento dos últimos 13 meses separado em Rack Rate, Taxas Diversas e Cobranças Adicionais.",
};

function SellerLineChart({
  title,
  subtitle = "Cada linha representa um vendedor por dia no período selecionado.",
  data,
  dataKey = "dia",
  series,
  colorOf,
  loading = false,
  failed = false,
  currency = false,
  expandable = true,
  solto = false,
}: {
  solto?: boolean;
  title: string;
  subtitle?: string;
  data: Record<string, string | number>[];
  dataKey?: string;
  series: string[];
  colorOf: (name: string) => string;
  loading?: boolean;
  failed?: boolean;
  currency?: boolean;
  expandable?: boolean;
}) {
  const [hiddenSeries, setHiddenSeries] = useState<Set<string>>(() => new Set());
  const toggleSeries = (name: string) =>
    setHiddenSeries((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const seriesTotals = series.map((name) => ({
    name,
    total: data.reduce((sum, row) => sum + (Number(row[name]) || 0), 0),
  }));
  const grandTotal = seriesTotals.reduce((sum, item) => sum + item.total, 0);
  const fmtTotal = (v: number) => (currency ? brl(v) : v.toLocaleString("pt-BR"));
  const lineCalc = seriesTotals.length
    ? `Soma dos dias do período por vendedor:\n${seriesTotals.map((item) => `${item.name}: ${fmtTotal(item.total)}`).join("\n")}\nTotal: ${fmtTotal(grandTotal)}`
    : undefined;
  return (
    <ExpandableChartPanel
      solto={solto}
      title={title}
      subtitle={subtitle}
      calc={lineCalc}
      expandable={expandable}
      render={(expanded) =>
        data.length && series.length ? (
          <div className="mt-4 w-full" style={{ height: expanded ? "70vh" : 348, minHeight: 0 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 8, right: 24, left: 0, bottom: 8 }}>
                <CartesianGrid stroke="var(--border)" />
                <XAxis dataKey={dataKey} {...axis} minTickGap={8} />
                <YAxis
                  {...axis}
                  allowDecimals={!currency}
                  tickFormatter={(value: number) =>
                    currency ? usdAxis(value) : value.toLocaleString("pt-BR")
                  }
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    const fmt = (value: number) =>
                      currency ? brl(value) : value.toLocaleString("pt-BR");
                    const items = [...payload].sort(
                      (a, b) => Number(b.value ?? 0) - Number(a.value ?? 0),
                    );
                    const total = items.reduce((sum, item) => sum + Number(item.value ?? 0), 0);
                    return (
                      <div style={tooltipStyle} className="px-3 py-2 text-sm">
                        <p className="mb-1 font-semibold text-foreground">{label}</p>
                        {items.map((item) => (
                          <p key={String(item.name)} className="flex items-center gap-1.5">
                            <span
                              className="size-2 rounded-full"
                              style={{ background: item.color }}
                              aria-hidden
                            />
                            {item.name}: {fmt(Number(item.value ?? 0))}
                          </p>
                        ))}
                        <p className="mt-1 border-t border-border pt-1 font-semibold text-foreground">
                          Total: {fmt(total)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Legend
                  content={({ payload }) => (
                    <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 pt-2">
                      {payload?.map((entry) => {
                        const name = String(entry.value ?? "");
                        const hidden = hiddenSeries.has(name);
                        return (
                          <button
                            key={name}
                            type="button"
                            aria-label={`${hidden ? "Exibir" : "Ocultar"} ${name}`}
                            aria-pressed={!hidden}
                            className={`inline-flex min-h-6 items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground ${hidden ? "opacity-50" : ""}`}
                            onClick={() => toggleSeries(name)}
                          >
                            <span className="h-0.5 w-4" style={{ background: colorOf(name) }} />
                            <span className={hidden ? "line-through" : ""}>{name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                />
                {series.map((name) => (
                  <Line
                    isAnimationActive={false}
                    key={name}
                    type="linear"
                    // Dia sem registro é zero: sem isso a linha some e o dia isolado não aparece.
                    dataKey={(row: Record<string, string | number>) => Number(row[name] ?? 0)}
                    name={name}
                    stroke={colorOf(name)}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                    hide={hiddenSeries.has(name)}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="mt-4 flex h-64 items-center justify-center text-sm text-muted-foreground">
            {failed ? FALHOU : loading ? "Carregando..." : "Nenhum dado no período."}
          </div>
        )
      }
    />
  );
}

function ExpandableChartPanel({
  title,
  subtitle,
  calc,
  expandable = true,
  solto = false,
  render,
}: {
  /** Sem moldura, com título de seção (Comercial Operacional). */
  solto?: boolean;
  title: string;
  subtitle?: string;
  /** Conta feita com os dados reais do período, aberta pelo botão de calculadora. */
  calc?: string | undefined;
  expandable?: boolean;
  render: (expanded: boolean) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card className={solto ? "border-0 bg-transparent bg-none p-0 shadow-none" : "p-5"}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-h-7">
          <div className="flex items-center gap-1.5">
            <h2
              className={
                solto
                  ? "text-2xl font-bold text-foreground"
                  : "text-sm font-semibold text-foreground"
              }
            >
              {title}
            </h2>
            {CHART_HELP[title] ? (
              <InfoPopover
                icon={CircleHelp}
                ariaLabel={`O que é ${title}`}
                text={CHART_HELP[title]}
              />
            ) : null}
            {calc ? (
              <InfoPopover
                icon={Calculator}
                ariaLabel={`Cálculo de ${title} com os dados do período`}
                text={calc}
              />
            ) : null}
          </div>
        </div>
        {expandable ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label={`Expandir gráfico: ${title}`}
            title="Expandir gráfico"
            onClick={() => setOpen(true)}
          >
            <Maximize2 className="size-4" />
          </Button>
        ) : null}
      </div>
      {render(false)}
      {expandable ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="w-[min(96vw,1200px)] max-w-none">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
            </DialogHeader>
            {render(true)}
          </DialogContent>
        </Dialog>
      ) : null}
    </Card>
  );
}

function RevenueBreakdownChart({
  data,
  solto = false,
}: {
  solto?: boolean;
  data: Array<{
    dia: string;
    rackRate: number;
    miscellaneousPrice: number;
    additionalChargesPrice: number;
    total: number;
  }>;
}) {
  const sum = (key: "rackRate" | "miscellaneousPrice" | "additionalChargesPrice" | "total") =>
    data.reduce((acc, row) => acc + row[key], 0);
  return (
    <ExpandableChartPanel
      calc={
        data.length
          ? `Rack Rate ${brl(sum("rackRate"))} + Taxas Diversas ${brl(sum("miscellaneousPrice"))} + Cobranças Adicionais ${brl(sum("additionalChargesPrice"))} = ${brl(sum("total"))} nos últimos 13 meses`
          : undefined
      }
      solto={solto}
      title="Faturamento mensal por componente (Time Comercial)"
      subtitle="Últimos 13 meses: Rack Rate, Taxas Diversas e Cobranças Adicionais"
      expandable
      render={(expanded) => (
        <div className="mt-4 w-full" style={{ height: expanded ? "70vh" : 348, minHeight: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              maxBarSize={44}
              margin={{ top: 8, right: 24, left: 0, bottom: 8 }}
            >
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="dia" minTickGap={4} {...axis} tickLine={false} axisLine={false} />
              <YAxis {...axis} tickLine={false} axisLine={false} tickFormatter={usdAxis} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => brl(value)} />
              <Legend {...legendProps} />
              <Bar
                isAnimationActive={false}
                dataKey="rackRate"
                name="Rack Rate"
                fill={CHART_PRIMARY}
                stackId="a"
                stroke="var(--background)"
                strokeWidth={1}
              />
              <Bar
                isAnimationActive={false}
                dataKey="miscellaneousPrice"
                name="Taxas Diversas"
                fill={CHART_SECONDARY}
                stackId="a"
                stroke="var(--background)"
                strokeWidth={1}
              />
              <Bar
                isAnimationActive={false}
                dataKey="additionalChargesPrice"
                name="Cobranças Adicionais"
                fill="var(--chart-3)"
                stackId="a"
                stroke="var(--background)"
                strokeWidth={1}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    />
  );
}

// Painel web do ClickMassa (hash router). Não há link direto da oportunidade: o perfil do
// contato lista as oportunidades dele.
const CLICKMASSA_APP = "https://enterprise-374n.clickmassa.com.br/#";
const linkContato = (leadId: string | null) =>
  leadId?.startsWith("cm-") ? `${CLICKMASSA_APP}/contact/${leadId.slice(3)}/perfil` : null;

type LinhaLista = {
  opportunity_id: string;
  lead_id: string | null;
  name: string | null;
  stage_name: string | null;
  created_at: string;
  owner: string | null;
  overdueTasks?: number;
};

function ListaOportunidades({
  aberta,
  fechar,
  titulo,
  linhas,
}: {
  aberta: boolean;
  fechar: (v: boolean) => void;
  titulo: string;
  linhas: LinhaLista[];
}) {
  const [dono, setDono] = useState<string | null>(null);
  const donos = [...new Set(linhas.map((l) => l.owner).filter((o): o is string => !!o))].sort(
    (a, b) => a.localeCompare(b, "pt-BR"),
  );
  const vistas = dono ? linhas.filter((l) => l.owner === dono) : linhas;
  const comAtraso = linhas.some((l) => l.overdueTasks !== undefined);
  return (
    <Dialog
      open={aberta}
      onOpenChange={(v) => {
        fechar(v);
        if (!v) setDono(null);
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {titulo} ({vistas.length.toLocaleString("pt-BR")})
          </DialogTitle>
        </DialogHeader>
        {donos.length > 1 ? (
          <div role="group" aria-label="Filtrar por responsável" className="flex flex-wrap gap-2">
            {[null, ...donos].map((d) => (
              <button
                key={d ?? "todos"}
                type="button"
                aria-pressed={dono === d}
                onClick={() => setDono(d)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
                  dono === d
                    ? "border-transparent bg-[var(--brand-vivid)] text-black"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {d ?? "Todos"}
                {d ? ` (${linhas.filter((l) => l.owner === d).length})` : ""}
              </button>
            ))}
          </div>
        ) : null}
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-2 py-2 text-left font-medium">Contato</th>
                <th className="px-2 py-2 text-left font-medium">Etapa</th>
                {donos.length ? (
                  <th className="px-2 py-2 text-left font-medium">Responsável</th>
                ) : null}
                <th className="px-2 py-2 text-right font-medium">Criada em</th>
                {comAtraso ? <th className="px-2 py-2 text-right font-medium">Atrasadas</th> : null}
              </tr>
            </thead>
            <tbody>
              {vistas.slice(0, 500).map((l, i) => {
                const url = linkContato(l.lead_id);
                return (
                  <tr key={l.opportunity_id + i} className="border-b border-border/60">
                    <td className="px-2 py-2.5">
                      {url ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:text-link hover:underline"
                        >
                          {l.name ?? "Sem nome"}
                          <ExternalLink aria-hidden className="size-3.5 text-muted-foreground" />
                        </a>
                      ) : (
                        <span className="font-medium text-foreground">{l.name ?? "—"}</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-muted-foreground">{l.stage_name ?? "—"}</td>
                    {donos.length ? <td className="px-2 py-2.5">{l.owner ?? "—"}</td> : null}
                    <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-muted-foreground">
                      {new Date(l.created_at).toLocaleDateString("pt-BR")}
                    </td>
                    {comAtraso ? (
                      <td className="px-2 py-2.5 text-right tabular-nums">{l.overdueTasks}</td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {vistas.length > 500 ? (
          <p className="text-xs text-muted-foreground">Mostrando as 500 primeiras.</p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
