import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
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
  ArrowUpDown,
  Clock,
  ClipboardX,
  DollarSign,
  Maximize2,
  Search,
  ArrowLeft,
  CarFront,
  Target,
  UserCheck,
  Percent,
  CircleHelp,
  Calculator,
} from "lucide-react";

import { guardPage } from "@/lib/roles";
import { SyncButton } from "@/components/dashboard/SyncButton";
import { InfoPopover, KpiCard } from "@/components/dashboard/KpiCard";
import { SectionHeading } from "@/components/dashboard/SectionHeading";
import { SortHeader } from "@/components/dashboard/SortHeader";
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
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { GoalsPanel, GoalsReadOnly } from "@/components/comercial/GoalsBoard";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { brl, pct } from "@/lib/analytics";
import {
  computeComercial,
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
  type SellerRow,
  type COpp,
} from "@/lib/comercial";
import { fetchOccupancy } from "@/lib/occupancy";
import {
  commissionFor,
  OCCUPANCY_GOAL,
  formatPp,
  goalDeltaPp,
  expectedRevenueByDate,
  isGeneralGoal,
  monthProgress,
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
const comparison = (value: number, base = "mês anterior") =>
  `${value >= 0 ? "+" : ""}${value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}% vs. ${base}`;
const comparisonPp = (pp: number, base = "mês anterior") =>
  `${pp >= 0 ? "+" : ""}${pp.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p. vs. ${base}`;
const duration = (minutes: number) =>
  minutes < 60
    ? `${Math.round(minutes)} min`
    : `${(minutes / 60).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`;

function MonthlySwitcher({ options }: { options: { label: string; chart: ReactNode }[] }) {
  const [index, setIndex] = useState(0);
  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label="Indicador do histórico mensal"
        className="flex flex-wrap gap-1.5"
      >
        {options.map((option, i) => (
          <Button
            key={option.label}
            role="tab"
            aria-selected={i === index}
            size="sm"
            variant={i === index ? "default" : "outline"}
            className="h-8 px-3"
            onClick={() => setIndex(i)}
          >
            {option.label}
          </Button>
        ))}
      </div>
      {options[index]?.chart}
    </div>
  );
}

type SortKey = keyof Pick<
  SellerRow,
  | "name"
  | "oportunidades"
  | "tasksTotal"
  | "overdue"
  | "done"
  | "noTask"
  | "reservas"
  | "conversao"
  | "ticket"
  | "faturamento"
