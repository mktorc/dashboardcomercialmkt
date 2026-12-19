import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarCheck, CalendarX, Maximize2, Minimize2, X } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PeriodoPicker } from "@/components/PeriodoPicker";
import { Input } from "@/components/ui/input";
import { PushToggle } from "@/components/reservas/PushToggle";
import { ManualSyncButton } from "@/components/ManualSyncButton";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";
import { brl } from "@/lib/analytics";
import { useLiveUpdates } from "@/lib/live-updates";

const axis = { stroke: "oklch(0.74 0.03 150)", fontSize: 12 };
const tooltipStyle = {
  background: "oklch(0.22 0.03 155)",
  border: "1px solid oklch(0.34 0.045 155)",
  borderRadius: 12,
  color: "#fff",
};

type Change = { reservation_id: string; changed_at: string };
type ReservationInfo = {
  reservation_id: string;
  car_category: string | null;
  total_amount: number | string | null;
  seller_name: string | null;
  created_at: string;
  status: string | null;
};

const RESPONSAVEIS_ONBOARDING = ["Vinicius", "Lizie"] as const;
type Onboarding = { reservation_id: string; realizado: boolean; responsavel: string | null };

// A tabela reservation_onboarding não está nos tipos gerados do Supabase.
const onboardingTable = () =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (supabase as unknown as { from: (t: string) => any }).from("reservation_onboarding");

const STATUS_LABELS: Record<string, string> = {
  pending: "Pendente",
  confirmed: "Confirmada (open)",
  cancelled: "Cancelada",
};
const statusLabel = (status: string | null | undefined) =>
  status ? (STATUS_LABELS[status] ?? status) : "—";

/** Dia local (YYYY-MM-DD) de um instante. */
const TZ = "America/Sao_Paulo";
const localDay = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ });
const ymd = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: TZ });
const br = (day: string) => day.split("-").reverse().join("/");

/** Reservas que passaram de pending para confirmed (open no HQ) entre `from` e `to` (dias locais). */
async function fetchPendingToOpen(from: string, to: string) {
  const start = new Date(`${from}T00:00:00`).toISOString();
  const end = new Date(`${to}T23:59:59.999`).toISOString();
  const history = await fetchAll((a, b) =>
    supabase
      .from("reservation_status_history")
      .select("reservation_id, changed_at")
      // from_status nulo = reserva que o sync já viu confirmada (pending durou menos que o intervalo);
      // antes de 04/11 os nulos são a carga inicial do histórico, não confirmações.
      .or("from_status.eq.pending,and(from_status.is.null,changed_at.gte.2026-11-04)")
      .eq("to_status", "confirmed")
      .gte("changed_at", start)
      .lte("changed_at", end)
      .order("changed_at", { ascending: false })
      .order("id", { ascending: false })
      .range(a, b),
  );
  if (history.error) throw history.error;
  // O histórico pode ter a mesma transição gravada mais de uma vez (sync repetido):
  // conta cada reserva uma vez só, ficando com a mudança mais recente (lista vem desc).
  const seen = new Set<string>();
  const changes = (history.data as Change[]).filter((c) => {
    if (seen.has(c.reservation_id)) return false;
    seen.add(c.reservation_id);
    return true;
  });

  const ids = changes.map((c) => c.reservation_id);
  const info = new Map<string, ReservationInfo>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase
      .from("reservations")
      .select("reservation_id, car_category, total_amount, seller_name, created_at, status")
      .in("reservation_id", ids.slice(i, i + 150));
    if (error) throw error;
    (data as ReservationInfo[]).forEach((r) => info.set(r.reservation_id, r));
  }
  return changes.map((c) => ({ ...c, info: info.get(c.reservation_id) }));
}

type Cancelada = Change & { from_status: string | null; info: ReservationInfo | undefined };

