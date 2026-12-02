import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { Region } from "@/lib/frota";
import { REGION_COLOR, categoryRank } from "@/lib/frota-config";
import type { CityStatus, StockProjection } from "@/lib/frota-acoes";

const dia = (key: string) =>
  new Date(`${key}T12:00:00`)
    .toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })
    .replace(".", "");

const prazo = (ms: number) =>
  new Date(ms)
    .toLocaleString("pt-BR", {
      timeZone: "America/New_York",
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
    .replace(".", "");

/** Um card por cidade: verde "Ok nos próximos X dias" ou vermelho "Falta N [categoria] em [data]". */
export function Semaforo({
  status,
  days,
  selected,
  onSelect,
}: {
  status: CityStatus[];
  days: string[];
  selected: Region | "todas";
  onSelect: (r: Region | "todas") => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {status.map((c) => {
        const bad = c.shortage != null;
        const sel = selected === c.region;
        const pend = c.pending;
        const warn = !bad && pend.chegam + pend.saem + pend.outras > 0;
        const partes = [
          ...Object.entries(pend.saemPara).map(
            ([c, n]) => `${n} ${n! > 1 ? "vão" : "vai"} p/ ${c}`,
          ),
          ...Object.entries(pend.chegamDe).map(
            ([c, n]) => `${n} ${n! > 1 ? "vêm" : "vem"} de ${c}`,
          ),
          pend.outras && `${pend.outras} troca/upgrade`,
        ].filter(Boolean);
        return (
          <button
            key={c.region}
            onClick={() => onSelect(sel ? "todas" : c.region)}
            className={`rounded-lg border p-3 text-left transition-colors ${
              bad
                ? "border-red-500/50 bg-red-500/10 hover:bg-red-500/15"
                : warn
                  ? "border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/15"
                  : "border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/15"
            } ${sel ? "ring-2 ring-foreground" : ""}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold">
                <span
                  className="size-2.5 rounded-full"
                  style={{ background: REGION_COLOR[c.region] }}
                />
                {c.region}
              </span>
              <span className="text-xs text-muted-foreground">pátio {c.yard}</span>
            </div>
            <div
              className={`mt-1 text-sm font-medium ${bad ? "text-red-400" : warn ? "text-amber-400" : "text-emerald-400"}`}
            >
              {bad
                ? `Falta ${c.shortage!.missing} ${c.shortage!.classLabel} em ${dia(c.shortage!.day)}`
                : warn
                  ? `Só fica ok se fizer as ações`
                  : `Ok nos próximos ${days.length} dias`}
            </div>
            {partes.length > 0 && (
              <div className="mt-0.5 text-xs text-muted-foreground">
                Pendente: {partes.join(" · ")}
                {pend.nextDeadline != null && <> · próxima {prazo(pend.nextDeadline)}</>}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Bloco recolhido com o estoque acumulado por cidade + categoria, destacando só os negativos. */
/** Cor da célula pelo saldo: falta (vermelho), zerado (âmbar), 1 livre (âmbar claro), folga (neutro). */
function tomSaldo(v: number) {
  if (v < 0) return "bg-red-600/80 font-semibold text-white";
  if (v === 0) return "bg-amber-500/20 font-semibold text-amber-300";
  if (v === 1) return "text-amber-200/90";
  return "text-foreground/80";
}

export function EstoqueDetalhe({
  projection,
  regions,
  days,
}: {
  projection: StockProjection;
  regions: Region[];
  days: string[];
}) {
  const [open, setOpen] = useState(false);
  const porCidade = regions.map((r) => ({
    r,
    rows: [...(projection.get(r) ?? new Map<string, number[]>()).entries()].sort(
      ([a], [b]) => (categoryRank(a) ?? 99) - (categoryRank(b) ?? 99) || a.localeCompare(b),
    ),
  }));
  // Resumo para o botão fechado: quantas categorias ficam em falta em algum dia.
  const faltas = porCidade.flatMap(({ r, rows }) =>
    rows.map(([cls, s]) => ({ r, cls, i: s.findIndex((v) => v < 0) })).filter((x) => x.i >= 0),
  );
  const zeradas = porCidade.reduce(
    (n, { rows }) => n + rows.filter(([, s]) => s.some((v) => v === 0)).length,
    0,
  );

  return (
    <Card className="p-0">
      <button
        className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2.5 text-left text-sm"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <span className="font-medium">Estoque por dia</span>
        {faltas.length ? (
          <span className="rounded bg-red-600/15 px-1.5 py-0.5 text-xs font-medium text-red-300">
            falta em {faltas.length} {faltas.length === 1 ? "categoria" : "categorias"}
          </span>
        ) : (
          <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-xs font-medium text-emerald-300">
            sem falta nos próximos {days.length} dias
          </span>
        )}
        {zeradas > 0 && (
          <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-xs font-medium text-amber-300">
            {zeradas} {zeradas === 1 ? "zera" : "zeram"} em algum dia
          </span>
        )}
      </button>
      {open && (
        <div className="space-y-3 border-t p-3">
          <div className={`grid gap-3 ${porCidade.length > 1 ? "xl:grid-cols-2" : ""}`}>
            {porCidade.map(({ r, rows }) => (
              <div key={r} className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[440px] table-fixed text-xs">
                  <colgroup>
                    <col className="w-36" />
                    {days.map((d) => (
                      <col key={d} />
                    ))}
                  </colgroup>
                  <thead>
                    <tr className="border-b">
                      <th className="sticky left-0 z-10 bg-card px-2.5 py-2 text-left">
                        <span className="flex items-center gap-1.5 text-sm font-semibold">
                          <span
                            className="size-2 rounded-full"
                            style={{ background: REGION_COLOR[r] }}
                            aria-hidden
                          />
                          {r}
                        </span>
                      </th>
                      {days.map((d, i) => {
                        const dt = new Date(`${d}T12:00:00`);
                        return (
                          <th
                            key={d}
                            className={`px-0.5 py-1.5 text-center font-normal leading-tight ${
                              i === 0 ? "text-foreground" : "text-muted-foreground"
                            }`}
                          >
                            <div className="capitalize">
                              {i === 0
                                ? "Hoje"
                                : dt
                                    .toLocaleDateString("pt-BR", { weekday: "short" })
                                    .replace(".", "")}
                            </div>
                            <div className="tabular-nums">
                              {dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(([cls, s]) => (
                      <tr key={cls} className="border-b border-border/50 last:border-0">
                        <th
                          className="sticky left-0 z-10 truncate bg-card px-2.5 py-1 text-left font-normal text-muted-foreground"
                          title={cls}
                        >
                          {cls}
                        </th>
                        {s.map((v, i) => (
                          <td key={i} className="p-0.5">
                            <div
                              className={`flex h-6 items-center justify-center rounded tabular-nums ${tomSaldo(v)} ${
                                i === 0 ? "ring-1 ring-inset ring-border" : ""
                              }`}
                            >
                              {v}
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>
              Carros livres no fim de cada dia: pátio + devoluções − retiradas ± transferências.
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded bg-red-600/80" aria-hidden /> falta
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="size-3 rounded bg-amber-500/20 ring-1 ring-inset ring-amber-500/40"
                aria-hidden
              />{" "}
              zerado
            </span>
            <span className="flex items-center gap-1.5">
              <span className="text-amber-200/90">1</span> só um livre
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}
