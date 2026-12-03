import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CarFront, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { brl, pct } from "@/lib/analytics";
import { saveGoals, type Goal, type SellerRow } from "@/lib/comercial";
import { nextGoalMonth, OCCUPANCY_GOAL, teamGoal } from "@/lib/commercial-goals";
import { cn } from "@/lib/utils";

type SellerDraft = { r: string; t: string; d: string; c: string };
type Draft = { sellers: Record<string, SellerDraft>; occCurrent: string; occNext: string };

const shiftMonth = (month: string, delta: number) => {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
};
const monthLabel = (month: string, withYear = true) =>
  month
    ? new Date(`${month}-01T00:00:00Z`).toLocaleDateString("pt-BR", {
        month: "long",
        ...(withYear ? { year: "numeric" } : {}),
        timeZone: "UTC",
      })
    : "";
const asText = (v: number | null | undefined, scale = 1) =>
  v == null || v === 0 ? "" : String(Math.round(v * scale * 100) / 100);
const badPct = (v: string) =>
  v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 100);
const badMoney = (v: string) => v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0);
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

function draftFor(goals: Goal[], sellers: SellerRow[], month: string): Draft {
  const occ = (mm: string) =>
    goals.find((g) => g.seller_name === OCCUPANCY_GOAL && g.month === mm)?.discount_goal;
  return {
    sellers: Object.fromEntries(
      sellers.map((s) => {
        const g = goals.find((x) => x.month === month && x.seller_name === s.name);
        return [
          s.name,
          {
            r: asText(g?.revenue_goal),
            t: asText(g?.ticket_goal),
            d: asText(g?.discount_goal, 100),
            c: asText(g?.conversion_goal, 100),
          },
        ];
      }),
    ),
    occCurrent: asText(occ(month), 100),
    occNext: asText(occ(nextGoalMonth(month)), 100),
  };
}

/** Campo numérico com unidade fixa (US$ à esquerda ou % à direita). */
function GoalField({
  value,
  onChange,
  unit,
  label,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  unit: "usd" | "pct";
  label: string;
  invalid?: boolean;
}) {
  return (
    <div className="relative">
      {unit === "usd" ? (
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs text-muted-foreground">
          US$
        </span>
      ) : null}
      <Input
        type="number"
        inputMode="decimal"
        step="any"
        min="0"
        max={unit === "pct" ? "100" : undefined}
        placeholder="—"
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-9 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
          unit === "usd" ? "pl-10" : "pr-7",
          invalid &&
            "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/30",
        )}
      />
      {unit === "pct" ? (
        <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground">
          %
        </span>
      ) : null}
    </div>
  );
}

function ShareBar({ share }: { share: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
          style={{ width: `${Math.min(100, share * 100)}%` }}
        />
      </div>
      <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
        {share > 0 ? `${Math.round(share * 100)}%` : "—"}
      </span>
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground"
    >
      {initials(name)}
    </span>
  );
}

/**
 * Metas do mês: meta de cada vendedor, meta da equipe (calculada) e ocupação.
 * `editable` liga os campos e o salvar (aba Gerencial); sem ele é só leitura (aba Operacional).
 */