>;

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
  const [search, setSearch] = useState("");
  const [noTaskOpen, setNoTaskOpen] = useState(false);
  const [overdueOpen, setOverdueOpen] = useState(false);
  const [tab, setTab] = useState<"visao" | "metas">("visao");
  const showGoals = tab === "metas";
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "faturamento", dir: -1 });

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
  const { data: leadOrigins } = useQuery({
    queryKey: ["comercial", "lead-origins", from, to, originLeadIds?.length ?? 0],
    queryFn: () => fetchLeadOrigins(originLeadIds ?? []),
    enabled: !!originLeadIds,
    placeholderData: (prev) => prev,
  });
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
  const sellerColor = colorByName([
    ...(view?.dailyOpportunityKeys ?? []),
    ...(view?.dailyRevenueKeys ?? []),
  ]);
  const cardGoals = revenueAndTicketGoals(teamData?.goals ?? [], from, to);
  const revenuePace = expectedRevenueByDate(teamData?.goals ?? [], from, to);
  const monthProgressPercent = monthProgress(to) * 100;
  const paceDelta = (k?.faturamento ?? 0) - revenuePace;
  const ticketGoalDelta = (k?.ticket ?? 0) - cardGoals.ticket;
  const selectedPeriodDays = Math.max(
    1,
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1,
  );

  const tableRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (view?.rows ?? [])
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const va = a[sort.key];
        const vb = b[sort.key];
        return (
          (typeof va === "string"
            ? va.localeCompare(vb as string)
            : (va as number) - (vb as number)) * sort.dir
        );
      });
  }, [view, search, sort]);

  const detailTotals = tableRows.reduce(
    (t, r) => ({
      opp: t.opp + r.oportunidades,
      res: t.res + r.reservas,
      fat: t.fat + r.faturamento,
    }),
    { opp: 0, res: 0, fat: 0 },
  );
  const detailCalc = `Total da equipe no período:\nConversão: ${detailTotals.res.toLocaleString("pt-BR")} reservas ÷ ${detailTotals.opp.toLocaleString("pt-BR")} oportunidades = ${detailTotals.opp ? pct(detailTotals.res / detailTotals.opp) : "—"}\nTicket médio: ${brl(detailTotals.fat)} ÷ ${detailTotals.res.toLocaleString("pt-BR")} reservas = ${detailTotals.res ? brl(detailTotals.fat / detailTotals.res) : "—"}\nPor vendedor, conversão = reservas ÷ oportunidades e ticket = valor fechado ÷ reservas.`;

  const goalRows = (view?.rows ?? []).filter(
    (r) => r.key !== "sem_vendedor" && r.key !== "venda_direta" && (r.faturamento || r.revenueGoal),
  );
  const chartH = 308;
  const opportunityRows = (view?.rows ?? [])
    .filter(
      (r) =>
        r.key !== "sem_vendedor" &&
        r.key !== "venda_direta" &&
        (r.oportunidades > 0 || r.reservas > 0),
    )
    .sort((a, b) => b.oportunidades - a.oportunidades);
  const activeOpps = activeOppsData ?? [];
  const chartActiveOpps = leadOrigins ? keepNonAgencyOpps(activeOpps, leadOrigins) : activeOpps;
  const noTaskMap = new Map<string, { name: string; noTask: number }>();
  activeOpps
    .filter((o) => o.total_tasks === 0 && o.seller_name?.trim())
    .forEach((o) => {
      const k = sellerKey(o.seller_name);
      const row = noTaskMap.get(k) ?? { name: o.seller_name!.trim(), noTask: 0 };
      row.noTask++;
      noTaskMap.set(k, row);
    });
  const noTaskList = activeOpps
    .filter((o) => o.total_tasks === 0 && o.seller_name?.trim())
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((o) => ({ ...o, owner: o.seller_name!.trim() }));
  const noTaskRows = [...noTaskMap.values()].sort((a, b) => b.noTask - a.noTask);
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
      owner: o.seller_name!.trim(),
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
  const operationalCardClass = "min-h-[190px] h-full w-full flex flex-col justify-between";
  const compactOperationalCardClass = "min-h-[224px] w-full p-4 flex flex-col justify-between";
  const occupancyCardClass = "min-h-[180px] w-full p-4 flex flex-col justify-between";
  const firstRowOperationalCardClass = "min-h-[180px] w-full p-4 flex flex-col justify-start";
  const operationalSellerChartHeight = chartH;

  const opportunityCard = (
    <KpiCard
      icon={Target}
      label="Oportunidades"
      help={
        "Oportunidades criadas no ClickMassa no período.\nA média por dia divide o total pelos dias do período."
      }
      calc={
        k
          ? `${k.oportunidades.toLocaleString("pt-BR")} oportunidades ÷ ${selectedPeriodDays} dias = ${(k.oportunidades / selectedPeriodDays).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia`
          : undefined
      }
      value={k ? k.oportunidades.toLocaleString("pt-BR") : "—"}
      hint={k ? comparison(k.oportunidadesVar) : undefined}
      footer={
        k
          ? `Média de ${(k.oportunidades / selectedPeriodDays).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia`
          : undefined
      }
      compact
      tight
      className={firstRowOperationalCardClass}
    />
  );
  const noTaskCard = (
    <div className="relative">
      <KpiCard
        icon={ClipboardX}
        label="Oportunidades sem tarefas"
        help={
          "Oportunidades ativas na base que não têm nenhuma tarefa cadastrada.\nNão usa filtro de datas."
        }
        calc={
          activeOppsData
            ? `${noTaskList.length.toLocaleString("pt-BR")} de ${activeOpps.length.toLocaleString("pt-BR")} oportunidades ativas estão sem tarefa`
            : undefined
        }
        value={activeOppsData ? noTaskList.length.toLocaleString("pt-BR") : "—"}
        footer="Leads ativos na base, sem filtro de datas"
        compact
        tight
        className={firstRowOperationalCardClass}
      />
      {/* Começa abaixo do título: os botões de ajuda do card ficam livres. */}
      <button
        type="button"
        aria-label="Ver oportunidades sem tarefas"
        onClick={() => setNoTaskOpen(true)}
        className="absolute inset-x-0 bottom-0 top-10 cursor-pointer rounded-b-xl transition-colors hover:bg-accent/5"
      />
    </div>
  );
  const revenueCard = (
    <KpiCard
      icon={DollarSign}
      label="Faturamento"
      help={
        "Soma do rack rate das reservas do período.\nO ritmo compara o que já foi faturado com o esperado para o ponto do mês em que estamos."
      }
      calc={
        k
          ? `${brl(k.faturamento)} faturados no período${cardGoals.revenue > 0 ? ` ÷ meta ${brl(cardGoals.revenue)} = ${((k.faturamento / cardGoals.revenue) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% da meta` : ""}`
          : undefined
      }
      value={k ? brl(k.faturamento) : "—"}
      hint={k ? comparison(k.faturamentoVar) : undefined}
      goal={
        k
          ? {
              actual: k.faturamento,
              target: cardGoals.revenue,
              label: brl(cardGoals.revenue),
            }
          : undefined
      }
      pace={
        k
          ? {
              expected: brl(revenuePace),
              actual: brl(k.faturamento),
              monthPercent: monthProgressPercent,
              delta: {
                label: `${paceDelta >= 0 ? "+" : "−"}${brl(Math.abs(paceDelta))} ${paceDelta >= 0 ? "acima" : "abaixo"}`,
                positive: paceDelta >= 0,
              },
            }
          : undefined
      }
      compact
      aligned
      className={compactOperationalCardClass}
    />
  );
  const ticketCard = (
    <KpiCard
      icon={DollarSign}
      label="Ticket médio"
      help={"Valor médio por reserva.\nFaturamento ÷ número de reservas do período."}
      calc={
        k
          ? `${brl(k.faturamento)} de faturamento ÷ ${k.reservas.toLocaleString("pt-BR")} reservas = ${brl(k.ticket)}`
          : undefined
      }
      value={k ? brl(k.ticket) : "—"}
      hint={k ? comparison(k.ticketVar) : undefined}
      goal={
        k
          ? {
              actual: k.ticket,
              target: cardGoals.ticket,
              label: brl(cardGoals.ticket),
              badge: {
                text: `${ticketGoalDelta >= 0 ? "+" : "−"}${brl(Math.abs(ticketGoalDelta))}`,
                caption: ticketGoalDelta >= 0 ? "acima da meta" : "abaixo da meta",
              },
            }
          : undefined
      }
      compact
      aligned
      className={compactOperationalCardClass}
    />
  );
  const discountCard = (
    <KpiCard
      icon={Percent}
      label="Desconto médio"
      help={
        "Percentual médio de desconto concedido.\nDesconto ÷ (valor cobrado + desconto) nas reservas do período. Quanto menor, melhor."
      }
      calc={
        k
          ? `Desconto médio de ${pct(k.descontoPct)} em ${k.reservas.toLocaleString("pt-BR")} reservas${cardGoals.discount > 0 ? `, limite ${pct(cardGoals.discount)}` : ""}`
          : undefined
      }
      value={k ? pct(k.descontoPct) : "—"}
      hint={
        k
          ? k.descontoYearDiff === null
            ? "Sem base de comparação vs. ano anterior"
            : `${k.descontoYearDiff >= 0 ? "+" : ""}${k.descontoYearDiff.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p. vs. ano anterior`
          : undefined
      }
      goal={
        k
          ? {
              actual: k.descontoPct,
              target: cardGoals.discount,
              label: pct(cardGoals.discount),
              kind: "limit",
              unit: "pp",
            }
          : undefined
      }
      compact
      aligned
      className={compactOperationalCardClass}
    />
  );
  const conversionCard = (
    <KpiCard
      icon={UserCheck}
      label="Taxa de conversão"
      help={
        "Percentual de oportunidades que viraram reserva.\nReservas ÷ oportunidades criadas no período."
      }
      calc={
        k
          ? `${k.reservas.toLocaleString("pt-BR")} reservas ÷ ${k.oportunidades.toLocaleString("pt-BR")} oportunidades = ${pct(k.conversao)}`
          : undefined
      }
      value={k ? pct(k.conversao) : "—"}
      hint={k ? comparisonPp(k.conversaoDiffPp) : undefined}
      goal={
        k
          ? {
              actual: k.conversao,
              target: cardGoals.conversion,
              label: pct(cardGoals.conversion),
              unit: "pp",
            }
          : undefined
      }
      compact
      tight
      className={firstRowOperationalCardClass}
    />
  );
  const occupancyCards =
    active === "comercial" || active === "comercial-operacional"
      ? ["Ocupação do mês atual", "Ocupação do mês seguinte", "Ocupação do mês +2"].map(
          (label, index) => {
            const occupancyMonth = new Date(
              Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + index, 1),
            )
              .toISOString()
              .slice(0, 7);
            const monthName = new Date(`${occupancyMonth}-01T00:00:00Z`)
              .toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" })
              .replace(/^./, (c) => c.toUpperCase());
            const month = occCards?.months.find((item) => item.month === occupancyMonth);
            // Mesmo mês do ano anterior (os cards carregam 13 meses para trás).
            const yearAgoMonthKey = new Date(
              Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth() + index, 1),
            )
              .toISOString()
              .slice(0, 7);
            const yearAgoMonth = occCards?.months.find((item) => item.month === yearAgoMonthKey);
            const occupancyRate = month?.rate;
            const occupancyVariation =
              month && yearAgoMonth ? (month.rate - yearAgoMonth.rate) * 100 : undefined;
            const occupancyTarget = data?.goals.find(
              (g) => g.seller_name === OCCUPANCY_GOAL && g.month === occupancyMonth,
            )?.discount_goal;
            return (
              <KpiCard
                key={label}
                icon={CarFront}
                label={`${label} (${monthName})`}
                value={occupancyRate === undefined ? "—" : pct(occupancyRate)}
                hint={
                  occupancyVariation === undefined
                    ? undefined
                    : comparisonPp(occupancyVariation, "ano anterior")
                }
                compact
                aligned
                help={
                  "Percentual de ocupação da frota prevista para o mês, comparado com o mesmo mês do ano anterior.\nA meta vem da aba Metas."
                }
                calc={
                  occupancyRate === undefined
                    ? undefined
                    : `Ocupação de ${occupancyMonth.split("-").reverse().join("/")}: ${pct(occupancyRate)}${occupancyTarget ? ` (meta ${pct(occupancyTarget)})` : ""}`
                }
                goal={
                  occupancyRate === undefined || !data
                    ? undefined
                    : {
                        actual: occupancyRate,
                        target: occupancyTarget,
                        label: pct(occupancyTarget ?? 0),
                        unit: "pp",
                      }
                }
                className={occupancyCardClass}
              />
            );
          },
        )
      : null;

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
  const previousYearKpis = new Map(
    (view?.monthlyKpisPreviousYear ?? []).map((month) => [month.monthKey, month]),
  );
  const monthlyKpis = (view?.monthlyKpis ?? [])
    .filter((month) => selectedMonths.has(month.monthKey))
    .map((month) => {
      const [year, monthNumber] = month.monthKey.split("-");
      const previous = previousYearKpis.get(`${Number(year) - 1}-${monthNumber}`);
      return {
        ...month,
        yearAgoConversion: previous?.conversao,
        yearAgoRevenue: previous?.faturamento,
        yearAgoReservations: previous?.reservas,
        yearAgoTicket: previous?.ticket,
        yearAgoDiscount: previous?.descontoPct,
      };
    });

  const Th = (props: { k: SortKey; label: string; left?: boolean; className?: string }) => (
    <SortHeader {...props} help={COLUMN_HELP[props.label] ?? ""} sort={sort} onSort={setSort} />
  );

  return (
    <div className="flex min-h-screen flex-col bg-background lg:flex-row">
      <main className="min-w-0 flex-1 overflow-x-hidden">
        <header
          className="flex flex-wrap items-end justify-between gap-4 border-b border-border px-4 py-4 sm:px-6 sm:py-5"
          style={{ background: "var(--gradient-brand)" }}
        >
          <div>
            <h1 className="text-xl font-semibold text-foreground">{title}</h1>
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

        <div className="space-y-6 p-4 sm:p-6">
          {
            <div className="flex gap-2 border-b border-border pb-2">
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

          {showGoals ? (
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
            <>
              <SectionHeading
                title="Resultado do período"
                hint="Faturamento, ticket e desconto comparados com a meta do mês."
              />
              <section className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
                <div className="space-y-4">
                  {revenueCard}
                  <GoalChart
                    title="Receita provisionada"
                    subtitle="Alcançado vs. meta"
                    data={goalRows}
                    h={chartH}
                    a="faturamento"
                    b="revenueGoal"
                    fmt={brl}
                    expandable
                    showAttainment
                  />
                </div>
                <div className="space-y-4">
                  {ticketCard}
                  <GoalChart
                    title="Ticket médio"
                    subtitle="Alcançado vs. meta"
                    data={goalRows}
                    h={chartH}
                    a="ticket"
                    b="ticketGoal"
                    fmt={brl}
                    expandable
                    deltaMode="higher"
                  />
                </div>
                <div className="space-y-4">
                  {discountCard}
                  <GoalChart
                    title="Desconto médio (%)"
                    subtitle="Alcançado vs. limite"
                    data={goalRows}
                    h={chartH}
                    a="descontoPct"
                    b="discountGoal"
                    bLabel="Limite"
                    fmt={pct}
                    expandable
                    deltaMode="lower"
                  />
                </div>
              </section>
              {occupancyCards ? (
                <>
                  <SectionHeading
                    title="Ocupação da frota"
                    hint="Mês atual e os dois seguintes, contra o mesmo mês do ano passado."
                  />
                  <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    {occupancyCards}
                  </section>
                </>
              ) : null}
              <SectionHeading
                title="Funil e acompanhamento"
                hint="Oportunidades, conversão e tarefas que precisam de atenção da equipe."
              />
              <section className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
                <div className="space-y-4">
                  {opportunityCard}
                  <OpportunitySellerChart
                    data={opportunityRows}
                    height={operationalSellerChartHeight}
                    loading={isLoading && !error}
                    failed={!!error}
                    compare
                    expandable
                  />
                </div>
                <div className="space-y-4">
                  {noTaskCard}
                  <NoTaskBySellerChart
                    data={noTaskRows}
                    loading={!activeOppsData && !error}
                    failed={!!error}
                    height={operationalSellerChartHeight}
                    expandable
                  />
                </div>
                <div className="space-y-4">
                  {conversionCard}
                  <OpportunitySellerChart
                    data={allTimeOpportunityRows}
                    height={operationalSellerChartHeight}
                    loading={isLoading && !error}
                    failed={!!error}
                    expandable
                    onSelect={(key) => {
                      if (key === "__none") setNoSellerOpen(true);
                    }}
                  />
                </div>
                <div className="md:col-span-2 xl:col-span-3">
                  <NoTaskBySellerChart
                    totalLabel="Oportunidades com tarefa em atraso"
                    onTotalClick={() => setOverdueOpen(true)}
                    data={overdueRows}
                    loading={!activeOppsData && !error}
                    failed={!!error}
                    height={operationalSellerChartHeight}
                    expandable
                    title="Oportunidades com tarefas em atraso por vendedor"
                    metric="Com tarefa atrasada"
                    color="var(--destructive)"
                  />
                </div>
              </section>

              {active === "comercial" ? (
                <>
                  <SectionHeading
                    title="Ritmo diário por vendedor"
                    hint="Como cada vendedor evoluiu dia a dia no período escolhido."
                  />
                  <SellerLineChart
                    title="Oportunidades por vendedor por dia"
                    data={view?.dailyOpportunitiesBySeller ?? []}
                    series={view?.dailyOpportunityKeys ?? []}
                    colorOf={sellerColor}
                    loading={isLoading && !error}
                    failed={!!error}
                    expandable
                  />
                  <SellerLineChart
                    title="Valor fechado por vendedor por dia"
                    subtitle="Cada linha representa um vendedor por dia no período selecionado, pela data de criação da reserva."
                    data={view?.dailyRevenueBySeller ?? []}
                    series={view?.dailyRevenueKeys ?? []}
                    colorOf={sellerColor}
                    loading={isLoading && !error}
                    failed={!!error}
                    currency
                    expandable
                  />
                </>
              ) : null}

              {active === "comercial" ? (
                <SectionHeading
                  title="Histórico mensal"
                  hint="Cada mês do período ao lado do mesmo mês do ano anterior."
                />
              ) : null}
              {active === "comercial" ? (
                <MonthlySwitcher
                  options={[
                    {
                      label: "Ocupação",
                      chart: (
                        <MonthlyBarChart
                          title="Taxa de ocupação mensal"
                          formula="Dias de aluguel dos veículos ÷ dias de frota disponíveis no mês"
                          data={occupancyComparisons}
                          dataKey="rate"
                          valueName="Ocupação"
                          formatter={pct}
                          comparisonKey="yearAgoRate"
                        />
                      ),
                    },
                    {
                      label: "Conversão",
                      chart: (
                        <MonthlyBarChart
                          title="Taxa de conversão mensal"
                          formula="Reservas ÷ oportunidades do mês"
                          data={monthlyKpis}
                          dataKey="conversao"
                          valueName="Conversão"
                          formatter={pct}
                          comparisonKey="yearAgoConversion"
                        />
                      ),
                    },
                    {
                      label: "Faturamento",
                      chart: (
                        <MonthlyBarChart
                          title="Faturamento mensal"
                          formula="Soma do rack rate das reservas do mês"
                          data={monthlyKpis}
                          dataKey="faturamento"
                          valueName="Faturamento"
                          formatter={brl}
                          currencyAxis
                          comparisonKey="yearAgoRevenue"
                        />
                      ),
                    },
                    {
                      label: "Reservas",
                      chart: (
                        <MonthlyBarChart
                          title="Reservas mensais"
                          formula="Reservas confirmadas criadas no mês"
                          data={monthlyKpis}
                          dataKey="reservas"
                          valueName="Reservas"
                          formatter={(value) => value.toLocaleString("pt-BR")}
                          integerAxis
                          comparisonKey="yearAgoReservations"
                        />
                      ),
                    },
                    {
                      label: "Ticket médio",
                      chart: (
                        <MonthlyBarChart
                          title="Ticket médio mensal"
                          formula="Faturamento ÷ reservas do mês"
                          data={monthlyKpis}
                          dataKey="ticket"
                          valueName="Ticket médio"
                          formatter={brl}
                          currencyAxis
                          comparisonKey="yearAgoTicket"
                        />
                      ),
                    },
                    {
                      label: "Desconto médio",
                      chart: (
                        <MonthlyBarChart
                          title="Desconto médio mensal"
                          formula="Desconto ÷ (valor cobrado + desconto) do mês"
                          data={monthlyKpis}
                          dataKey="descontoPct"
                          valueName="Desconto médio"
                          formatter={pct}
                          percentageAxis
                          comparisonKey="yearAgoDiscount"
                          lowerIsBetter
                        />
                      ),
                    },
                  ]}
                />
              ) : null}

              {active === "comercial" ? (
                <MonthlyBarChart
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
              ) : null}

              {view?.revenueBreakdown ? (
                <RevenueBreakdownChart data={view.revenueBreakdown} />
              ) : null}

              <SectionHeading
                title="Equipe"
                hint="Números de cada vendedor no período. Clique no título da coluna para ordenar."
              />
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm font-semibold text-foreground">
                        Detalhamento por vendedor
                      </h2>
                      {tableRows.length ? (
                        <InfoPopover
                          icon={Calculator}
                          ariaLabel="Cálculo do detalhamento por vendedor com os dados do período"
                          text={detailCalc}
                        />
                      ) : null}
                      <InfoPopover
                        icon={CircleHelp}
                        ariaLabel="O que é o detalhamento por vendedor"
                        text={
                          'Resumo de tarefas, reservas e valor fechado de cada vendedor no período.\nCada coluna tem o seu próprio "?". Clique no título da coluna para ordenar.'
                        }
                      />
                    </div>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                    <Input
                      placeholder="Buscar vendedor"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="h-9 w-56 pl-8"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1000px] text-sm">
                    <thead className="bg-secondary/60 text-xs text-muted-foreground">
                      <tr>
                        <Th k="name" label="Vendedor" left className="pl-5" />
                        <Th k="oportunidades" label="Oportunidades" />
                        <Th k="tasksTotal" label="Tarefas totais" />
                        <Th k="overdue" label="Atrasadas" />
                        <Th k="done" label="Concluídas" />
                        <Th k="noTask" label="Sem tarefa" />
                        <Th k="reservas" label="Reservas" />
                        <Th k="conversao" label="Conversão" />
                        <Th k="ticket" label="Ticket médio" />
                        <Th k="faturamento" label="Valor fechado" className="pr-5" />
                      </tr>
                    </thead>
                    <tbody>
                      {tableRows.map((r) => (
                        <tr key={r.key} className="border-t border-border/60">
                          <td className="py-3 pl-5 pr-3 font-medium text-foreground">{r.name}</td>
                          <td className="px-3 py-3 text-right">
                            {r.oportunidades.toLocaleString("pt-BR")}
                          </td>
                          <td className="px-3 py-3 text-right">{r.tasksTotal}</td>
                          <td className="px-3 py-3 text-right">{r.overdue}</td>
                          <td className="px-3 py-3 text-right">{r.done}</td>
                          <td className="px-3 py-3 text-right">{r.noTask}</td>
                          <td className="px-3 py-3 text-right">{r.reservas}</td>
                          <td className="px-3 py-3 text-right">
                            {r.key === "venda_direta" ? "—" : pct(r.conversao)}
                          </td>
                          <td className="px-3 py-3 text-right">{brl(r.ticket)}</td>
                          <td className="py-3 pl-3 pr-5 text-right font-medium text-foreground">
                            {brl(r.faturamento)}
                          </td>
                        </tr>
                      ))}
                      {!tableRows.length ? (
                        <tr>
                          <td colSpan={10} className="px-5 py-10 text-center text-muted-foreground">
                            {error ? FALHOU : isLoading ? "Carregando…" : "Nenhum dado no período."}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </Card>
              {active === "comercial-operacional" && view ? (
                <SectionHeading
                  title="Comissão"
                  hint="Simulação da remuneração variável de cada vendedor no período."
                />
              ) : null}
              {active === "comercial-operacional" && view ? (
                <CommissionModule
                  sellers={view.sellers.filter((x) => x.revenueGoal > 0 || x.faturamento > 0)}
                  teamSold={k?.faturamento ?? 0}
                  teamGoal={cardGoals.revenue}
                />
              ) : null}
            </>
          )}
        </div>
      </main>
      <Dialog open={noSellerOpen} onOpenChange={setNoSellerOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Oportunidades sem vendedor ({noSellerOpportunities.length.toLocaleString("pt-BR")})
            </DialogTitle>
          </DialogHeader>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-2 text-left">Criado em</th>
                <th className="py-2 text-left">Contato</th>
                <th className="py-2 text-left">Etapa</th>
              </tr>
            </thead>
            <tbody>
              {noSellerOpportunities.slice(0, 500).map((o, i) => (
                <tr key={o.opportunity_id + i} className="border-t border-border">
                  <td className="py-2">{new Date(o.created_at).toLocaleDateString("pt-BR")}</td>
                  <td className="py-2 text-foreground">{o.name ?? "—"}</td>
                  <td className="py-2">{o.stage_name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {noSellerOpportunities.length > 500 ? (
            <p className="text-xs text-muted-foreground">Mostrando as 500 mais recentes.</p>
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={noTaskOpen} onOpenChange={setNoTaskOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Oportunidades sem tarefa ({noTaskList.length})</DialogTitle>
          </DialogHeader>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-2 text-left">Criado em</th>
                <th className="py-2 text-left">Contato</th>
                <th className="py-2 text-left">Etapa</th>
                <th className="py-2 text-left">Responsável</th>
              </tr>
            </thead>
            <tbody>
              {noTaskList.slice(0, 500).map((l, i) => (
                <tr key={(l.lead_id ?? "") + i} className="border-t border-border">
                  <td className="py-2">{new Date(l.created_at).toLocaleDateString("pt-BR")}</td>
                  <td className="py-2 text-foreground">{l.name ?? "—"}</td>
                  <td className="py-2">{l.stage_name ?? "—"}</td>
                  <td className="py-2">{l.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {noTaskList.length > 500 ? (
            <p className="text-xs text-muted-foreground">Mostrando os 500 mais recentes.</p>
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={overdueOpen} onOpenChange={setOverdueOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Oportunidades com tarefa em atraso ({overdueTotal})</DialogTitle>
          </DialogHeader>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-2 text-left">Criado em</th>
                <th className="py-2 text-left">Contato</th>
                <th className="py-2 text-left">Etapa</th>
                <th className="py-2 text-left">Responsável</th>
                <th className="py-2 text-right">Atrasadas</th>
              </tr>
            </thead>
            <tbody>
              {overdueList.slice(0, 500).map((l, i) => (
                <tr key={(l.lead_id ?? "") + i} className="border-t border-border">
                  <td className="py-2">{new Date(l.created_at).toLocaleDateString("pt-BR")}</td>
                  <td className="py-2 text-foreground">{l.name ?? "—"}</td>
                  <td className="py-2">{l.stage_name ?? "—"}</td>
                  <td className="py-2">{l.owner}</td>
                  <td className="py-2 text-right">{l.overdueTasks}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {overdueList.length > 500 ? (
            <p className="text-xs text-muted-foreground">Mostrando os 500 mais recentes.</p>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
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
}: {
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
      title={title}
      calc={calc ?? autoCalc}
      expandable
      render={(expanded) => (
        <div className="mt-4 w-full" style={{ height: expanded ? "70vh" : 284, minHeight: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              maxBarSize={112}
              margin={{ top: 22, right: 24, left: 0, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis
                dataKey={dataKey === "rate" ? "label" : "mes"}
                interval={0}
                minTickGap={8}
                {...axis}
              />
              <YAxis
                {...axis}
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
                      if (!row || !Number.isFinite(prev) || !(prev > 0) || !Number.isFinite(curr))
                        return null;
                      const variation = chartChange(curr, prev);
                      const good = lowerIsBetter ? variation <= 0 : variation >= 0;
                      return (
                        <text
                          x={Number(props.x) + Number(props.width) / 2}
                          y={Number(props.y) - 6}
                          textAnchor="middle"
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
          </ResponsiveContainer>
        </div>
      )}
    />
  );
}

/** Rótulo ao lado da barra, com a mesma fonte e cor do gráfico de Receita provisionada. */
const barSideLabel =
  (texts: string[]) =>
  (props: {
    x?: number | string | undefined;
    y?: number | string | undefined;
    width?: number | string | undefined;
    height?: number | string | undefined;
    index?: number | undefined;
  }) => {
    const text = texts[props.index ?? -1];
    if (!text) return null;
    return (
      <text
        x={Number(props.x) + Number(props.width) + 6}
        y={Number(props.y) + Number(props.height) / 2}
        dominantBaseline="central"
        fontSize={11}
        fontWeight={600}
        fill="currentColor"
        className="text-foreground"
      >
        {text}
      </text>
    );
  };

function OpportunitySellerChart({
  data,
  height,
  loading,
  failed = false,
  compare = false,
  expandable = true,
  onSelect,
}: {
  data: (Pick<SellerRow, "name" | "oportunidades" | "reservas"> & { selectKey?: string })[];
  /** Clique numa barra abre o detalhamento (nome do vendedor, "__all" ou "__none"). */
  onSelect?: ((key: string) => void) | undefined;
  height: number;
  loading: boolean;
  failed?: boolean;
  compare?: boolean;
  expandable?: boolean;
}) {
  const totalOpps = data.reduce((sum, row) => sum + row.oportunidades, 0);
  const chartData = data.map((row) => ({
    ...row,
    sharePct: totalOpps ? pct(row.oportunidades / totalOpps) : "—",
    reservasPct:
      row.oportunidades && row.selectKey !== "__none" ? pct(row.reservas / row.oportunidades) : "—",
  }));
  const calcLines = data.map((row) =>
    compare
      ? `${row.name}: ${row.reservas.toLocaleString("pt-BR")} reservas ÷ ${row.oportunidades.toLocaleString("pt-BR")} oportunidades = ${row.oportunidades ? pct(row.reservas / row.oportunidades) : "—"}`
      : `${row.name}: ${row.oportunidades.toLocaleString("pt-BR")} ÷ ${totalOpps.toLocaleString("pt-BR")} = ${totalOpps ? pct(row.oportunidades / totalOpps) : "—"} do total`,
  );
  return (
    <ExpandableChartPanel
      calc={calcLines.length ? calcLines.join("\n") : undefined}
      title={compare ? "Oportunidades vs. reservas por vendedor" : "Oportunidades por vendedor"}
      subtitle={
        compare
          ? "Oportunidades e conversão em reservas por vendedor."
          : "Leads ativos na base (sem ganhos e perdidos), sem filtro de datas."
      }
      expandable={expandable}
      render={(expanded) =>
        data.length ? (
          <div className="mt-4 w-full" style={{ height: expanded ? "70vh" : height, minHeight: 0 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 10, right: 56, left: 0, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis type="number" {...axis} allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={sellerAxisWidth(data)}
                  tickFormatter={axisName}
                  {...axis}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  content={({ active, payload }) => {
                    const row = active
                      ? (payload?.[0]?.payload as (typeof chartData)[number] | undefined)
                      : undefined;
                    if (!row) return null;
                    return (
                      <div style={tooltipStyle} className="px-3 py-2 text-sm">
                        <div className="font-medium">{row.name}</div>
                        <div>Oportunidades: {row.oportunidades.toLocaleString("pt-BR")}</div>
                        <div>% do total de oportunidades: {row.sharePct}</div>
                        {compare ? (
                          <div>Reservas concluídas: {row.reservas.toLocaleString("pt-BR")}</div>
                        ) : null}
                        {compare ? <div>Taxa de conversão: {row.reservasPct}</div> : null}
                      </div>
                    );
                  }}
                />
                <Bar
                  isAnimationActive={false}
                  dataKey="oportunidades"
                  name="Oportunidades"
                  fill={CHART_PRIMARY}
                  radius={[0, 4, 4, 0]}
                  {...(onSelect
                    ? {
                        cursor: "pointer",
                        onClick: (entry: { payload?: { name: string; selectKey?: string } }) =>
                          entry.payload && onSelect(entry.payload.selectKey ?? entry.payload.name),
                      }
                    : {})}
                >
                  <LabelList
                    dataKey="sharePct"
                    content={barSideLabel(chartData.map((r) => r.sharePct))}
                  />
                </Bar>
                {compare ? (
                  <Bar
                    isAnimationActive={false}
                    dataKey="reservas"
                    name="Reservas concluídas"
                    fill={CHART_SECONDARY}
                    radius={[0, 4, 4, 0]}
                    {...(onSelect
                      ? {
                          cursor: "pointer",
                          onClick: (entry: { payload?: { name: string; selectKey?: string } }) =>
                            entry.payload &&
                            onSelect(entry.payload.selectKey ?? entry.payload.name),
                        }
                      : {})}
                  >
                    <LabelList
                      dataKey="reservasPct"
                      content={barSideLabel(chartData.map((r) => r.reservasPct))}
                    />
                  </Bar>
                ) : null}
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div
            className="mt-4 flex items-center justify-center text-sm text-muted-foreground"
            style={{ height: expanded ? "70vh" : height }}
          >
            {failed ? FALHOU : loading ? "Carregando..." : "Nenhuma oportunidade no período."}
          </div>
        )
      }
    />
  );
}

function NoTaskBySellerChart({
  data,
  height,
  expandable = true,
  title = "Oportunidades sem tarefas por vendedor",
  metric = "Sem tarefas",
  color = CHART_PRIMARY,
  loading = false,
  failed = false,
  totalLabel,
  onTotalClick,
}: {
  totalLabel?: string;
  onTotalClick?: () => void;
  data: Pick<SellerRow, "name" | "noTask">[];
  height: number;
  expandable?: boolean;
  title?: string;
  metric?: string;
  color?: string;
  loading?: boolean;
  failed?: boolean;
}) {
  const total = data.reduce((sum, row) => sum + row.noTask, 0);
  const chartData = data.map((row) => ({
    ...row,
    sharePct: total ? pct(row.noTask / total) : "—",
  }));
  const calcLines = data.map(
    (row) =>
      `${row.name}: ${row.noTask.toLocaleString("pt-BR")} ÷ ${total.toLocaleString("pt-BR")} = ${total ? pct(row.noTask / total) : "—"} do total`,
  );
  return (
    <ExpandableChartPanel
      calc={calcLines.length ? calcLines.join("\n") : undefined}
      title={title}
      subtitle="Leads ativos na base (sem ganhos e perdidos), sem filtro de datas."
      expandable={expandable}
      render={(expanded) =>
        data.length ? (
          <>
            {totalLabel ? (
              <button
                type="button"
                onClick={onTotalClick}
                className="mt-3 flex items-baseline gap-3 rounded-lg border border-border/60 px-4 py-2 text-left hover:bg-muted/30"
              >
                <span className="text-3xl font-semibold text-foreground">
                  {total.toLocaleString("pt-BR")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {totalLabel} · soma dos vendedores
                </span>
              </button>
            ) : null}
            <div
              className="mt-4 w-full"
              style={{ height: expanded ? "70vh" : height, minHeight: 0 }}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ top: 10, right: 56, left: 0, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis type="number" {...axis} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={sellerAxisWidth(data)}
                    tickFormatter={axisName}
                    {...axis}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    content={({ active, payload }) => {
                      const row = active
                        ? (payload?.[0]?.payload as (typeof chartData)[number] | undefined)
                        : undefined;
                      if (!row) return null;
                      return (
                        <div style={tooltipStyle} className="px-3 py-2 text-sm">
                          <div className="font-medium">{row.name}</div>
                          <div>
                            {metric}: {row.noTask.toLocaleString("pt-BR")}
                          </div>
                          <div>% do total: {row.sharePct}</div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    isAnimationActive={false}
                    dataKey="noTask"
                    name={metric}
                    fill={color}
                    radius={[0, 4, 4, 0]}
                  >
                    <LabelList
                      dataKey="sharePct"
                      content={barSideLabel(chartData.map((r) => r.sharePct))}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <div
            className="mt-4 flex items-center justify-center text-sm text-muted-foreground"
            style={{ height: expanded ? "70vh" : height }}
          >
            {failed ? FALHOU : loading ? "Carregando..." : "Nenhuma oportunidade encontrada."}
          </div>
        )
      }
    />
  );
}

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
}: {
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
      title={title}
      subtitle={subtitle}
      calc={lineCalc}
      expandable={expandable}
      render={(expanded) =>
        data.length && series.length ? (
          <div className="mt-4 w-full" style={{ height: expanded ? "70vh" : 348, minHeight: 0 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 8, right: 24, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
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

const COLUMN_HELP: Record<string, string> = {
  Vendedor: "Responsável pela oportunidade ou reserva.",
  Oportunidades: "Oportunidades criadas no período para o vendedor.",
  "Tarefas totais": "Total de tarefas das oportunidades do vendedor.",
  Atrasadas:
    'Tarefas criadas no período, de responsabilidade do vendedor, ainda abertas e com prazo (data e hora) vencido. O gráfico "Oportunidades com tarefas em atraso" conta oportunidades abertas com tarefa atrasada, de qualquer período, por isso os números são diferentes.',
  Concluídas: "Tarefas já concluídas.",
  "Sem tarefa": "Oportunidades ativas do vendedor sem nenhuma tarefa.",
  Reservas: "Reservas criadas no período.",
  Conversão: "Reservas ÷ oportunidades.",
  "Ticket médio": "Valor fechado ÷ reservas.",
  "Valor fechado": "Soma do rack rate das reservas do período.",
};

function ExpandableChartPanel({
  title,
  subtitle,
  calc,
  expandable = true,
  render,
}: {
  title: string;
  subtitle?: string;
  /** Conta feita com os dados reais do período, aberta pelo botão de calculadora. */
  calc?: string | undefined;
  expandable?: boolean;
  render: (expanded: boolean) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-h-7">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-foreground">{title}</h2>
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

/** Nome curto para o eixo: só o primeiro nome quando o nome é longo (o tooltip mostra o nome completo). */
const axisName = (name: string) => (name.length > 12 ? (name.split(" ")[0] ?? name) : name);

function sellerAxisWidth(data: Pick<SellerRow, "name">[], maxWidth = 130) {
  const longestName = data.reduce((length, row) => Math.max(length, axisName(row.name).length), 0);
  return Math.min(maxWidth, Math.max(52, Math.ceil(longestName * 6.5 + 14)));
}

function GoalChart({
  title,
  subtitle,
  data,
  h,
  a,
  b,
  bLabel = "Meta",
  fmt,
  expandable = true,
  showAttainment = false,
  deltaMode,
}: {
  title: string;
  subtitle: string;
  data: SellerRow[];
  h: number;
  a: keyof SellerRow;
  b?: keyof SellerRow;
  bLabel?: string;
  fmt: (v: number) => string;
  expandable?: boolean;
  /** Mostra, ao lado da barra de cada vendedor, o % de atingimento (alcançado ÷ meta). */
  showAttainment?: boolean;
  /** Mostra a diferença (alcançado − meta) ao lado da barra, colorida: "higher" = maior é melhor; "lower" = menor é melhor. */
  deltaMode?: "higher" | "lower";
}) {
  const showLabel = showAttainment || !!deltaMode;
  // Metas que já são percentuais: diferença em pontos percentuais.
  const fmtDelta = (actual: number, target: number) =>
    a === "descontoPct"
      ? formatPp(goalDeltaPp(actual, target) ?? 0)
      : `${actual - target > 0 ? "+" : ""}${fmt(actual - target)}`;
  const calcLines = b
    ? data
        .filter((row) => Number(row[a]) || Number(row[b]))
        .map((row) => {
          const actual = Number(row[a]);
          const target = Number(row[b]);
          const detail = showAttainment
            ? target > 0
              ? ` ÷ ${bLabel.toLowerCase()} ${fmt(target)} = ${pct(actual / target)}`
              : ` (sem ${bLabel.toLowerCase()})`
            : target > 0
              ? ` vs. ${bLabel.toLowerCase()} ${fmt(target)} → ${fmtDelta(actual, target)}`
              : ` (sem ${bLabel.toLowerCase()})`;
          return `${row.name}: ${fmt(actual)}${detail}`;
        })
    : [];
  return (
    <ExpandableChartPanel
      title={title}
      subtitle={subtitle}
      calc={calcLines.length ? calcLines.join("\n") : undefined}
      expandable={expandable}
      render={(expanded) => (
        <div className="mt-4 w-full" style={{ height: expanded ? "70vh" : h, minHeight: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{
                top: 10,
                right: deltaMode ? 76 : showAttainment ? 56 : 24,
                left: 0,
                bottom: 8,
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis
                type="number"
                {...axis}
                tickFormatter={(value: number) => {
                  return a === "descontoPct" ? pct(value) : usdAxis(value);
                }}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={sellerAxisWidth(data)}
                tickFormatter={axisName}
                {...axis}
              />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => fmt(v)} />
              <Legend {...legendProps} />
              <Bar
                isAnimationActive={false}
                dataKey={a}
                name="Alcançado"
                fill={CHART_PRIMARY}
                radius={[0, 4, 4, 0]}
              >
                {showLabel && b ? (
                  <LabelList
                    dataKey={a}
                    content={(props) => {
                      const row = data[props.index ?? -1];
                      const goal = row ? Number(row[b]) : 0;
                      if (!row || !(goal > 0)) return null;
                      const value = (Number(row[a]) / goal) * 100;
                      let text = `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
                      let color: string | undefined;
                      if (deltaMode) {
                        const delta = Number(row[a]) - goal;
                        text = fmtDelta(Number(row[a]), goal);
                        if (deltaMode === "higher")
                          color =
                            value >= 100
                              ? CHART_PRIMARY
                              : value < 50
                                ? "var(--destructive)"
                                : "var(--warning)";
                        else color = delta <= 0 ? CHART_PRIMARY : "var(--destructive)";
                      }
                      return (
                        <text
                          x={Number(props.x) + Number(props.width) + 6}
                          y={Number(props.y) + Number(props.height) / 2}
                          dominantBaseline="central"
                          fontSize={11}
                          fontWeight={600}
                          fill={color ?? "currentColor"}
                          className={color ? undefined : "text-foreground"}
                        >
                          {text}
                        </text>
                      );
                    }}
                  />
                ) : null}
              </Bar>
              {b ? (
                <Bar
                  isAnimationActive={false}
                  dataKey={b}
                  name={bLabel}
                  fill={CHART_SECONDARY}
                  radius={[0, 4, 4, 0]}
                />
              ) : null}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    />
  );
}

function RevenueBreakdownChart({
  data,
}: {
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
      title="Faturamento mensal por componente (Time Comercial)"
      subtitle="Últimos 13 meses: Rack Rate, Taxas Diversas e Cobranças Adicionais"
      expandable
      render={(expanded) => (
        <div className="mt-4 w-full" style={{ height: expanded ? "70vh" : 348, minHeight: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 24, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis
                dataKey="dia"
                interval={0}
                minTickGap={8}
                {...axis}
                angle={-45}
                textAnchor="end"
                height={80}
              />
              <YAxis {...axis} tickFormatter={usdAxis} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => brl(value)} />
              <Legend {...legendProps} />
              <Bar
                isAnimationActive={false}
                dataKey="rackRate"
                name="Rack Rate"
                fill={CHART_PRIMARY}
                stackId="a"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                isAnimationActive={false}
                dataKey="miscellaneousPrice"
                name="Taxas Diversas"
                fill={CHART_SECONDARY}
                stackId="a"
              />
              <Bar
                isAnimationActive={false}
                dataKey="additionalChargesPrice"
                name="Cobranças Adicionais"
                fill="var(--chart-3)"
                stackId="a"
                radius={[0, 0, 4, 4]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    />
  );
}

function useUsdBrl() {
  return useQuery({
    queryKey: ["usd-brl"],
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL");
      if (!res.ok) throw new Error("cotação indisponível");
      const json = await res.json();
      const bid = Number(json?.USDBRL?.bid);
      if (!Number.isFinite(bid) || bid <= 0) throw new Error("cotação inválida");
      return bid;
    },
  });
}

function CommissionModule({
  sellers,
  teamSold,
  teamGoal,
}: {
  sellers: { name: string; faturamento: number; revenueGoal: number }[];
  teamSold: number;
  teamGoal: number;
}) {
  const teamAtt = teamGoal > 0 ? teamSold / teamGoal : 0;
  const { data: usdBrl } = useUsdBrl();
  const brlReais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const hit = teamAtt >= 1;
  const pctBR = (v: number) =>
    `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  return (
    <Card className="overflow-hidden p-5">
      <div className="flex items-center gap-1.5">
        <h2 className="text-sm font-semibold text-foreground">Simulador de remuneração variável</h2>
        <InfoPopover
          icon={CircleHelp}
          ariaLabel="O que é o simulador de remuneração variável"
          text={
            "Estimativa da comissão de cada atendente, calculada sobre o valor vendido individual no período selecionado.\nA faixa depende do atingimento da meta individual; o gatilho de 1,75% só é liberado quando a meta geral da equipe é atingida.\nO valor em reais usa a cotação atual do dólar."
          }
        />
        <InfoPopover
          icon={Calculator}
          ariaLabel="Níveis de comissão"
          text={
            "Níveis de comissão sobre o valor vendido:\n• Abaixo de 75% da meta: 1,25%\n• 75% da meta: 1,25%\n• 85% da meta: 1,40%\n• 100% da meta: 1,55%\n• 100% da meta + meta geral atingida: 1,75%\nComissão = valor vendido × percentual da faixa."
          }
        />
      </div>
      <div className={`mt-4 rounded-md p-4 ${hit ? "bg-accent/10" : "bg-secondary/40"}`}>
        <p className="text-xs text-muted-foreground">Meta geral da equipe</p>
        <p className="text-base font-semibold text-foreground">
          {teamGoal > 0
            ? `${brl(teamSold)} de ${brl(teamGoal)} (${pct(teamAtt)})`
            : "Sem metas individuais no período"}
        </p>
        <p className="text-xs text-muted-foreground">
          {hit
            ? "Meta geral atingida: gatilho de 1,75% liberado para quem bateu 100% da meta individual."
            : `Faltam ${brl(Math.max(0, teamGoal - teamSold))} para liberar o gatilho de 1,75%.`}
        </p>
      </div>
      <div className="mt-4 space-y-3 md:hidden">
        {sellers.map((s) => {
          const c = commissionFor(s.faturamento, s.revenueGoal, teamAtt);
          const tone =
            c.attainment < 0.75
              ? "text-destructive"
              : c.attainment < 0.9
                ? "text-warning"
                : "text-success";
          return (
            <div key={s.name} className="rounded-md border border-border p-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <span className="font-semibold text-foreground">{s.name}</span>
                <div className="text-right font-semibold text-accent">
                  <div>{brl(c.commission)}</div>
                  <div className="text-xs font-normal text-muted-foreground">
                    {usdBrl ? brlReais(c.commission * usdBrl) : "cotação indisponível"}
                  </div>
                </div>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Vendido: {brl(s.faturamento)}</p>
              {s.revenueGoal > 0 ? (
                <div className="mt-2 flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full bg-accent"
                      style={{ width: `${Math.min(100, c.attainment * 100)}%` }}
                    />
                  </div>
                  <span className="text-xs tabular-nums">{pct(c.attainment)}</span>
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">Sem meta</p>
              )}
              <p className={`mt-2 text-xs font-medium ${tone}`}>{c.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {s.revenueGoal <= 0
                  ? "Cadastre a meta individual"
                  : c.next
                    ? `Faltam ${brl(c.next.missing)} em vendas para atingir ${Math.round(c.next.pct * 100)}% e subir para ${pctBR(c.next.rate)}`
                    : hit
                      ? "Nível máximo atingido"
                      : "Falta a meta geral para liberar 1,75%"}
              </p>
            </div>
          );
        })}
        {!sellers.length ? (
          <p className="py-6 text-center text-muted-foreground">Nenhum atendente no período.</p>
        ) : null}
      </div>
      <div className="mt-4 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[960px] text-sm [&_td]:px-3 [&_th]:px-3 [&_td]:align-middle">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-2 text-left whitespace-nowrap">Atendente</th>
              <th className="py-2 text-right whitespace-nowrap">Valor vendido</th>
              <th className="py-2 text-left">Atingimento</th>
              <th className="py-2 text-left">Faixa atual</th>
              <th className="py-2 text-right">
                Comissão estimada (USD / BRL
                {usdBrl ? ` · US$1 = R$${usdBrl.toFixed(2).replace(".", ",")}` : ""})
              </th>
              <th className="py-2 text-left">Próximo nível</th>
            </tr>
          </thead>
          <tbody>
            {sellers.map((s) => {
              const c = commissionFor(s.faturamento, s.revenueGoal, teamAtt);
              return (
                <tr key={s.name} className="border-t border-border">
                  <td className="py-3 text-foreground">{s.name}</td>
                  <td className="py-3 text-right whitespace-nowrap">{brl(s.faturamento)}</td>
                  <td className="py-3 min-w-[190px]">
                    {s.revenueGoal > 0 ? (
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full bg-accent"
                            style={{ width: `${Math.min(100, c.attainment * 100)}%` }}
                          />
                        </div>
                        <span className="w-12 shrink-0 text-right text-xs tabular-nums">
                          {pct(c.attainment)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">Sem meta</span>
                    )}
                  </td>
                  <td
                    className={`py-3 text-xs min-w-[180px] font-medium ${c.attainment < 0.75 ? "text-destructive" : c.attainment < 0.9 ? "text-warning" : "text-success"}`}
                  >
                    {c.label}
                  </td>
                  <td className="py-3 text-right font-semibold text-accent whitespace-nowrap">
                    <div>{brl(c.commission)}</div>
                    <div className="text-xs font-normal text-muted-foreground">
                      {usdBrl ? brlReais(c.commission * usdBrl) : "cotação indisponível"}
                    </div>
                  </td>
                  <td className="py-3 text-xs text-muted-foreground min-w-[240px]">
                    {s.revenueGoal <= 0
                      ? "Cadastre a meta individual"
                      : c.next
                        ? `Faltam ${brl(c.next.missing)} em vendas para atingir ${Math.round(c.next.pct * 100)}% e subir para ${pctBR(c.next.rate)}`
                        : hit
                          ? "Nível máximo atingido"
                          : "Falta a meta geral para liberar 1,75%"}
                  </td>
                </tr>
              );
            })}
            {!sellers.length ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-muted-foreground">
                  Nenhum atendente no período.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