/** Reservas que foram canceladas (to_status = cancelled) entre `from` e `to` (dias locais). */
async function fetchCanceladas(from: string, to: string): Promise<Cancelada[]> {
  const start = new Date(`${from}T00:00:00`).toISOString();
  const end = new Date(`${to}T23:59:59.999`).toISOString();
  const history = await fetchAll((a, b) =>
    supabase
      .from("reservation_status_history")
      .select("reservation_id, changed_at, from_status")
      .eq("to_status", "cancelled")
      .gte("changed_at", start)
      .lte("changed_at", end)
      .order("changed_at", { ascending: false })
      .order("id", { ascending: false })
      .range(a, b),
  );
  if (history.error) throw history.error;
  // Uma linha por reserva (a mais recente), caso tenha sido cancelada mais de uma vez.
  const vistas = new Set<string>();
  const changes = (history.data as (Change & { from_status: string | null })[]).filter((c) =>
    vistas.has(c.reservation_id) ? false : (vistas.add(c.reservation_id), true),
  );
  const ids = changes.map((c) => c.reservation_id);
  const info = new Map<string, ReservationInfo>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase
      .from("reservations")
      .select("reservation_id, car_category, total_amount, seller_name, created_at, status")
      .in("reservation_id", ids.slice(i, i + 150));
    if (error) throw error;
    (data as ReservationInfo[]).forEach((r) => info.set(r.reservation_id, r));
  }
  return changes.map((c) => ({ ...c, info: info.get(c.reservation_id) }));
}

/** Colunas de onboarding: checkbox "realizado" e responsável (só habilitado com onboarding realizado). */
function OnboardingCells({
  reservationId,
  onboarding,
  canEdit,
  className,
}: {
  reservationId: string;
  onboarding: Onboarding | undefined;
  canEdit: boolean;
  className: string;
}) {
  const queryClient = useQueryClient();
  const realizado = onboarding?.realizado ?? false;
  const salvar = useMutation({
    mutationFn: async (next: { realizado: boolean; responsavel: string | null }) => {
      const { error } = await onboardingTable().upsert(
        { reservation_id: reservationId, ...next, updated_at: new Date().toISOString() },
        { onConflict: "reservation_id" },
      );
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["reservas-onboarding"] }),
  });
  return (
    <>
      <td className={className}>
        <input
          type="checkbox"
          aria-label={`Onboarding realizado da reserva ${reservationId}`}
          checked={realizado}
          disabled={!canEdit || salvar.isPending}
          // desmarcar limpa o responsável
          onChange={(e) =>
            salvar.mutate({
              realizado: e.target.checked,
              responsavel: e.target.checked ? (onboarding?.responsavel ?? null) : null,
            })
          }
        />
      </td>
      <td className={className}>
        <select
          aria-label={`Responsável pelo onboarding da reserva ${reservationId}`}
          className="rounded-md border border-input bg-background px-2 py-1 text-sm disabled:opacity-50"
          value={onboarding?.responsavel ?? ""}
          disabled={!canEdit || !realizado || salvar.isPending}
          onChange={(e) => salvar.mutate({ realizado: true, responsavel: e.target.value || null })}
        >
          <option value="">—</option>
          {RESPONSAVEIS_ONBOARDING.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </td>
    </>
  );
}

/** Atualização ao vivo na página pública (dentro do app logado o layout já faz isso). */
function LiveUpdates() {
  useLiveUpdates();
  return null;
}