function GoalsBoard({
  sellers,
  month,
  goals,
  editable,
}: {
  sellers: SellerRow[];
  month: string;
  goals: Goal[];
  editable: boolean;
}) {
  const qc = useQueryClient();
  const [m, setM] = useState(month);
  const [draft, setDraft] = useState<Draft>(() => draftFor(goals, sellers, month));
  const [saved, setSaved] = useState(draft);

  useEffect(() => setM(month), [month]);
  // Recarrega só quando o mês ou o conteúdo salvo muda — não a cada nova referência dos arrays
  // (refetch em segundo plano recriava goals/sellers e apagava o que estava sendo digitado).
  const goalsKey = JSON.stringify(goals);
  const sellersKey = sellers.map((s) => s.name).join("|");
  useEffect(() => {
    const next = draftFor(goals, sellers, m);
    setDraft(next);
    setSaved(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, goalsKey, sellersKey]);

  const dirty = editable && JSON.stringify(draft) !== JSON.stringify(saved);
  const rows = sellers.map((s) => ({
    seller: s,
    v: draft.sellers[s.name] ?? { r: "", t: "", d: "", c: "" },
  }));
  const team = useMemo(
    () =>
      teamGoal(
        rows.map(({ seller, v }) => ({
          seller_name: seller.name,
          month: m,
          revenue_goal: Number(v.r) || 0,
          ticket_goal: Number(v.t) || 0,
          discount_goal: (Number(v.d) || 0) / 100,
          conversion_goal: (Number(v.c) || 0) / 100,
        })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, m],
  );
  const filled = (k: keyof SellerDraft) => rows.filter(({ v }) => Number(v[k]) > 0).length;
  const invalid =
    rows.some(({ v }) => badMoney(v.r) || badMoney(v.t) || badPct(v.d) || badPct(v.c)) ||
    badPct(draft.occCurrent) ||
    badPct(draft.occNext);

  const setSeller = (name: string, key: keyof SellerDraft, value: string) =>
    setDraft((d) => ({
      ...d,
      sellers: {
        ...d.sellers,
        [name]: { ...(d.sellers[name] ?? { r: "", t: "", d: "", c: "" }), [key]: value },
      },
    }));

  const goTo = (next: string) => {
    if (!next || next === m) return;
    if (dirty && !window.confirm("Há alterações não salvas neste mês. Descartar e trocar de mês?"))
      return;
    setM(next);
  };

  const mut = useMutation({
    mutationFn: () => {
      if (invalid)
        return Promise.reject(
          new Error("Revise os campos em vermelho: percentuais vão de 0 a 100%."),
        );
      const occupancy: Goal[] = [];
      const occRow = (mm: string, value: string, before: string) => {
        if (value === "" && before === "") return;
        occupancy.push({
          seller_name: OCCUPANCY_GOAL,
          month: mm,
          revenue_goal: 0,
          ticket_goal: 0,
          discount_goal: (Number(value) || 0) / 100,
        });
      };
      occRow(m, draft.occCurrent, saved.occCurrent);
      occRow(nextGoalMonth(m), draft.occNext, saved.occNext);
      return saveGoals([
        ...rows
          .filter(({ v }) => v.r !== "" || v.t !== "" || v.d !== "" || v.c !== "")
          .map(({ seller, v }) => ({
            seller_name: seller.name,
            month: m,
            revenue_goal: Number(v.r) || 0,
            ticket_goal: Number(v.t) || 0,
            discount_goal: (Number(v.d) || 0) / 100,
            conversion_goal: (Number(v.c) || 0) / 100,
          })),
        ...occupancy,
      ]);
    },
    onSuccess: () => {
      setSaved(draft);
      toast.success(`Metas de ${monthLabel(m)} salvas`);
      qc.invalidateQueries({ queryKey: ["comercial"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const money = (v: string) => (Number(v) > 0 ? brl(Number(v)) : "—");
  const percent = (v: string) => (Number(v) > 0 ? pct(Number(v) / 100) : "—");
  const share = (v: SellerDraft) =>
    team.revenue_goal > 0 ? (Number(v.r) || 0) / team.revenue_goal : 0;
  const avgCaption = (k: keyof SellerDraft) => {
    const n = filled(k);
    return n ? `Média de ${n} vendedor${n > 1 ? "es" : ""}` : "Sem metas individuais";
  };
  const revenueCount = filled("r");

  const summary = [
    {
      label: "Faturamento",
      value: team.revenue_goal ? brl(team.revenue_goal) : "—",
      caption: revenueCount
        ? `Soma de ${revenueCount} vendedor${revenueCount > 1 ? "es" : ""}`
        : "Sem metas individuais",
    },
    {
      label: "Ticket médio",
      value: team.ticket_goal ? brl(team.ticket_goal) : "—",
      caption: avgCaption("t"),
    },
    {
      label: "Desconto (limite)",
      value: team.discount_goal ? pct(team.discount_goal) : "—",
      caption: avgCaption("d"),
    },
    {
      label: "Conversão",
      value: team.conversion_goal ? pct(team.conversion_goal) : "—",
      caption: avgCaption("c"),
    },
  ];

  const occFields = [
    { key: "occCurrent" as const, month: m, hint: "Mês de referência" },
    { key: "occNext" as const, month: nextGoalMonth(m), hint: "Mês seguinte" },
  ];

  return (
    <Card className="w-full overflow-hidden">
      {/* Cabeçalho: mês e ações */}
      <div className="flex flex-col gap-4 border-b border-border/70 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-semibold tracking-tight first-letter:uppercase">
            Metas de {monthLabel(m)}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {editable
              ? "Defina a meta de cada vendedor. A meta da equipe é calculada a partir delas."
              : "Somente visualização. As metas são definidas na aba Gerencial."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-input bg-background/40">
            <Button
              variant="ghost"
              size="icon"
              className="size-9 rounded-r-none"
              aria-label="Mês anterior"
              onClick={() => goTo(shiftMonth(m, -1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Input
              type="month"
              aria-label="Mês de referência"
              value={m}
              onChange={(e) => goTo(e.target.value)}
              className="h-9 w-48 rounded-none border-0 border-x border-input bg-transparent text-center shadow-none hover:border-input focus-visible:ring-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60"
            />
            <Button
              variant="ghost"
              size="icon"
              className="size-9 rounded-l-none"
              aria-label="Próximo mês"
              onClick={() => goTo(shiftMonth(m, 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
          {editable ? (
            <div className="flex items-center gap-3">
              <span
                aria-live="polite"
                className={cn(
                  "text-xs transition-opacity",
                  dirty ? "text-accent opacity-100" : "opacity-0",
                )}
              >
                Alterações não salvas
              </span>
              <Button onClick={() => mut.mutate()} disabled={!dirty || mut.isPending}>
                {mut.isPending ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
                Salvar metas
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Meta da equipe (calculada) */}
      <section aria-labelledby="team-goal" className="border-b border-border/70 bg-accent/[0.04]">
        <h3 id="team-goal" className="px-4 pt-4 text-sm font-medium text-foreground sm:px-5">
          Meta da equipe
          <span className="ml-2 font-normal text-muted-foreground">
            calculada automaticamente: faturamento é a soma, os demais são a média
          </span>
        </h3>
        <dl className="grid grid-cols-2 lg:grid-cols-4">
          {summary.map((s, i) => (
            <div
              key={s.label}
              className={cn(
                "px-4 py-4 sm:px-5",
                i % 2 === 1 && "border-l border-border/60",
                i >= 2 && "border-t border-border/60 lg:border-t-0",
                i === 2 && "lg:border-l",
              )}
            >
              <dt className="text-xs text-muted-foreground">{s.label}</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                {s.value}
              </dd>
              <dd className="mt-0.5 text-xs text-muted-foreground">{s.caption}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Vendedores — tabela no desktop */}
      <section aria-labelledby="seller-goals">
        <h3 id="seller-goals" className="sr-only">
          Meta por vendedor
        </h3>
        <div className="hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border/70 text-xs text-muted-foreground">
                <th scope="col" className="px-5 py-2.5 text-left font-medium">
                  Vendedor
                </th>
                <th scope="col" className="w-44 px-2 py-2.5 text-right font-medium">
                  Faturamento
                </th>
                <th scope="col" className="w-40 px-4 py-2.5 text-left font-medium">
                  Participação
                </th>
                <th scope="col" className="w-36 px-2 py-2.5 text-right font-medium">
                  Ticket médio
                </th>
                <th scope="col" className="w-32 px-2 py-2.5 text-right font-medium">
                  Desconto (limite)
                </th>
                <th scope="col" className="w-32 px-2 py-2.5 pr-5 text-right font-medium">
                  Conversão
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ seller, v }) => (
                <tr
                  key={seller.key}
                  className="border-b border-border/40 transition-colors hover:bg-secondary/30"
                >
                  <th scope="row" className="px-5 py-2 text-left font-medium">
                    <span className="flex items-center gap-2.5">
                      <Avatar name={seller.name} />
                      <span className="truncate">{seller.name}</span>
                    </span>
                  </th>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {editable ? (
                      <GoalField
                        unit="usd"
                        label={`Meta de faturamento de ${seller.name}`}
                        value={v.r}
                        invalid={badMoney(v.r)}
                        onChange={(x) => setSeller(seller.name, "r", x)}
                      />
                    ) : (
                      money(v.r)
                    )}
                  </td>
                  <td className="px-4 py-2">
                    <ShareBar share={share(v)} />
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {editable ? (
                      <GoalField
                        unit="usd"
                        label={`Meta de ticket médio de ${seller.name}`}
                        value={v.t}
                        invalid={badMoney(v.t)}
                        onChange={(x) => setSeller(seller.name, "t", x)}
                      />
                    ) : (
                      money(v.t)
                    )}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {editable ? (
                      <GoalField
                        unit="pct"
                        label={`Limite de desconto de ${seller.name} (%)`}
                        value={v.d}
                        invalid={badPct(v.d)}
                        onChange={(x) => setSeller(seller.name, "d", x)}
                      />
                    ) : (
                      percent(v.d)
                    )}
                  </td>
                  <td className="px-2 py-2 pr-5 text-right tabular-nums">
                    {editable ? (
                      <GoalField
                        unit="pct"
                        label={`Meta de conversão de ${seller.name} (%)`}
                        value={v.c}
                        invalid={badPct(v.c)}
                        onChange={(x) => setSeller(seller.name, "c", x)}
                      />
                    ) : (
                      percent(v.c)
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Vendedores — blocos no celular */}
        <ul className="divide-y divide-border/50 md:hidden">
          {rows.map(({ seller, v }) => (
            <li key={seller.key} className="space-y-3 px-4 py-4">
              <div className="flex items-center gap-2.5">
                <Avatar name={seller.name} />
                <span className="min-w-0 flex-1 truncate font-medium">{seller.name}</span>
                <span className="w-24">
                  <ShareBar share={share(v)} />
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                {(
                  [
                    ["r", "Faturamento", "usd"],
                    ["t", "Ticket médio", "usd"],
                    ["d", "Desconto (limite)", "pct"],
                    ["c", "Conversão", "pct"],
                  ] as const
                ).map(([k, label, unit]) => (
                  <div key={k}>
                    <p className="mb-1 text-xs text-muted-foreground">{label}</p>
                    {editable ? (
                      <GoalField
                        unit={unit}
                        label={`${label} de ${seller.name}`}
                        value={v[k]}
                        invalid={unit === "pct" ? badPct(v[k]) : badMoney(v[k])}
                        onChange={(x) => setSeller(seller.name, k, x)}
                      />
                    ) : (
                      <p className="text-sm font-medium tabular-nums">
                        {unit === "usd" ? money(v[k]) : percent(v[k])}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Ocupação da frota */}
      <section aria-labelledby="occupancy-goals" className="border-t border-border/70 p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <CarFront className="size-4 text-accent" aria-hidden />
          <h3 id="occupancy-goals" className="text-sm font-medium">
            Ocupação da frota
          </h3>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Meta de ocupação prevista, comparada nos cards de ocupação da visão geral.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
          {occFields.map((f) => (
            <div
              key={f.key}
              className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/30 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium first-letter:uppercase">{monthLabel(f.month)}</p>
                <p className="text-xs text-muted-foreground">{f.hint}</p>
              </div>
              <div className="w-28 shrink-0 text-right">
                {editable ? (
                  <GoalField
                    unit="pct"
                    label={`Meta de ocupação de ${monthLabel(f.month)} (%)`}
                    value={draft[f.key]}
                    invalid={badPct(draft[f.key])}
                    onChange={(x) => setDraft((d) => ({ ...d, [f.key]: x }))}
                  />
                ) : (
                  <span className="font-display text-lg font-semibold tabular-nums">
                    {percent(draft[f.key])}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </Card>
  );
}

export function GoalsPanel(props: { sellers: SellerRow[]; month: string; goals: Goal[] }) {
  return <GoalsBoard {...props} editable />;
}

export function GoalsReadOnly(props: { sellers: SellerRow[]; month: string; goals: Goal[] }) {
  return <GoalsBoard {...props} editable={false} />;
}
