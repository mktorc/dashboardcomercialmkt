import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  Area,
  ComposedChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowLeft,
  DollarSign,
  Gauge,
  CircleHelp,
  Maximize2,
  RefreshCw,
  Target,
  TrendingUp,
  UserCheck,
  Wallet,
} from "lucide-react";

import { guardPage } from "@/lib/roles";
import { InfoPopover, KpiCard } from "@/components/dashboard/KpiCard";
import { CampaignTable } from "@/components/dashboard/CampaignTable";
import { AttributionTable } from "@/components/dashboard/AttributionTable";
import { Segmented, CHANNEL_OPTIONS } from "@/components/dashboard/Segmented";
import { Card } from "@/components/ui/card";
import { PeriodoPicker } from "@/components/PeriodoPicker";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  brl,
  ALL_ORIGINS_KEY,
  buildMarketingFunnel,
  scopeMetaGoogle,
  fetchTeamCosts,
  teamCostForRange,
  computeAttribution,
  computeKpis,
  withPartnerReservations,
  channelReservations,
  channelCreated,
  usd2,
  normalizeOrigin,
  type AnalyticsData,
  computeChannelMonthly,
  MIN_CHANNEL_OPPORTUNITIES,
  MIN_CHANNEL_RESERVATIONS,
  type ChannelComparisonMode,
  type ChannelMonthlyPoint,
  computeOpportunityOrigins,
  computeTimeseries,
  buildOpportunityComparison,
  type OpportunityComparisonPoint,
  filterAnalyticsByOrigin,
  fetchAnalytics,
  pct,
} from "@/lib/analytics";