export function ControleReservas({ showBack = true }: { showBack?: boolean }) {
  const today = new Date();
  const [from, setFrom] = useState(ymd(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(ymd(today));

  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [soSemOnboarding, setSoSemOnboarding] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [showCanceladas, setShowCanceladas] = useState(false);
  const { data: canceladas, isLoading: loadingCanceladas } = useQuery({
    queryKey: ["reservas-canceladas", from, to],
    queryFn: () => fetchCanceladas(from, to),
  });
  const canEditOnboarding = true; // edição pública, como a página
  const { data: onboardingList } = useQuery({
    queryKey: ["reservas-onboarding"],
    queryFn: async () => {
      const res = await fetchAll((a, b) =>
        onboardingTable()
          .select("reservation_id, realizado, responsavel")
          .order("reservation_id")
          .range(a, b),
      );
      if (res.error) throw res.error;
      return res.data as Onboarding[];
    },
  });
  const onboardingById = useMemo(
    () => new Map((onboardingList ?? []).map((o) => [o.reservation_id, o])),
    [onboardingList],
  );
  const {
    data: allChanges,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["reservas-pending-open", from, to],
    queryFn: () => fetchPendingToOpen(from, to),
  });
  // Status atual de cada reserva (pode já ter mudado depois de virar open): filtro e coluna.
  const statusOptions = useMemo(
    () =>
      [
        ...new Set(
          (allChanges ?? []).map((c) => c.info?.status).filter((v): v is string => Boolean(v)),
        ),
      ].sort(),
    [allChanges],
  );
  const data = useMemo(
    () =>
      (allChanges ?? []).filter((c) => statusFilter === "all" || c.info?.status === statusFilter),
    [allChanges, statusFilter],
  );
  const query = search.trim().toLowerCase();
  const tableRows = useMemo(
    () =>
      data.filter(
        (c) =>
          (!query || c.reservation_id.toLowerCase().includes(query)) &&
          (!soSemOnboarding || !onboardingById.get(c.reservation_id)?.realizado),
      ),
    [data, query, soSemOnboarding, onboardingById],
  );

  const daily = useMemo(() => {
    const byDay = new Map<string, number>();
    (data ?? []).forEach((c) =>
      byDay.set(localDay(c.changed_at), (byDay.get(localDay(c.changed_at)) ?? 0) + 1),
    );
    const days: { day: string; label: string; reservas: number }[] = [];
    for (
      let t = Date.parse(`${from}T12:00:00`);
      t <= Date.parse(`${to}T12:00:00`);
      t += 86_400_000
    ) {
      const day = ymd(new Date(t));
      days.push({ day, label: br(day).slice(0, 5), reservas: byDay.get(day) ?? 0 });
    }
    return days;
  }, [data, from, to]);

  const dayList = useMemo(
    () => (selectedDay ? data.filter((c) => localDay(c.changed_at) === selectedDay) : []),
    [data, selectedDay],
  );

  // Onboardings feitos por responsável, entre as reservas listadas (período e filtro de status atuais).
  const onboardingsPorResponsavel = useMemo(() => {
    const counts = new Map<string, number>(RESPONSAVEIS_ONBOARDING.map((r) => [r, 0]));
    const vistas = new Set<string>();
    data.forEach((c) => {
      if (vistas.has(c.reservation_id)) return;
      vistas.add(c.reservation_id);
      const o = onboardingById.get(c.reservation_id);
      if (o?.realizado && o.responsavel)
        counts.set(o.responsavel, (counts.get(o.responsavel) ?? 0) + 1);
    });
    return counts;
  }, [data, onboardingById]);

  const total = data?.length ?? 0;
  const nCanceladas = canceladas?.length ?? 0;
  const valorCanceladas = (canceladas ?? []).reduce(
    (s, c) => s + (Number(c.info?.total_amount) || 0),
    0,
  );

  return (
    <div className="min-h-screen bg-background">
      {showBack ? <LiveUpdates /> : null}
      <header
        className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-4 py-4 sm:px-6"
        style={{ background: "var(--gradient-brand)" }}
      >
        <div className="flex items-center gap-3">
          <img
            src="/logo-orc.png"
            alt="Orlando Rent Car"
            className="size-9 rounded-lg object-cover"
          />
          <div>
            <h1 className="text-lg font-semibold text-foreground">Controle de Reservas</h1>
            <p className="text-sm text-foreground/70">
              Reservas que passaram de pending para open (sinal pago).
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodoPicker
            inicio={from}
            fim={to}
            className="h-9 w-auto min-w-52 !mt-0 bg-card"
            onChange={(i, f) => {
              if (i && f) {
                setFrom(i);
                setTo(f);
              }
            }}
          />
          <PushToggle />
          <ManualSyncButton />
          {showBack ? (
            <Button asChild variant="outline" size="sm">
              <Link to="/app">
                <ArrowLeft className="mr-1 size-4" /> Módulos
              </Link>
            </Button>
          ) : null}
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 p-4 sm:p-6">
        {error ? (
          <Card className="border-destructive/40 p-4 text-sm text-destructive">
            Não foi possível carregar: {(error as Error).message}
          </Card>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <KpiCard
            icon={CalendarCheck}
            label="Pending → Open no período"
            value={isLoading ? "—" : total.toLocaleString("pt-BR")}
            help={"Reservas que passaram de pending para open (sinal pago) no período selecionado."}
            calc={
              isLoading
                ? undefined
                : `${total.toLocaleString("pt-BR")} reservas ÷ ${Math.max(1, daily.length)} dias = ${(total / Math.max(1, daily.length)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia`
            }
            footer={`Média de ${(total / Math.max(1, daily.length)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia`}
          />
          <div
            role="button"
            tabIndex={0}
            aria-expanded={showCanceladas}
            aria-label="Mostrar reservas canceladas no período"
            className="cursor-pointer rounded-xl transition hover:ring-2 hover:ring-destructive/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/60"
            onClick={(e) => {
              // cliques no ícone de ajuda do card não abrem a lista
              // (o balão de ajuda abre em portal, fora do card, mas o clique sobe pela árvore do React)
              const alvo = e.target as HTMLElement;
              if (!e.currentTarget.contains(alvo) || alvo.closest("button")) return;
              setShowCanceladas((v) => !v);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setShowCanceladas((v) => !v);
              }
            }}
          >
            <KpiCard
              icon={CalendarX}
              label="Canceladas no período"
              value={loadingCanceladas ? "—" : nCanceladas.toLocaleString("pt-BR")}
              className="h-full"
              help={
                "Reservas que mudaram para cancelada no período selecionado (pela data em que o cancelamento foi detectado). Clique no card para ver a lista."
              }
              calc={
                loadingCanceladas
                  ? undefined
                  : `${nCanceladas.toLocaleString("pt-BR")} reservas canceladas somando ${brl(valorCanceladas)}`
              }
              footer={
                showCanceladas ? "Clique para fechar a lista" : "Clique para ver as canceladas"
              }
            />
          </div>
        </div>

        {showCanceladas ? (
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <h2 className="text-sm font-semibold text-foreground">
                Reservas canceladas de {br(from)} a {br(to)} ({nCanceladas.toLocaleString("pt-BR")})
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowCanceladas(false)}
                aria-label="Fechar lista de canceladas"
              >
                <X className="size-4" />
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-5 py-2 text-left">Cancelada em</th>
                    <th className="px-3 py-2 text-left">Reserva</th>
                    <th className="px-3 py-2 text-left">Status anterior</th>
                    <th className="px-3 py-2 text-left">Categoria</th>
                    <th className="px-3 py-2 text-left">Vendedor</th>
                    <th className="px-3 py-2 text-left">Criada em</th>
                    <th className="px-5 py-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {(canceladas ?? []).map((c) => (
                    <tr key={c.reservation_id} className="border-t border-border">
                      <td className="px-5 py-2">
                        {new Date(c.changed_at).toLocaleString("pt-BR", {
                          timeZone: TZ,
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </td>
                      <td className="px-3 py-2 font-medium text-foreground">{c.reservation_id}</td>
                      <td className="px-3 py-2">{statusLabel(c.from_status)}</td>
                      <td className="px-3 py-2">{c.info?.car_category ?? "—"}</td>
                      <td className="px-3 py-2">{c.info?.seller_name ?? "—"}</td>
                      <td className="px-3 py-2">
                        {c.info
                          ? new Date(c.info.created_at).toLocaleDateString("pt-BR", {
                              timeZone: TZ,
                            })
                          : "—"}
                      </td>
                      <td className="px-5 py-2 text-right">
                        {c.info?.total_amount != null ? brl(Number(c.info.total_amount)) : "—"}
                      </td>
                    </tr>
                  ))}
                  {!loadingCanceladas && !nCanceladas ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-muted-foreground">
                        Nenhuma reserva cancelada no período.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          {RESPONSAVEIS_ONBOARDING.map((nome) => {
            const feitos = onboardingsPorResponsavel.get(nome) ?? 0;
            return (
              <KpiCard
                key={nome}
                icon={CalendarCheck}
                label={`Onboardings feitos: ${nome}`}
                value={isLoading ? "—" : feitos.toLocaleString("pt-BR")}
                help={`Reservas do período (e do filtro de status atual) com onboarding realizado por ${nome}.`}
                calc={
                  isLoading
                    ? undefined
                    : `${feitos.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")} reservas listadas`
                }
                footer={`De ${total.toLocaleString("pt-BR")} reservas listadas`}
              />
            );
          })}
        </div>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Reservas que viraram open por dia
              </h2>
              <p className="text-xs text-muted-foreground">
                Uma barra por dia do período. O dia é o da confirmação no HQ.
                Clique em uma barra para listar as reservas do dia.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? "Recolher gráfico" : "Expandir gráfico"}
            >
              {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </Button>
          </div>
          <div className={`mt-4 w-full min-w-0 ${expanded ? "h-[560px]" : "h-[280px]"}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={daily} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.34 0.045 155)" />
                <XAxis dataKey="label" minTickGap={8} {...axis} />
                <YAxis allowDecimals={false} {...axis} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: number) => [v.toLocaleString("pt-BR"), "Reservas"]}
                  labelFormatter={(_, p) => br(String(p?.[0]?.payload?.day ?? ""))}
                />
                <Bar
                  isAnimationActive={false}
                  dataKey="reservas"
                  name="Reservas"
                  fill="#44E500"
                  radius={[4, 4, 0, 0]}
                  cursor="pointer"
                  onClick={(d: { day?: string }) =>
                    d?.day && setSelectedDay((cur) => (cur === d.day ? null : d.day!))
                  }
                >
                  {daily.map((d) => (
                    <Cell
                      key={d.day}
                      fill="#44E500"
                      fillOpacity={selectedDay && selectedDay !== d.day ? 0.4 : 1}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {selectedDay ? (
            <div className="mt-4 border-t border-border pt-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">
                  Viraram open em {br(selectedDay)} ({dayList.length.toLocaleString("pt-BR")})
                </h3>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedDay(null)}
                  aria-label="Fechar lista"
                >
                  <X className="size-4" />
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2 text-left">Reserva</th>
                      <th className="px-3 py-2 text-left">Categoria</th>
                      <th className="px-3 py-2 text-left">Status atual</th>
                      <th className="px-3 py-2 text-left">Vendedor</th>
                      <th className="px-3 py-2 text-left">Criada em</th>
                      <th className="py-2 text-right">Valor</th>
                      <th className="px-3 py-2 text-left">Onboarding realizado</th>
                      <th className="px-3 py-2 text-left">Responsável</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dayList.map((c, i) => (
                      <tr key={c.reservation_id + i} className="border-t border-border">
                        <td className="py-2 font-medium text-foreground">{c.reservation_id}</td>
                        <td className="px-3 py-2">{c.info?.car_category ?? "—"}</td>
                        <td className="px-3 py-2">{statusLabel(c.info?.status)}</td>
                        <td className="px-3 py-2">{c.info?.seller_name ?? "—"}</td>
                        <td className="px-3 py-2">
                          {c.info
                            ? new Date(c.info.created_at).toLocaleDateString("pt-BR", {
                                timeZone: TZ,
                              })
                            : "—"}
                        </td>
                        <td className="py-2 text-right">
                          {c.info?.total_amount != null ? brl(Number(c.info.total_amount)) : "—"}
                        </td>
                        <OnboardingCells
                          reservationId={c.reservation_id}
                          onboarding={onboardingById.get(c.reservation_id)}
                          canEdit={canEditOnboarding}
                          className="px-3 py-2"
                        />
                      </tr>
                    ))}
                    {!dayList.length ? (
                      <tr>
                        <td colSpan={8} className="py-6 text-center text-muted-foreground">
                          Nenhuma reserva virou open nesse dia.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </Card>

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-4">
            <h2 className="text-sm font-semibold text-foreground">
              Quais reservas ({(query || soSemOnboarding ? tableRows.length : total).toLocaleString("pt-BR")})
            </h2>
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nº da reserva"
              aria-label="Buscar por número da reserva"
              className="h-8 w-full max-w-xs"
            />
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={soSemOnboarding}
                onChange={(e) => setSoSemOnboarding(e.target.checked)}
              />
              Só onboarding não realizado
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filtrar por status atual"
              className="h-8 rounded-md border border-input bg-card px-2 text-sm text-foreground"
            >
              <option value="all">Status atual: todos</option>
              {statusOptions.map((st) => (
                <option key={st} value={st}>
                  {statusLabel(st)}
                </option>
              ))}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-5 py-2 text-left">Virou open em</th>
                  <th className="px-3 py-2 text-left">Reserva</th>
                  <th className="px-3 py-2 text-left">Categoria</th>
                  <th className="px-3 py-2 text-left">Status atual</th>
                  <th className="px-3 py-2 text-left">Vendedor</th>
                  <th className="px-3 py-2 text-left">Criada em</th>
                  <th className="px-5 py-2 text-right">Valor</th>
                  <th className="px-3 py-2 text-left">Onboarding realizado</th>
                  <th className="px-3 py-2 text-left">Responsável</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((c, i) => (
                  <tr key={c.reservation_id + i} className="border-t border-border">
                    <td className="px-5 py-2">
                      {new Date(c.changed_at).toLocaleDateString("pt-BR", { timeZone: TZ })}
                    </td>
                    <td className="px-3 py-2 font-medium text-foreground">{c.reservation_id}</td>
                    <td className="px-3 py-2">{c.info?.car_category ?? "—"}</td>
                    <td className="px-3 py-2">{statusLabel(c.info?.status)}</td>
                    <td className="px-3 py-2">{c.info?.seller_name ?? "—"}</td>
                    <td className="px-3 py-2">
                      {c.info
                        ? new Date(c.info.created_at).toLocaleDateString("pt-BR", { timeZone: TZ })
                        : "—"}
                    </td>
                    <td className="px-5 py-2 text-right">
                      {c.info?.total_amount != null ? brl(Number(c.info.total_amount)) : "—"}
                    </td>
                    <OnboardingCells
                      reservationId={c.reservation_id}
                      onboarding={onboardingById.get(c.reservation_id)}
                      canEdit={canEditOnboarding}
                      className="px-3 py-2"
                    />
                  </tr>
                ))}
                {!isLoading && !tableRows.length ? (
                  <tr>
                    <td colSpan={9} className="px-5 py-8 text-center text-muted-foreground">
                      {query
                        ? "Nenhuma reserva encontrada para essa busca."
                        : "Nenhuma reserva mudou de pending para open no período."}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Card>

        <p className="text-xs text-muted-foreground">
          O histórico começa na data em que o controle foi ativado (04/11). O HQ avisa o painel na
          hora em que a reserva muda, então a data é a da confirmação no HQ, não a do pagamento.
          Reservas que o painel já recebeu confirmadas, sem passar por pending, também entram.
        </p>
      </main>
    </div>
  );
}