export const Route = createFileRoute("/_authenticated/app/dashboard")({
  beforeLoad: () => guardPage("dashboard"),
  head: () => ({
    meta: [
      { title: "Orlando Rent Car | Analytics, BI e Growth" },
      {
        name: "description",
        content:
          "Painel de performance da Orlando Rent Car: investimento em mídia, CPL, conversão comercial, ticket médio e ROAS real por campanha.",
      },
      { property: "og:title", content: "Orlando Rent Car | Analytics, BI e Growth" },
      {
        property: "og:description",
        content: "ROI por UTM cruzando mídia paga, oportunidades do ClickMassa e reservas do HQ.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

const axis = { stroke: "oklch(0.74 0.03 150)", fontSize: 12 };
const tooltipStyle = {
  background: "oklch(0.22 0.03 155)",
  border: "1px solid oklch(0.34 0.045 155)",
  borderRadius: 12,
  color: "#fff",
};
// Paleta padrão dos gráficos de duas séries: principal (atual/receita) e secundária (anterior/investimento).
const CHART_PRIMARY = "#44E500";
const CHART_SECONDARY = "#2f9c5a";
const ORIGIN_COLORS = [
  "#2f9c5a",
  "#44E500",
  "#3b82f6",
  "#f2b84b",
  "#e66b5b",
  "#8b9a46",
  "#7a68a6",
  "#26a69a",
];
const YOY_OPTIONS = [
  { value: "created", label: "Criadas" },
  { value: "won", label: "Ganhas" },
] as const;

const localDateInput = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const getPriorYearDates = (from: string, to: string) => {
  const [fromYear, fromMonth, fromDay] = from.split("-").map(Number);
  const [toYear, toMonth, toDay] = to.split("-").map(Number);
  const priorFromDate = new Date(fromYear! - 1, fromMonth! - 1, fromDay!);
  const priorToDate = new Date(toYear! - 1, toMonth! - 1, toDay!);
  return {
    from: localDateInput(priorFromDate),
    to: localDateInput(priorToDate),
  };
};

/** Período imediatamente anterior, com o mesmo número de dias (ex.: 08–14 → 01–07). */
const getPreviousPeriodDates = (from: string, to: string) => {
  const DAY = 86_400_000;
  const f = Date.parse(`${from}T00:00:00Z`);
  const t = Date.parse(`${to}T00:00:00Z`);
  const days = Math.round((t - f) / DAY) + 1;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { from: iso(f - days * DAY), to: iso(f - DAY), days };
};

const fmtShortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Variação contra o período anterior: % para contagens, p.p. para taxas. */
function DeltaBadge({
  current,
  previous,
  mode = "percent",
  invert = false,
  className = "",
}: {
  current: number | null | undefined;
  previous: number | null | undefined;
  mode?: "percent" | "pp";
  /** Cair é bom (custos como CPL e CAC): inverte as cores. */
  invert?: boolean;
  className?: string;
}) {
  if (current == null || previous == null) return null;
  let diff: number;
  let text: string;
  if (mode === "pp") {
    diff = (current - previous) * 100;
    text = `${diff > 0 ? "+" : ""}${diff.toFixed(1).replace(".", ",")} p.p.`;
  } else {
    if (previous === 0) {
      if (current === 0) return null;
      diff = 1;
      text = "novo";
    } else {
      diff = ((current - previous) / previous) * 100;
      text = `${diff > 0 ? "+" : ""}${diff.toFixed(1).replace(".", ",")}%`;
    }
  }
  const flat = Math.abs(diff) < 0.05;
  const tone = flat
    ? "bg-muted text-muted-foreground"
    : diff > 0 !== invert
      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
      : "bg-red-500/15 text-red-600 dark:text-red-400";
  const arrow = flat ? "→" : diff > 0 ? "▲" : "▼";
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${tone} ${className}`}
    >
      <span aria-hidden>{arrow}</span>
      {flat ? "estável" : text}
    </span>
  );
}

type ChannelMode = "meta" | "google" | "both";
type ChannelData = {
  reservations: Record<ChannelMode, ReturnType<typeof channelReservations>>;
  created: Record<ChannelMode, number>;
};

// Atribuição por canal (regra mês a mês do comparativo de CAC): pesada, calculada uma vez por carga.
function buildChannelData(current: AnalyticsData): ChannelData {
  const modes = ["meta", "google", "both"] as const;
  return {
    reservations: Object.fromEntries(
      modes.map((m) => [m, channelReservations(current, m)]),
    ) as ChannelData["reservations"],
    created: Object.fromEntries(
      modes.map((m) => [m, channelCreated(current, m)]),
    ) as ChannelData["created"],
  };
}

// Meta e Google: reservas pela mesma regra mês a mês do comparativo de CAC (parceiro do HQ desde ago/2026,
// antes disso a origem do lead). Demais origens: parceiro de comissão do HQ.
function reservationsForChannel(
  origin: string | null,
  current: AnalyticsData,
  scoped: AnalyticsData,
  channel: ChannelData | null,
) {
  const key = origin ? normalizeOrigin(origin) : null;
  return (key === "meta" || key === "google") && channel
    ? { ...scoped, reservations: channel.reservations[key] }
    : withPartnerReservations(scoped, origin, current.reservations);
}

// CPL: oportunidades criadas pela mesma contagem do funil/CAC (Meta + Google em "Todas as origens").
function cplModeFor(origin: string | null) {
  const key = origin ? normalizeOrigin(origin) : null;
  return key === "meta" || key === "google" ? key : key === null ? ("both" as const) : null;
}

// Mantém `leads` (usado na conversão); o CPL ganha a própria contagem em `cplLeads`.
function withCplFor<K extends ReturnType<typeof computeKpis>>(
  k: K,
  origin: string | null,
  channel: ChannelData | null,
  selectedOrigin: string | null,
) {
  const marketingRows = channel && !selectedOrigin ? channel.reservations.both : null;
  const mode = cplModeFor(origin);
  const cplLeads = channel && mode ? channel.created[mode] : k.leads;
  // Conversão com as mesmas ganhas e criadas do funil/CAC (Meta + Google em "Todas as origens").
  const convWon = mode === "both" && marketingRows ? marketingRows.length : k.reservations;
  return {
    ...k,
    cplLeads,
    cpl: cplLeads ? k.spend / cplLeads : 0,
    convWon,
    conversion: cplLeads ? convWon / cplLeads : 0,
  };
}

/** Os 6 números do topo para um período (mesmas regras para o atual e o anterior). */
function computePeriodKpis(
  current: AnalyticsData,
  scoped: AnalyticsData,
  channel: ChannelData,
  selectedOrigin: string | null,
  teamSpend: number,
) {
  const baseKpis = computeKpis(
    reservationsForChannel(selectedOrigin, current, scoped, channel),
    teamSpend,
  );
  // ROAS global: só o faturamento atribuído a Meta + Google (o investimento é só mídia/equipe de marketing).
  const marketingRows = !selectedOrigin ? channel.reservations.both : null;
  const marketingRevenue = marketingRows
    ? marketingRows.reduce((s, r) => s + r.total_amount, 0)
    : null;
  return {
    ...withCplFor(baseKpis, selectedOrigin, channel, selectedOrigin),
    roas:
      marketingRevenue == null
        ? baseKpis.roas
        : baseKpis.spend
          ? marketingRevenue / baseKpis.spend
          : 0,
    roasRevenue: marketingRevenue ?? baseKpis.revenue,
    // CAC global: só reservas e faturamento de Meta + Google (o ticket segue com todas as reservas).
    cacReservations: marketingRows ? marketingRows.length : baseKpis.reservations,
    cacRevenue: marketingRevenue ?? baseKpis.revenue,
    cac: marketingRows
      ? marketingRows.length
        ? baseKpis.spend / marketingRows.length
        : null
      : baseKpis.cac,
    cacPct:
      marketingRevenue == null
        ? baseKpis.cacPct
        : marketingRevenue > 0
          ? baseKpis.spend / marketingRevenue
          : null,
  };
}

function useIsMainReady() {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    const check = () => {
      const q = qc.getQueryCache().findAll({ queryKey: ["analytics"], exact: false });
      if (q.some((x) => x.queryKey[0] === "analytics" && x.state.data !== undefined))
        setReady(true);
    };
    check();
    return qc.getQueryCache().subscribe(check);
  }, [qc, ready]);
  return ready;
}

function Dashboard() {
  const today = new Date();
  const [from, setFrom] = useState(
    localDateInput(new Date(today.getFullYear(), today.getMonth(), 1)),
  );
  const [to, setTo] = useState(localDateInput(today));
  const [originFilter, setOriginFilter] = useState("all");
  const [includeTeam, setIncludeTeam] = useState(false);
  const { data: teamCosts } = useQuery({
    queryKey: ["team-costs"],
    queryFn: fetchTeamCosts,
    staleTime: 10 * 60 * 1000,
  });
  // Pronto quando a consulta do período (números do topo) já tem dados, mesmo que do cache.
  const mainReady = useIsMainReady();
  // De janeiro do ano atual até o mês atual.
  const last12 = Array.from({ length: today.getMonth() + 1 }, (_, i) => {
    const d = new Date(today.getFullYear(), i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const { data: data12 } = useQuery({
    queryKey: ["analytics-12m", last12[0]],
    queryFn: () => fetchAnalytics(`${last12[0]}-01`, localDateInput(today)),
    staleTime: 10 * 60 * 1000,
    // Só depois dos números do topo: as cargas do ano são pesadas e disputavam a rede com eles.
    enabled: mainReady,
  });
  // Gráficos de oportunidades criadas/ganhas: sempre o ano todo (janeiro até hoje), independente do período.
  const yearStart = `${last12[0]}-01`;
  const priorYearStart = `${today.getFullYear() - 1}-01-01`;
  const priorYearToday = localDateInput(
    new Date(today.getFullYear() - 1, today.getMonth(), today.getDate()),
  );
  const { data: data12Prior } = useQuery({
    queryKey: ["analytics-12m-prior", priorYearStart, priorYearToday],
    queryFn: () => fetchAnalytics(priorYearStart, priorYearToday),
    staleTime: 10 * 60 * 1000,
    enabled: mainReady,
  });
  const [channelMode, setChannelMode] = useState<ChannelComparisonMode>("both");
  // O funil tem seu próprio seletor (independe do filtro de origem do topo).
  const [yoyMetric, setYoyMetric] = useState<"created" | "won">("created");
  const [funnelMode, setFunnelMode] = useState<ChannelComparisonMode>("both");
  const priorYear = getPriorYearDates(from, to);
  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ["analytics", from, to],
    queryFn: async () => {
      const [current, prior] = await Promise.all([
        fetchAnalytics(from, to),
        fetchAnalytics(priorYear.from, priorYear.to),
      ]);
      return { current, prior };
    },
  });

  // Período anterior de mesmo tamanho (ex.: 08–14 comparado com 01–07), para conversas e funil.
  const prevPeriod = getPreviousPeriodDates(from, to);
  const { data: prevData, isLoading: prevLoading } = useQuery({
    queryKey: ["analytics-prev", prevPeriod.from, prevPeriod.to],
    queryFn: () => fetchAnalytics(prevPeriod.from, prevPeriod.to),
    staleTime: 10 * 60 * 1000,
    enabled: !!data,
  });

  // Cálculos pesados guardados (useMemo): antes rodavam a cada renderização e travavam a tela.
  const originAnalytics = useMemo(
    () =>
      data
        ? computeOpportunityOrigins(
            data.current.opportunities,
            data.current.updatedOpportunities,
            from,
            to,
          )
        : null,
    [data, from, to],
  );

  const priorYearAnalytics = useMemo(
    () =>
      data
        ? computeOpportunityOrigins(
            data.prior.opportunities,
            data.prior.updatedOpportunities,
            priorYear.from,
            priorYear.to,
          )
        : null,
    [data, priorYear.from, priorYear.to],
  );

  // Conversas iniciadas por mensagem no Meta, uma barra por dia do período (dias sem dado = 0).
  const metaConversationsDaily = (() => {
    if (!data) return [];
    const byDay = new Map<string, number>();
    data.current.meta.forEach((r) =>
      byDay.set(r.date, (byDay.get(r.date) ?? 0) + (Number(r.conversations) || 0)),
    );
    const prevByDay = new Map<string, number>();
    prevData?.meta.forEach((r) =>
      prevByDay.set(r.date, (prevByDay.get(r.date) ?? 0) + (Number(r.conversations) || 0)),
    );
    const days: {
      date: string;
      label: string;
      conversations: number;
      prevDate: string;
      previous: number | null;
    }[] = [];
    const prevStart = Date.parse(`${prevPeriod.from}T00:00:00Z`);
    for (
      let t = Date.parse(`${from}T00:00:00Z`), i = 0;
      t <= Date.parse(`${to}T00:00:00Z`);
      t += 86_400_000, i++
    ) {
      const date = new Date(t).toISOString().slice(0, 10);
      // Dia correspondente do período anterior (mesma posição: 1º dia com 1º dia).
      const prevDate = new Date(prevStart + i * 86_400_000).toISOString().slice(0, 10);
      days.push({
        date,
        label: fmtShortDate(date),
        conversations: byDay.get(date) ?? 0,
        prevDate,
        previous: prevData ? (prevByDay.get(prevDate) ?? 0) : null,
      });
    }
    return days;
  })();

  const metaConversationsTotal = metaConversationsDaily.reduce(
    (sum, d) => sum + d.conversations,
    0,
  );
  const metaConversationsPrevTotal = prevData
    ? prevData.meta.reduce((sum, r) => sum + (Number(r.conversations) || 0), 0)
    : null;
  const metaConversationsAvg = metaConversationsDaily.length
    ? metaConversationsTotal / metaConversationsDaily.length
    : 0;
  const metaConversationsPrevAvg =
    metaConversationsPrevTotal != null ? metaConversationsPrevTotal / prevPeriod.days : null;
  const metaConversationsPeak = metaConversationsDaily.reduce<
    (typeof metaConversationsDaily)[number] | null
  >((best, d) => (!best || d.conversations > best.conversations ? d : best), null);
  const prevRangeLabel = `${fmtShortDate(prevPeriod.from)} a ${fmtShortDate(prevPeriod.to)}`;
  const currRangeLabel = `${fmtShortDate(from)} a ${fmtShortDate(to)}`;
  const selectedOrigin = originFilter === "all" ? null : originFilter;
  const originData = data ? filterAnalyticsByOrigin(data.current, selectedOrigin) : null;
  // Equipe de marketing atende todos os canais: só entra em "Todas as origens".
  const teamSpend =
    includeTeam && !selectedOrigin && teamCosts ? teamCostForRange(teamCosts, from, to) : 0;
  // Meta e Google: reservas pela mesma regra mês a mês do comparativo de CAC (parceiro do HQ desde ago/2026,
  // antes disso a origem do lead). Demais origens: parceiro de comissão do HQ.
  // Atribuição por canal (regra mês a mês do comparativo de CAC): pesada, calculada uma vez por carga.
  const channelData = useMemo(() => (data ? buildChannelData(data.current) : null), [data]);
  const prevChannelData = useMemo(() => (prevData ? buildChannelData(prevData) : null), [prevData]);
  const kpis =
    originData && data && channelData
      ? computePeriodKpis(data.current, originData, channelData, selectedOrigin, teamSpend)
      : null;
  // Mesmas regras aplicadas ao período anterior (equipe proporcional às datas daquele período).
  const prevTeamSpend =
    includeTeam && !selectedOrigin && teamCosts
      ? teamCostForRange(teamCosts, prevPeriod.from, prevPeriod.to)
      : 0;
  const prevKpis =
    prevData && prevChannelData
      ? computePeriodKpis(
          prevData,
          filterAnalyticsByOrigin(prevData, selectedOrigin),
          prevChannelData,
          selectedOrigin,
          prevTeamSpend,
        )
      : null;
  const reservationsFor = (
    origin: string | null,
    d: NonNullable<typeof data>,
    scoped: AnalyticsData,
  ) => reservationsForChannel(origin, d.current, scoped, channelData);
  const withCpl = <K extends ReturnType<typeof computeKpis>>(k: K, origin: string | null) =>
    withCplFor(k, origin, channelData, selectedOrigin);
  // Mesmo cálculo do filtro de origem, por canal, para a linha "Meta · Google" de cada card.
  const channelKpis = (origin: "meta" | "google") =>
    data
      ? withCpl(
          computeKpis(reservationsFor(origin, data, filterAnalyticsByOrigin(data.current, origin))),
          origin,
        )
      : null;
  const metaKpis = !selectedOrigin ? channelKpis("meta") : null;
  const googleKpis = !selectedOrigin ? channelKpis("google") : null;
  const fmtPct = (v: number | null) =>
    v == null ? "—" : `${(v * 100).toFixed(1).replace(".", ",")}%`;
  const channelRows = (format: (k: ReturnType<typeof computeKpis>) => string) =>
    metaKpis && googleKpis
      ? [
          { label: "Meta", values: [format(metaKpis)] },
          { label: "Google", values: [format(googleKpis)] },
        ]
      : null;
  const breakdownOf = (column: string, format: (k: ReturnType<typeof computeKpis>) => string) => {
    const rows = channelRows(format);
    return rows ? { columns: [column], rows } : undefined;
  };
  const last12Key = last12.join(",");
  const channelMonthly = useMemo(
    () =>
      data12
        ? computeChannelMonthly(data12, channelMode, last12Key.split(","), teamCosts ?? {})
        : [],
    [data12, channelMode, last12Key, teamCosts],
  );
  const series = originData ? computeTimeseries(originData, from) : [];
  // Meta e Google na tabela com as mesmas reservas do card de CAC (regra mês a mês).
  const attribution = useMemo(() => {
    if (!originData) return [];
    if (!channelData) return computeAttribution(originData);
    const key = selectedOrigin ? normalizeOrigin(selectedOrigin) : null;
    const pick = (c: "meta" | "google") =>
      key === null || key === c ? channelData.reservations[c] : [];
    return computeAttribution(originData, {
      meta: pick("meta"),
      google: pick("google"),
      exclude: [...channelData.reservations.meta, ...channelData.reservations.google],
    });
  }, [originData, channelData, selectedOrigin]);
  // "Todas as Origens": uma única série consolidada (atual vs. anterior), sem barras por origem.
  const originSources =
    originFilter === "all"
      ? [{ key: ALL_ORIGINS_KEY, label: "Todas as origens" }]
      : (originAnalytics?.sources ?? []).filter((source) => source.label === originFilter);

  const todayStr = localDateInput(today);
  const yearOrigin = useMemo(
    () =>
      data12
        ? computeOpportunityOrigins(
            data12.opportunities,
            data12.updatedOpportunities,
            yearStart,
            todayStr,
          )
        : null,
    [data12, yearStart, todayStr],
  );
  const yearPriorOrigin = useMemo(
    () =>
      data12Prior
        ? computeOpportunityOrigins(
            data12Prior.opportunities,
            data12Prior.updatedOpportunities,
            priorYearStart,
            priorYearToday,
          )
        : null,
    [data12Prior, priorYearStart, priorYearToday],
  );
  const yoyCreatedMonthly =
    yearOrigin && yearPriorOrigin
      ? buildOpportunityComparison(
          yearOrigin.createdMonthly,
          yearOrigin.sources,
          yearPriorOrigin.createdMonthly,
          yearPriorOrigin.sources,
          selectedOrigin,
        )
      : [];

  const yoyClosedMonthly =
    yearOrigin && yearPriorOrigin
      ? buildOpportunityComparison(
          yearOrigin.closedMonthly,
          yearOrigin.sources,
          yearPriorOrigin.closedMonthly,
          yearPriorOrigin.sources,
          selectedOrigin,
        )
      : [];

  // Entre set/2024 e nov/2025 o Kommo quase não etiquetou leads como Google (origem vazia ou "Outros Canais").
  const googleNote =
    selectedOrigin && /google/i.test(selectedOrigin)
      ? 'Atenção: de set/2024 a nov/2025 a origem Google está subestimada, pois o Kommo deixou de etiquetar esses leads (ficaram sem origem ou como "Outros Canais"). Comparações com 2026 mostram um salto que não é real.'
      : undefined;

  const funnelOrigin = funnelMode === "both" ? null : funnelMode;
  // Consolidado do funil = Meta + Google, o mesmo escopo do Consolidado do comparativo de CAC.
  const dynamicFunnel = data
    ? buildMarketingFunnel(
        funnelOrigin
          ? filterAnalyticsByOrigin(data.current, funnelOrigin)
          : scopeMetaGoogle(data.current),
        funnelOrigin,
        data.current.reservations,
        !funnelOrigin,
      )
    : null;
  const prevFunnel = prevData
    ? buildMarketingFunnel(
        funnelOrigin ? filterAnalyticsByOrigin(prevData, funnelOrigin) : scopeMetaGoogle(prevData),
        funnelOrigin,
        prevData.reservations,
        !funnelOrigin,
      )
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-background lg:flex-row">
      <main className="min-w-0 flex-1 overflow-x-clip">
        <header
          className="z-30 flex lg:sticky lg:top-0 flex-wrap items-center justify-between gap-4 border-b border-border px-4 py-3 shadow-sm backdrop-blur sm:px-6 sm:py-4"
          style={{ background: "var(--gradient-brand)" }}
        >
          <div>
            <h1 className="text-xl font-semibold text-foreground">Painel de Performance</h1>
            <p className="text-sm text-foreground/70">
              Mídia paga, oportunidades ClickMassa e reservas HQ
            </p>
          </div>
          <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/app">
                <ArrowLeft className="mr-1 size-4" /> Voltar aos Módulos
              </Link>
            </Button>
            <div className="flex h-9 items-center gap-0.5 rounded-md border border-input bg-card p-0.5">
              {(
                [
                  [
                    "7 dias",
                    () => [
                      new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6),
                      today,
                    ],
                  ],
                  ["Este mês", () => [new Date(today.getFullYear(), today.getMonth(), 1), today]],
                  [
                    "Mês passado",
                    () => [
                      new Date(today.getFullYear(), today.getMonth() - 1, 1),
                      new Date(today.getFullYear(), today.getMonth(), 0),
                    ],
                  ],
                ] as [string, () => [Date, Date]][]
              ).map(([label, range]) => {
                const [a, b] = range();
                const i = localDateInput(a);
                const f = localDateInput(b);
                const active = from === i && to === f;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setFrom(i);
                      setTo(f);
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
            <label className="text-xs text-foreground/70">
              Origem
              <select
                aria-label="Filtrar página por origem"
                className="mt-1 block h-9 min-w-40 rounded-md border border-input bg-card px-3 text-sm text-foreground"
                value={originFilter}
                onChange={(event) => setOriginFilter(event.target.value)}
              >
                <option value="all">Todas as origens</option>
                {(originAnalytics?.sources ?? []).map((source) => (
                  <option key={source.key} value={source.label}>
                    {source.label}
                  </option>
                ))}
              </select>
            </label>
            <label
              className={`flex h-9 items-center gap-2 rounded-md border border-input bg-card px-3 text-xs text-foreground ${
                selectedOrigin ? "cursor-not-allowed opacity-50" : "cursor-pointer"
              }`}
              title={
                selectedOrigin
                  ? 'Disponível só em "Todas as origens"'
                  : "Soma o investimento mensal da equipe (Configurações) a Investimento, CPL, CAC e ROAS"
              }
            >
              <input
                type="checkbox"
                className="accent-primary"
                checked={includeTeam && !selectedOrigin}
                disabled={Boolean(selectedOrigin)}
                onChange={(event) => setIncludeTeam(event.target.checked)}
              />
              Incluir equipe de marketing
            </label>
          </div>
        </header>

        <div className="space-y-6 p-4 sm:p-6">
          {error ? (
            <Card className="border-destructive/40 p-4 text-sm text-destructive">
              Não foi possível carregar os dados agora. Recarregue a página em alguns minutos.
              {error instanceof Error ? (
                <p className="mt-1 break-words text-xs">{error.message}</p>
              ) : null}
            </Card>
          ) : null}

          <SectionHeading
            title="Resultado do período"
            hint="Mídia paga, oportunidades e reservas no período escolhido no topo."
          />
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard
              icon={Wallet}
              label="Investimento total em mídia"
              trend={<DeltaBadge current={kpis?.spend} previous={prevKpis?.spend} />}
              footer={prevKpis ? `Antes (${prevRangeLabel}): ${brl(prevKpis.spend)}` : undefined}
              help={
                "Quanto foi investido em anúncios no período.\nSoma do gasto do Meta Ads e do Google Ads (mais a equipe de marketing, se a opção estiver marcada)."
              }
              value={kpis ? brl(kpis.spend) : "—"}
              calc={
                kpis
                  ? `Meta ${brl(kpis.metaSpend)} + Google ${brl(kpis.googleSpend)}${kpis.teamSpend ? ` + Equipe ${brl(kpis.teamSpend)}` : ""} = ${brl(kpis.spend)}`
                  : undefined
              }
              breakdown={
                kpis
                  ? {
                      columns: ["Investido"],
                      rows: [
                        { label: "Meta", values: [brl(kpis.metaSpend)] },
                        { label: "Google", values: [brl(kpis.googleSpend)] },
                      ],
                    }
                  : undefined
              }
              wrapHint
              compact
              className="h-full"
            />
            <KpiCard
              icon={Target}
              label="CPL"
              trend={<DeltaBadge current={kpis?.cpl} previous={prevKpis?.cpl} invert />}
              footer={prevKpis ? `Antes (${prevRangeLabel}): ${usd2(prevKpis.cpl)}` : undefined}
              help={
                "Custo por lead: investimento ÷ oportunidades criadas no período (Meta + Google em Todas as origens).\nMostra quanto custa gerar cada oportunidade."
              }
              value={kpis ? usd2(kpis.cpl) : "—"}
              calc={
                kpis
                  ? `${brl(kpis.spend)} investidos ÷ ${kpis.cplLeads} oportunidades criadas${selectedOrigin ? "" : " de Meta + Google"} = ${usd2(kpis.cpl)}\nOportunidades: ClickMassa desde 15/06/2026; antes, leads do Kommo da origem.`
                  : undefined
              }
              breakdown={breakdownOf("CPL", (k) => usd2(k.cpl))}
              wrapHint
              compact
              className="h-full"
            />
            <KpiCard
              icon={UserCheck}
              label="Conversão comercial"
              trend={
                <DeltaBadge current={kpis?.conversion} previous={prevKpis?.conversion} mode="pp" />
              }
              footer={
                prevKpis ? `Antes (${prevRangeLabel}): ${pct(prevKpis.conversion)}` : undefined
              }
              help={
                "Percentual de oportunidades que viraram reserva.\nGanhas ÷ oportunidades criadas no período (Meta + Google em Todas as origens)."
              }
              value={kpis ? pct(kpis.conversion) : "—"}
              calc={
                kpis
                  ? `${kpis.convWon} ganhas ÷ ${kpis.cplLeads} oportunidades criadas${selectedOrigin ? "" : " de Meta + Google"} = ${pct(kpis.conversion)}\nMesma contagem do funil e do comparativo de CAC.`
                  : undefined
              }
              breakdown={breakdownOf("Conversão", (k) => pct(k.conversion))}
              highlight
              wrapHint
              compact
              className="h-full"
            />
            <KpiCard
              icon={DollarSign}
              label="Ticket médio"
              trend={<DeltaBadge current={kpis?.ticket} previous={prevKpis?.ticket} />}
              footer={prevKpis ? `Antes (${prevRangeLabel}): ${brl(prevKpis.ticket)}` : undefined}
              help={
                "Valor médio por reserva HQ.\nFaturamento das reservas confirmadas ÷ número de reservas."
              }
              value={kpis ? brl(kpis.ticket) : "—"}
              calc={
                kpis
                  ? `${brl(kpis.revenue)} de faturamento ÷ ${kpis.reservations} reservas HQ = ${brl(kpis.ticket)}`
                  : undefined
              }
              breakdown={breakdownOf("Ticket", (k) => brl(k.ticket))}
              wrapHint
              compact
              className="h-full"
            />
            <KpiCard
              icon={Gauge}
              label="Custo de aquisição de clientes"
              trend={<DeltaBadge current={kpis?.cac} previous={prevKpis?.cac} invert />}
              footer={
                prevKpis
                  ? `Antes (${prevRangeLabel}): ${prevKpis.cac == null ? "—" : brl(prevKpis.cac)}`
                  : undefined
              }
              help={
                "CAC: quanto custa conquistar cada reserva.\nInvestimento em mídia (Meta + Google, mais equipe se marcada) ÷ reservas de Meta + Google (ou da origem filtrada).\nCAC percentual: investimento ÷ faturamento em rack rate dessas reservas."
              }
              value={kpis?.cac == null ? "—" : `${brl(kpis.cac)} (${fmtPct(kpis.cacPct)})`}
              calc={
                kpis
                  ? `CAC: ${brl(kpis.spend)} investidos ÷ ${kpis.cacReservations} reservas${selectedOrigin ? "" : " de Meta + Google"} = ${kpis.cac == null ? "—" : brl(kpis.cac)}\nCAC percentual: ${brl(kpis.spend)} investidos ÷ ${brl(kpis.cacRevenue)} de faturamento em rack rate = ${fmtPct(kpis.cacPct)}${kpis.teamSpend ? "\nO investimento inclui a equipe de marketing." : "\nSomente mídia (Meta + Google)."}`
                  : undefined
              }
              breakdown={
                metaKpis && googleKpis
                  ? {
                      columns: ["CAC", "CAC %"],
                      rows: [
                        {
                          label: "Meta",
                          values: [
                            metaKpis.cac == null ? "—" : brl(metaKpis.cac),
                            fmtPct(metaKpis.cacPct),
                          ],
                        },
                        {
                          label: "Google",
                          values: [
                            googleKpis.cac == null ? "—" : brl(googleKpis.cac),
                            fmtPct(googleKpis.cacPct),
                          ],
                        },
                      ],
                    }
                  : undefined
              }
              wrapHint
              compact
              className="h-full"
            />
            <KpiCard
              icon={TrendingUp}
              label="ROAS real"
              trend={<DeltaBadge current={kpis?.roas} previous={prevKpis?.roas} />}
              footer={
                prevKpis
                  ? `Antes (${prevRangeLabel}): ${`${prevKpis.roas.toFixed(2)}x`}`
                  : undefined
              }
              help={
                "Retorno sobre o investimento.\nFaturamento das reservas de Meta + Google (ou da origem filtrada) ÷ investimento. 2x = cada US$ 1 investido voltou US$ 2."
              }
              value={kpis ? `${kpis.roas.toFixed(2)}x` : "—"}
              calc={
                kpis
                  ? `${brl(kpis.roasRevenue)} de faturamento ${selectedOrigin ? "" : "de Meta + Google "}÷ ${brl(kpis.spend)} investidos = ${kpis.roas.toFixed(2)}x`
                  : undefined
              }
              breakdown={breakdownOf("ROAS", (k) => `${k.roas.toFixed(2)}x`)}
              highlight
              wrapHint
              compact
              className="h-full"
            />
          </section>

          <SectionHeading title="Evolução no período" />
          <section className="grid gap-4">
            <ExpandableChartPanel
              title="Evolução diária: faturamento e investimento"
              subtitle="Dois gráficos alinhados pelo mesmo dia, cada um na sua escala. Passe o mouse para ver o dia nos dois."
            >
              {(expanded) => (
                <div className="flex flex-col gap-1">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="size-2 rounded-full" style={{ background: CHART_PRIMARY }} />
                    Faturamento
                  </p>
                  <div style={{ height: expanded ? "42vh" : 190 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={series}
                        syncId="evolucao"
                        margin={{ top: 4, right: 8, left: 8, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor={CHART_PRIMARY} stopOpacity={0.35} />
                            <stop offset="95%" stopColor={CHART_PRIMARY} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="label" {...axis} hide />
                        <YAxis
                          {...axis}
                          width={56}
                          tickFormatter={(value: number) => `$${Math.round(value / 1000)}k`}
                        />
                        <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => brl(v)} />
                        <Area
                          isAnimationActive={false}
                          type="monotone"
                          dataKey="faturamento"
                          name="Faturamento"
                          stroke={CHART_PRIMARY}
                          fill="url(#rev)"
                          strokeWidth={2}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="size-2 rounded-full" style={{ background: CHART_SECONDARY }} />
                    Investimento em mídia
                  </p>
                  <div style={{ height: expanded ? "24vh" : 110 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={series}
                        syncId="evolucao"
                        margin={{ top: 4, right: 8, left: 8, bottom: 0 }}
                      >
                        <CartesianGrid vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="label" {...axis} />
                        <YAxis
                          {...axis}
                          width={56}
                          tickFormatter={(value: number) => `$${Math.round(value)}`}
                        />
                        <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => brl(v)} />
                        <Bar
                          isAnimationActive={false}
                          dataKey="investimento"
                          name="Investimento"
                          fill={CHART_SECONDARY}
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </ExpandableChartPanel>
          </section>

          <SectionHeading
            title="Oportunidades e canais"
            hint="Os comparativos com o ano anterior usam o ano todo, de janeiro até hoje."
          />
          <section className="grid min-w-0 gap-4 xl:grid-cols-2">
            <div className="min-w-0 xl:col-span-2">
              <OriginMonthlyChart
                title={`Oportunidades ${yoyMetric === "created" ? "criadas" : "ganhas"} (Ano Atual vs. Ano Anterior)`}
                subtitle="Comparação YoY do ano todo (janeiro até hoje), independente do período selecionado. Use o seletor para alternar entre oportunidades criadas e ganhas."
                data={yoyMetric === "created" ? yoyCreatedMonthly : yoyClosedMonthly}
                loading={!data12 || !data12Prior}
                currentYear={today.getFullYear()}
                previousYear={today.getFullYear() - 1}
                note={googleNote}
                actions={
                  <Segmented
                    label="Oportunidades"
                    value={yoyMetric}
                    onChange={setYoyMetric}
                    options={YOY_OPTIONS}
                  />
                }
                tall
              />
            </div>
            <div className="xl:col-span-2">
              <ExpandableChartPanel
                title="Conversas iniciadas por mensagem (Meta Ads)"
                subtitle="Cada dia do período ao lado do dia correspondente do período anterior (mesmo número de dias). Fonte: Meta, ação messaging_conversation_started_7d."
              >
                {(expanded) => (
                  <>
                    <PeriodCompareChip current={currRangeLabel} previous={prevRangeLabel} />
                    <div className="mb-4 mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <CompareStat
                        label="Conversas no período"
                        value={metaConversationsTotal.toLocaleString("pt-BR")}
                        previous={
                          metaConversationsPrevTotal != null
                            ? metaConversationsPrevTotal.toLocaleString("pt-BR")
                            : prevLoading
                              ? "…"
                              : null
                        }
                        badge={
                          <DeltaBadge
                            current={metaConversationsTotal}
                            previous={metaConversationsPrevTotal}
                          />
                        }
                        highlight
                      />
                      <CompareStat
                        label="Média por dia"
                        value={metaConversationsAvg.toLocaleString("pt-BR", {
                          maximumFractionDigits: 1,
                        })}
                        previous={
                          metaConversationsPrevAvg != null
                            ? metaConversationsPrevAvg.toLocaleString("pt-BR", {
                                maximumFractionDigits: 1,
                              })
                            : null
                        }
                        badge={
                          <DeltaBadge
                            current={metaConversationsAvg}
                            previous={metaConversationsPrevAvg}
                          />
                        }
                      />
                      <CompareStat
                        label="Melhor dia"
                        value={
                          metaConversationsPeak && metaConversationsPeak.conversations > 0
                            ? metaConversationsPeak.conversations.toLocaleString("pt-BR")
                            : "—"
                        }
                        previous={null}
                        footnote={
                          metaConversationsPeak && metaConversationsPeak.conversations > 0
                            ? `em ${fmtShortDate(metaConversationsPeak.date)}`
                            : undefined
                        }
                      />
                    </div>
                    {metaConversationsDaily.length ? (
                      <div className="w-full min-w-0" style={{ height: expanded ? "60vh" : 300 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={metaConversationsDaily}
                            margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                            barGap={2}
                          >
                            <CartesianGrid vertical={false} stroke="var(--border)" />
                            <XAxis dataKey="label" minTickGap={8} {...axis} />
                            <YAxis allowDecimals={false} {...axis} />
                            <Tooltip
                              cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                              content={({ active, payload }) => {
                                const pt = active
                                  ? (payload?.[0]?.payload as
                                      (typeof metaConversationsDaily)[number] | undefined)
                                  : undefined;
                                if (!pt) return null;
                                return (
                                  <div className="rounded-md border border-border bg-card p-3 text-xs text-foreground shadow-md">
                                    <p className="font-semibold">
                                      {pt.date.split("-").reverse().join("/")}
                                    </p>
                                    <p className="mt-1">
                                      Conversas: <b>{pt.conversations.toLocaleString("pt-BR")}</b>
                                    </p>
                                    {pt.previous != null ? (
                                      <>
                                        <p className="text-muted-foreground">
                                          {pt.prevDate.split("-").reverse().join("/")}:{" "}
                                          {pt.previous.toLocaleString("pt-BR")}
                                        </p>
                                        <DeltaBadge
                                          className="mt-1"
                                          current={pt.conversations}
                                          previous={pt.previous}
                                        />
                                      </>
                                    ) : null}
                                  </div>
                                );
                              }}
                            />
                            <Legend wrapperStyle={{ fontSize: 12 }} />
                            <Bar
                              isAnimationActive={false}
                              dataKey="previous"
                              name={`Período anterior (${prevRangeLabel})`}
                              fill="var(--muted-foreground)"
                              fillOpacity={0.35}
                              radius={[4, 4, 0, 0]}
                            />
                            <Bar
                              isAnimationActive={false}
                              dataKey="conversations"
                              name={`Período atual (${currRangeLabel})`}
                              fill={CHART_PRIMARY}
                              radius={[4, 4, 0, 0]}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">
                        {isLoading ? "Carregando..." : "Sem dados no período."}
                      </div>
                    )}
                  </>
                )}
              </ExpandableChartPanel>
            </div>
            <ExpandableChartPanel
              className="xl:col-span-2"
              title="Comparativo de Conversão e CAC % (Marketing)"
              subtitle="Desde janeiro · Conversão = ganhas ÷ criadas · CAC % = investimento ÷ faturamento em rack rate."
              actions={
                <Segmented
                  label="Canal"
                  value={channelMode}
                  onChange={setChannelMode}
                  options={CHANNEL_OPTIONS}
                />
              }
            >
              {(expanded) => (
                <>
                  <div className="w-full min-w-0" style={{ height: expanded ? "60vh" : 300 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={channelMonthly}
                        margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                      >
                        <CartesianGrid vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="month" interval={0} tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={(v: number) => `${v}%`} tick={{ fontSize: 12 }} />
                        <Tooltip
                          content={({ active, payload, label }) => {
                            const point = active
                              ? (payload?.[0]?.payload as ChannelMonthlyPoint | undefined)
                              : undefined;
                            if (!point) return null;
                            const d = point.detail;
                            const fmt = (v: number | null) =>
                              v == null
                                ? "sem dados suficientes"
                                : `${v.toFixed(2).replace(".", ",")}%`;
                            return (
                              <div className="rounded-md border border-border bg-card p-3 text-xs text-foreground shadow-md">
                                <p className="mb-1 font-semibold">{label}</p>
                                <p>Conversão: {fmt(point.conversao)}</p>
                                <p className="text-muted-foreground">
                                  {d.won} ganhas ÷ {d.created} oportunidades criadas
                                </p>
                                <p className="mt-1">CAC %: {fmt(point.cac)}</p>
                                <p className="text-muted-foreground">
                                  {brl(d.media)} mídia{d.team ? ` + ${brl(d.team)} equipe` : ""} ÷{" "}
                                  {brl(d.revenue)} faturamento ({d.reservations} reservas/ganhas)
                                </p>
                              </div>
                            );
                          }}
                        />
                        <Legend />
                        <Bar
                          isAnimationActive={false}
                          dataKey="conversao"
                          name="Taxa de Conversão (%)"
                          fill={CHART_PRIMARY}
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          isAnimationActive={false}
                          dataKey="cac"
                          name="CAC Percentual (%)"
                          fill={CHART_SECONDARY}
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                    Meses sem barra não têm dados suficientes: o canal precisa de pelo menos{" "}
                    {MIN_CHANNEL_OPPORTUNITIES} oportunidades (conversão) e{" "}
                    {MIN_CHANNEL_RESERVATIONS} reservas atribuídas (CAC %). Quando o Kommo não
                    registrou a origem do lead, quase nenhuma reserva é atribuída ao canal e a razão
                    fica distorcida. Isso ocorre sobretudo no Google Ads antes de junho/2026. No
                    Consolidado, o CAC % também inclui o investimento mensal na equipe de marketing
                    (Configurações).
                  </p>
                </>
              )}
            </ExpandableChartPanel>
            <ExpandableChartPanel
              className="xl:col-span-2"
              title="Funil de marketing"
              subtitle="Cada etapa é contada pela sua própria data de criação no período: contatos (pessoas), oportunidades criadas (um contato pode ter mais de uma, ou ser anterior ao período) e oportunidades ganhas, as mesmas do gráfico de Comparativo de CAC. Por isso uma etapa pode superar a anterior. A primeira etapa de mídia aparece para Meta Ads (leads) e Google Ads (cliques e conversões). Cada etapa e taxa é comparada com o período anterior de mesmo tamanho (taxas em pontos percentuais)."
              actions={
                <Segmented
                  label="Canal"
                  value={funnelMode}
                  onChange={setFunnelMode}
                  options={CHANNEL_OPTIONS}
                />
              }
            >
              {() => (
                <>
                  {dynamicFunnel ? (
                    <>
                      <PeriodCompareChip current={currRangeLabel} previous={prevRangeLabel} />
                      <div className="mt-5 flex flex-col items-center gap-2">
                        {dynamicFunnel.stages.map((stage, index) => {
                          const base = dynamicFunnel.stages[0]?.count ?? 0;
                          // Escala log: impressões são ordens de grandeza maiores que as outras etapas.
                          const w =
                            base && stage.count > 0
                              ? 45 + 55 * (Math.log10(stage.count + 1) / Math.log10(base + 1))
                              : 45;
                          const prev = prevFunnel?.stages.find((p) => p.label === stage.label);
                          return (
                            <div
                              key={index}
                              className="flex min-h-16 max-w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-border bg-gradient-to-r from-secondary/80 to-secondary/40 px-4 py-2.5 shadow-sm"
                              style={{ width: `${Math.min(100, w)}%` }}
                            >
                              <div className="min-w-0 text-left">
                                <p className="text-xs font-medium text-foreground/80">
                                  {stage.label}
                                </p>
                                <p className="text-lg font-bold leading-6 text-foreground tabular-nums">
                                  {stage.count.toLocaleString("pt-BR")}
                                  {stage.hint ? (
                                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                                      {stage.hint}
                                    </span>
                                  ) : null}
                                </p>
                              </div>
                              <div className="flex flex-col items-end gap-0.5 text-right">
                                {prev ? (
                                  <>
                                    <DeltaBadge current={stage.count} previous={prev.count} />
                                    <span className="text-[11px] text-muted-foreground tabular-nums">
                                      antes: {prev.count.toLocaleString("pt-BR")}
                                      {prev.hint ? ` · ${prev.hint}` : ""}
                                    </span>
                                  </>
                                ) : prevLoading ? (
                                  <span className="text-[11px] text-muted-foreground">
                                    carregando anterior…
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3">
                        {dynamicFunnel.metrics.map((m) => {
                          const prev = prevFunnel?.metrics.find((p) => p.label === m.label);
                          return (
                            <div
                              key={m.label}
                              className="flex min-w-0 flex-col justify-between gap-1.5 rounded-lg border border-border bg-card p-3 shadow-sm"
                            >
                              <p className="break-words text-[11px] leading-4 text-muted-foreground">
                                {m.label}
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-xl font-bold leading-6 text-foreground tabular-nums">
                                  {m.value === null ? "—" : pct(m.value)}
                                </p>
                                <DeltaBadge current={m.value} previous={prev?.value} mode="pp" />
                              </div>
                              <p className="text-[11px] text-muted-foreground tabular-nums">
                                antes: {prev?.value == null ? "—" : pct(prev.value)}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                      {funnelOrigin === "meta" && !dynamicFunnel.stages[1]?.count ? (
                        <p className="mt-3 text-xs text-muted-foreground">
                          Leads do Meta aparecem após a próxima sincronização do Meta Ads.
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      {isLoading ? "Carregando…" : "Sem dados."}
                    </p>
                  )}
                </>
              )}
            </ExpandableChartPanel>
          </section>

          <SectionHeading
            title="Campanhas"
            hint="Atribuição pelo CRM e pelo HQ, e o detalhe de cada campanha pelos números das plataformas."
          />
          <AttributionTable rows={attribution} loading={isLoading} />

          <CampaignTable
            meta={originData?.meta ?? []}
            google={originData?.google ?? []}
            loading={isLoading}
          />
        </div>
      </main>
    </div>
  );
}

/** Faixa que diz qual período está sendo comparado com qual. */
function PeriodCompareChip({ current, previous }: { current: string; previous: string }) {
  return (
    <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-border bg-muted/40 px-3 py-1 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2 rounded-full" style={{ background: CHART_PRIMARY }} />
        Atual <b className="text-foreground">{current}</b>
      </span>
      <span aria-hidden>vs.</span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2 rounded-full bg-muted-foreground/50" />
        Anterior <b className="text-foreground">{previous}</b>
      </span>
    </div>
  );
}

/** Número de destaque com o valor do período anterior e a variação. */
function CompareStat({
  label,
  value,
  previous,
  badge,
  footnote,
  highlight = false,
}: {
  label: string;
  value: string;
  previous: string | null;
  badge?: React.ReactNode;
  footnote?: string | undefined;
  highlight?: boolean;
}) {
  return (
    <div
      className={`flex flex-col gap-1 rounded-lg border p-3 shadow-sm ${
        highlight ? "border-primary/40 bg-primary/5" : "border-border bg-card"
      }`}
    >
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-2xl font-bold leading-7 text-foreground tabular-nums">{value}</p>
        {badge}
      </div>
      <p className="text-[11px] text-muted-foreground tabular-nums">
        {previous != null ? `período anterior: ${previous}` : (footnote ?? "\u00a0")}
      </p>
    </div>
  );
}

/** Título de grupo: separa a página em blocos que se leem de cima para baixo. */
function SectionHeading({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-border pb-2 pt-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
        <span className="h-5 w-1 rounded-full" style={{ background: CHART_PRIMARY }} aria-hidden />
        {title}
      </h2>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function ExpandableChartPanel({
  title,
  subtitle,
  actions,
  className = "",
  children,
}: {
  title: string;
  subtitle?: string;
  /** Controles ao lado do título (ex.: seletor de canal); aparecem também no modo expandido. */
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode | ((expanded: boolean) => React.ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const body = (expanded: boolean) =>
    typeof children === "function" ? children(expanded) : children;
  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          {title}
          {subtitle ? (
            <InfoPopover icon={CircleHelp} ariaLabel="O que é este gráfico" text={subtitle} />
          ) : null}
        </h2>
      </div>
      {actions}
    </div>
  );

  return (
    <>
      <Card className={`relative min-w-0 overflow-hidden p-5 ${className}`}>
        <div className="absolute right-5 top-5">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setOpen(true)}
            aria-label={`Expandir ${title}`}
            title="Expandir"
          >
            <Maximize2 className="size-4" />
          </Button>
        </div>
        <div className="pr-10">{header}</div>
        <div className="mt-4 min-w-0">{body(false)}</div>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] w-[min(96vw,1200px)] max-w-none overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          {actions ? <div className="flex justify-end">{actions}</div> : null}
          <div className="min-w-0">{body(true)}</div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function EmptyOriginChart({ loading }: { loading: boolean }) {
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      {loading ? "Carregando…" : "Nenhuma oportunidade no período."}
    </div>
  );
}

function OpportunityComparisonTooltip({
  active,
  payload,
  label,
  currentYear,
  previousYear,
}: {
  active?: boolean;
  payload?: { payload: OpportunityComparisonPoint }[];
  label?: string;
  currentYear: number;
  previousYear: number;
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const variation =
    point.previousYear > 0
      ? ((point.currentYear - point.previousYear) / point.previousYear) * 100
      : null;
  return (
    <div style={tooltipStyle} className="space-y-1 p-2 text-xs">
      <div className="font-semibold">{label}</div>
      <div>
        Ano Atual ({currentYear}): {point.currentYear.toLocaleString("pt-BR")}
      </div>
      <div>
        Ano Anterior ({previousYear}): {point.previousYear.toLocaleString("pt-BR")}
      </div>
      <div>
        Variação:{" "}
        {variation === null
          ? "—"
          : `${variation > 0 ? "+" : ""}${variation.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}
      </div>
    </div>
  );
}

function OriginMonthlyChart({
  title,
  subtitle,
  data,
  loading,
  currentYear,
  previousYear,
  note,
  actions,
  tall = false,
}: {
  actions?: React.ReactNode;
  tall?: boolean;
  title: string;
  subtitle: string;
  note?: string | undefined;
  data: OpportunityComparisonPoint[];
  loading: boolean;
  currentYear: number;
  previousYear: number;
}) {
  return (
    <ExpandableChartPanel title={title} subtitle={subtitle} actions={actions}>
      {(expanded) => (
        <>
          <div className="min-w-0" style={{ height: expanded ? "65vh" : tall ? 280 : 208 }}>
            {data.length ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={data}
                  maxBarSize={32}
                  barCategoryGap="20%"
                  margin={{ top: 22, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="monthLabel"
                    interval="preserveStartEnd"
                    minTickGap={12}
                    tick={{ fontSize: 10 }}
                    height={36}
                    {...axis}
                  />
                  <YAxis {...axis} allowDecimals={false} />
                  <Tooltip
                    content={
                      <OpportunityComparisonTooltip
                        currentYear={currentYear}
                        previousYear={previousYear}
                      />
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    isAnimationActive={false}
                    dataKey="previousYear"
                    name={`Ano Anterior (${previousYear})`}
                    fill={CHART_SECONDARY}
                  />
                  <Bar
                    isAnimationActive={false}
                    dataKey="currentYear"
                    name={`Ano Atual (${currentYear})`}
                    fill={CHART_PRIMARY}
                  >
                    <LabelList
                      dataKey="currentYear"
                      content={(props) => {
                        const row = data[props.index ?? -1];
                        if (!row || !(row.previousYear > 0)) return null;
                        const variation =
                          ((row.currentYear - row.previousYear) / row.previousYear) * 100;
                        return (
                          <text
                            x={Number(props.x) + Number(props.width) / 2}
                            y={Number(props.y) - 6}
                            textAnchor="middle"
                            fontSize={8}
                            fontWeight={600}
                            fill={variation >= 0 ? CHART_PRIMARY : "#ef4444"}
                          >
                            {`${variation > 0 ? "+" : ""}${variation.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}
                          </text>
                        );
                      }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyOriginChart loading={loading} />
            )}
          </div>
          {note ? <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{note}</p> : null}
        </>
      )}
    </ExpandableChartPanel>
  );
}
