import { useMemo, useState } from "react";
import type { FocoDecisao } from "@/components/precificacao/foco";
import { Carregando } from "./Carregando";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronDown, ChevronLeft, ChevronRight, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/dashboard/Segmented";
import { Input } from "@/components/ui/input";
import { PeriodFilter } from "@/components/precificacao/PeriodFilter";
import { Ajuda } from "@/components/precificacao/Ajuda";
import { rateKey } from "@/lib/categoria";
import { PickupChart } from "@/components/precificacao/PickupChart";
import { GradeCategorias } from "@/components/precificacao/GradeCategorias";
import { CapturaReservas } from "@/components/precificacao/CapturaReservas";
import { DetalheData, EtiquetaFrota } from "@/components/precificacao/DetalheData";
import { LEVEL, dataBR, gapTxt, pct } from "@/lib/pricing-format";
import { addMonths, monthEnd, monthStart, type Range } from "@/lib/pricing-range";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DEFAULT_BANDS,
  ESPERADA_ESTATISTICA,
  CURVE_LEADS,
  EVENT_LABEL,
  addDays,
  buildModel,
  dailySeries,
  dayPace,
  windowOccupancy,
  gapLevel,
  revenueRow,
  rowsByDate,
  summarize,
  usePace,
  type DayPace,
  type GapBands,
  type GapLevel,
  type PaceModel,
  type PacePayload,
  type PaceRow,
} from "@/lib/occupancy-pace";
import { precoVendaAtual } from "@/lib/occupancy-detail";
import { useOurRates } from "@/lib/competitive-data";
import { ToleranciasConfig } from "@/components/precificacao/DiagnosticoPreco";
import { TOL_PADRAO, type Tolerancias } from "@/lib/preco-analise";
import { useDecisorPadrao } from "@/components/precificacao/decisor-padrao";
import { NaFila } from "@/components/precificacao/FilaDecisoes";
import {
  ACAO_TXT,
  COR_ACAO,
  GRUPOS,
  GRUPO_TXT,
  NIVEL_DECISAO_TXT,
  calendarioAcoes,
  nivelDe,
  type Decisao,
  type GrupoAcao,
} from "@/lib/decisao";
import { DEFAULT_CRIT, priorityRows } from "@/lib/prioridades";

const ALL = "__all__";
const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
const WEEK = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** Abre a fila das Prioridades nesta categoria (null = todas) e período. */
export type AbrirPrioridades = (category: string | null, range: Range) => void;

export function GestaoOcupacao({
  range,
  onRangeChange,
  onAbrirPrioridades,
  foco,
}: {
  range: Range;
  onRangeChange: (r: Range) => void;
  onAbrirPrioridades?: AbrirPrioridades | undefined;
  /** "Por quê?" do pilar Ocupação: abre com a categoria e o detalhe da data. */
  foco?: FocoDecisao | null | undefined;
}) {
  const q = usePace();
  if (q.isLoading) return <Carregando texto="Carregando ocupação…" />;
  if (q.error)
    return (
      <Card className="p-6 text-sm text-destructive">
        Não foi possível carregar os dados de ocupação.
      </Card>
    );
  if (!q.data)
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        Nenhum dado de ritmo publicado ainda. Rode ritmo.py --publicar em scripts/precificacao.
      </Card>
    );
  if (q.data.payload.versao < 2)
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        Os dados publicados usam um formato antigo. Rode ritmo.py --publicar em scripts/precificacao
        para atualizar.
      </Card>
    );
  return (
    <Painel
      payload={q.data.payload}
      range={range}
      onRangeChange={onRangeChange}
      onAbrirPrioridades={onAbrirPrioridades}
      foco={foco}
    />
  );
}

function Painel({
  payload,
  range,
  onRangeChange,
  onAbrirPrioridades,
  foco,
}: {
  payload: PacePayload;
  range: Range;
  onRangeChange: (r: Range) => void;
  onAbrirPrioridades?: AbrirPrioridades | undefined;
  foco?: FocoDecisao | null | undefined;
}) {
  const { from, to } = range;
  const [cat, setCat] = useState(
    foco && payload.categorias.includes(foco.category) ? foco.category : ALL,
  );
  const [base, setBaseRaw] = useState(payload.hoje);
  const [bands, setBands] = useState<GapBands>(DEFAULT_BANDS);
  const [tol, setTol] = useState<Tolerancias>(TOL_PADRAO);
  const rates = useOurRates();
  const tarifas = useMemo(
    () =>
      new Map(
        (rates.data ?? []).map(
          (r) => [rateKey(r.pickupDate, r.category), r.dailyRate] as [string, number],
        ),
      ),
    [rates.data],
  );
  const [filtroAcao, setFiltroAcao] = useState<GrupoAcao | "todos">("todos");
  const [sel, setSel] = useState<string | null>(foco?.date ?? null);

  // Data-base: padrão hoje; nunca depois de hoje (o histórico do benchmark só vai até hoje) nem antes do início dos dados.
  const setBase = (v: string) =>
    v && setBaseRaw(v < payload.de ? payload.de : v > payload.hoje ? payload.hoje : v);
  const model = useMemo(() => buildModel(payload, ESPERADA_ESTATISTICA), [payload]);
  const byDate = useMemo(() => rowsByDate(payload, cat === ALL ? null : cat), [payload, cat]);
  const days = useMemo(
    () => dailySeries(model, byDate, from, to, base),
    [model, byDate, from, to, base],
  );
  const sum = useMemo(() => summarize(days, bands), [days, bands]);
  // O gap também em carros: −20 p.p. diz menos do que "faltam 12 carros por dia".
  const carrosDia = useMemo(() => {
    const ok = days.filter((d) => d.gap != null && d.capacity > 0);
    return ok.length
      ? ok.reduce((a, d) => a + (d.gap! / 100) * d.capacity * (d.cobertura ?? 1), 0) / ok.length
      : null;
  }, [days]);
  // A ação de cada data vem da fila das Prioridades (mesmo decisor, configuração padrão); a Gestão não tem veredito próprio.
  // Só com a data-base de hoje: a fila decide o hoje.
  const fila = useDecisorPadrao(payload);
  const { decide: decideFila, model: modelFila } = fila;
  const decisoesPorData = useMemo(() => {
    const m = new Map<string, Decisao[]>();
    if (!decideFila || base !== payload.hoje) return m;
    for (const r of priorityRows(
      modelFila,
      payload.hoje,
      { from, to, category: cat === ALL ? null : cat, minLead: 0, maxLead: 9999 },
      DEFAULT_CRIT,
    )) {
      const d = decideFila(r);
      if (d) m.set(d.date, [...(m.get(d.date) ?? []), d]);
    }
    return m;
  }, [decideFila, modelFila, payload.hoje, base, from, to, cat]);
  const acoes = useMemo(
    () => calendarioAcoes([...decisoesPorData.values()].flat()),
    [decisoesPorData],
  );
  // Ocupação atual do intervalo = a do relatório de Utilização do HQ para a janela inteira (só com a data-base de hoje: os trechos são os de hoje).
  const hqWindow = useMemo(
    () =>
      base === payload.hoje ? windowOccupancy(payload, cat === ALL ? null : cat, from, to) : null,
    [payload, cat, from, to, base],
  );
  const [visao, setVisao] = useState<"grade" | "calendario">("grade");
  const [ritmo, setRitmo] = useState(false);
  // Opções que quase ninguém muda ficam recolhidas; com outra data-base ficam à vista, porque ela muda a tela toda.
  const [opcoes, setOpcoes] = useState(false);
  const outOfRange = from < payload.de || to > payload.ate;

  const setRange = (a: string, b: string) => {
    if (a && b && a <= b) onRangeChange({ from: a, to: b });
  };
  const fullMonth = from === monthStart(from) && to === monthEnd(from);
  const shift = (dir: 1 | -1) => {
    if (fullMonth) setRange(addMonths(from, dir), monthEnd(addMonths(from, dir)));
    else {
      const len = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
      setRange(addDays(from, dir * len), addDays(to, dir * len));
    }
  };

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-end gap-x-4 gap-y-3 p-4">
        <PeriodFilter from={from} to={to} onChange={setRange}>
          <Field label="Categoria">
            <Select value={cat} onValueChange={setCat}>
              <SelectTrigger className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todas as categorias</SelectItem>
                {payload.categorias.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-end"
            aria-expanded={opcoes || base !== payload.hoje}
            onClick={() => setOpcoes((v) => !v)}
          >
            {opcoes ? "Menos opções" : "Mais opções"}
          </Button>
          {opcoes || base !== payload.hoje ? (
            <div className="flex basis-full flex-wrap items-end gap-x-4 gap-y-3 border-t border-border pt-3">
              <Field label="Data-base da análise">
                <div className="flex gap-1">
                  <Input
                    type="date"
                    value={base}
                    min={payload.de}
                    max={payload.hoje}
                    onChange={(e) => setBase(e.target.value)}
                    className="w-40"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={base === payload.hoje}
                    onClick={() => setBase(payload.hoje)}
                  >
                    Hoje
                  </Button>
                </div>
              </Field>
              <BandsConfig bands={bands} onChange={setBands} />
              <ToleranciasConfig tol={tol} onChange={setTol} />
            </div>
          ) : null}
        </PeriodFilter>
      </Card>

      {outOfRange ? (
        <Card className="p-3 text-sm text-muted-foreground">
          Há dados de {dataBR(payload.de)} a {dataBR(payload.ate)}; fora disso as datas ficam
          vazias.
        </Card>
      ) : null}

      <Comparativo
        days={days}
        bands={bands}
        titulo={
          sum.gap == null
            ? "Sem ocupação esperada para comparar neste período"
            : Math.abs(sum.gap) < 0.5
              ? "Vendendo no ritmo esperado"
              : `${Math.abs(Math.round(sum.gap))} ${Math.abs(Math.round(sum.gap)) === 1 ? "ponto" : "pontos"} ${sum.gap < 0 ? "abaixo" : "acima"} do esperado${
                  carrosDia != null && Math.round(carrosDia) !== 0
                    ? `: ${carrosDia < 0 ? "faltam" : "sobram vendidos"} cerca de ${Math.abs(Math.round(carrosDia))} ${Math.abs(Math.round(carrosDia)) === 1 ? "carro" : "carros"} por dia`
                    : ""
                }`
        }
        detalhe={
          <>
            {pct(sum.atual)} vendido contra {pct(sum.esperada)} esperado, na média dos dias ·{" "}
            <span className="text-destructive">{sum.below} dias abaixo</span> ·{" "}
            <span className="text-success">{sum.above} acima</span>
            {hqWindow
              ? ` · no relatório do HQ, ${pct(hqWindow.rate)} (soma as diárias do período inteiro)`
              : ` · data-base ${dataBR(base)}`}
          </>
        }
      />

      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            label="Como ver os dias"
            value={visao}
            onChange={setVisao}
            options={[
              { value: "grade", label: "Por categoria" },
              { value: "calendario", label: "Calendário" },
            ]}
          />
          <div className="flex items-center gap-1">
            {visao === "calendario" ? (
              <Select
                value={filtroAcao}
                onValueChange={(v) => setFiltroAcao(v as GrupoAcao | "todos")}
                disabled={fila.carregando || base !== payload.hoje}
              >
                <SelectTrigger className="h-9 w-48 text-xs" aria-label="Filtrar pela ação da fila">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todas as ações da fila</SelectItem>
                  {GRUPOS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {GRUPO_TXT[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <Button
              size="icon"
              variant="outline"
              aria-label="Período anterior"
              onClick={() => shift(-1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              size="icon"
              variant="outline"
              aria-label="Próximo período"
              onClick={() => shift(1)}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
        {visao === "grade" ? (
          <GradeCategorias
            model={model}
            categorias={payload.categorias}
            from={from}
            to={to}
            base={base}
            bands={bands}
            onPick={(c, d) => {
              setCat(c);
              setSel(d);
            }}
          />
        ) : (
          <Calendario
            days={days}
            from={from}
            to={to}
            bands={bands}
            onSelect={setSel}
            acoes={acoes}
            filtroAcao={filtroAcao}
            umaCategoria={cat !== ALL}
          />
        )}
      </Card>

      <section>
        <button
          type="button"
          aria-expanded={ritmo}
          onClick={() => setRitmo((v) => !v)}
          className="inline-flex items-center gap-1 text-sm font-medium text-link hover:underline"
        >
          <ChevronDown
            className={`size-4 transition-transform ${ritmo ? "rotate-180" : ""}`}
            aria-hidden
          />
          {ritmo ? "Esconder o ritmo de reservas" : "Ver o ritmo de reservas"}
        </button>
        {ritmo ? (
          <div className="mt-3 space-y-4">
            <Pickup model={model} byDate={byDate} from={from} to={to} base={base} />
            <CapturaReservas
              rows={payload.linhas}
              base={base}
              historyStart={payload.de}
              category={cat === ALL ? null : cat}
              cal={payload.cal}
              from={from}
              to={to}
            />
          </div>
        ) : null}
      </section>

      <Detalhe
        model={model}
        date={sel}
        cat={cat}
        byDate={byDate}
        base={base}
        bands={bands}
        tol={tol}
        tarifas={tarifas}
        onClose={() => setSel(null)}
        naFila={
          sel ? (
            base !== payload.hoje ? (
              <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                A fila das Prioridades decide com a data-base de hoje; com outra data-base a ação
                não aparece aqui.
              </p>
            ) : fila.carregando ? (
              <p className="text-xs text-muted-foreground">Carregando a decisão da fila…</p>
            ) : (
              <NaFila
                ds={decisoesPorData.get(sel) ?? []}
                moeda={fila.moeda}
                onAbrir={
                  onAbrirPrioridades
                    ? (d) =>
                        onAbrirPrioridades(cat === ALL ? null : d.category, {
                          from: d.date,
                          to: d.date,
                        })
                    : undefined
                }
              />
            )
          ) : null
        }
      />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1 text-sm">
      <span className="block text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function BandsConfig({ bands, onChange }: { bands: GapBands; onChange: (b: GapBands) => void }) {
  const set = (key: keyof GapBands, v: string) => {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) onChange({ ...bands, [key]: n });
  };
  const valid = bands.mild < bands.strong;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Settings2 className="mr-1 size-4" /> Faixas de cor
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-3 text-sm">
        <p className="text-muted-foreground">
          Limites do gap, em pontos percentuais, para as cores do calendário e das contagens.
        </p>
        <Field label="Neutro até ± (p.p.)">
          <Input
            type="number"
            min={0}
            value={bands.mild}
            onChange={(e) => set("mild", e.target.value)}
          />
        </Field>
        <Field label="Intenso a partir de ± (p.p.)">
          <Input
            type="number"
            min={0}
            value={bands.strong}
            onChange={(e) => set("strong", e.target.value)}
          />
        </Field>
        {!valid ? (
          <p className="text-destructive">O limite intenso deve ser maior que o neutro.</p>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => onChange(DEFAULT_BANDS)}>
          Restaurar padrão
        </Button>
      </PopoverContent>
    </Popover>
  );
}

const BARRA_NIVEL: Record<GapLevel, string> = {
  "muito-abaixo": "bg-destructive",
  abaixo: "bg-warning",
  neutro: "bg-muted-foreground/30",
  acima: "bg-success/70",
  "muito-acima": "bg-success",
};

const TOM_ACAO: Partial<Record<GrupoAcao, string>> = {
  baixar: "text-info",
  subir: "text-success",
  "acao-comercial": "text-warning",
};
const ACAO_CURTA: Partial<Record<GrupoAcao, string>> = {
  baixar: "Baixar",
  subir: "Subir",
  "acao-comercial": "Canais",
};

function Calendario({
  days,
  from,
  to,
  bands,
  onSelect,
  acoes,
  filtroAcao,
  umaCategoria,
}: {
  days: DayPace[];
  from: string;
  to: string;
  bands: GapBands;
  onSelect: (d: string) => void;
  /** Ação do dia na fila das Prioridades (a mais urgente entre as categorias do recorte). */
  acoes: ReturnType<typeof calendarioAcoes>;
  filtroAcao: GrupoAcao | "todos";
  /** Só uma categoria no recorte: a ação não precisa dizer de qual é. */
  umaCategoria: boolean;
}) {
  const byDay = new Map(days.map((d) => [d.date, d]));
  const months: string[] = [];
  for (let m = monthStart(from); m <= to; m = addMonths(m, 1)) months.push(m);
  return (
    <div className="space-y-3">
      {months.map((m) => {
        const first = new Date(`${m}T00:00:00Z`).getUTCDay();
        const todas = Array.from({ length: first }, () => null as string | null);
        for (let d = m; d <= monthEnd(m); d = addDays(d, 1)) todas.push(d);
        // Só as semanas que tocam o período: meses inteiros desenhavam semanas vazias e alongavam a página.
        const cells: (string | null)[] = [];
        for (let i = 0; i < todas.length; i += 7) {
          const semana = todas.slice(i, i + 7);
          if (semana.some((d) => d && d >= from && d <= to)) cells.push(...semana);
        }
        return (
          <div key={m} className="space-y-1">
            {months.length > 1 ? (
              <div className="text-sm font-medium">
                {MONTHS[Number(m.slice(5, 7)) - 1]} {m.slice(0, 4)}
              </div>
            ) : null}
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
              {WEEK.map((w) => (
                <div key={w}>{w}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {cells.map((date, i) => {
                const d = date && date >= from && date <= to ? byDay.get(date) : undefined;
                if (!date) return <div key={`b${i}`} />;
                if (!d)
                  return (
                    <div
                      key={date}
                      className="min-h-16 rounded-lg border border-dashed border-border/40 p-1.5 text-xs text-muted-foreground/50"
                    >
                      {Number(date.slice(8))}
                    </div>
                  );
                const lv = d.gap != null ? LEVEL[gapLevel(d.gap, bands)] : null;
                const ac = acoes.get(date);
                const apagada = filtroAcao !== "todos" && ac?.grupo !== filtroAcao;
                return (
                  <button
                    key={date}
                    onClick={() => onSelect(date)}
                    title={`${dataBR(date)} · ${d.closed ? "encerrada (D-0)" : `D-${d.lead}`}${d.event ? ` · ${EVENT_LABEL[d.event]} (${d.eventRel! > 0 ? "+" : ""}${d.eventRel})` : ""} · ${lv ? lv.label : "sem benchmark (histórico insuficiente)"}${ac ? ` · Na fila: ${ACAO_TXT[ac.decisao.acao]} (${ac.decisao.category}, ${NIVEL_DECISAO_TXT[nivelDe(ac.decisao)]})${ac.count > 1 ? `; ${ac.count} categorias, a mais urgente` : ""}` : ""}`}
                    className={`flex min-h-16 min-w-0 flex-col rounded-lg border border-border bg-card/60 p-1.5 ${apagada ? "opacity-25" : ""} text-left transition hover:bg-muted/50 focus-visible:outline focus-visible:outline-2`}
                  >
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <span
                        className={`size-2 rounded-full ${d.gap != null ? BARRA_NIVEL[gapLevel(d.gap, bands)] : "bg-border"}`}
                        aria-hidden
                      />
                      {Number(date.slice(8))}
                    </span>
                    {d.atual == null && d.esperada == null ? (
                      <span className="text-xs text-muted-foreground">sem dados</span>
                    ) : (
                      <span className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
                        <span className="text-sm font-semibold leading-tight sm:text-base">
                          {pct(d.atual)}
                        </span>
                        <span className={`text-xs ${lv?.text ?? "text-muted-foreground"}`}>
                          {d.gap == null ? "" : `${d.gap > 0 ? "+" : ""}${Math.round(d.gap)}`}
                        </span>
                      </span>
                    )}
                    {ac && ac.grupo !== "manter" && ac.grupo !== "verificar" ? (
                      <span className={`hidden truncate text-xs sm:block ${TOM_ACAO[ac.grupo]}`}>
                        {ACAO_CURTA[ac.grupo]}
                        {umaCategoria ? "" : `: ${ac.decisao.category}`}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {(Object.keys(LEVEL) as GapLevel[]).map((l) => (
          <span key={l} className="flex items-center gap-1">
            <span className={`size-2 rounded-full ${BARRA_NIVEL[l]}`} />
            {LEVEL[l].label}
          </span>
        ))}
      </div>
      {umaCategoria ? null : (
        <p className="text-xs text-muted-foreground">
          A porcentagem e a cor são da frota toda; a ação é da categoria mais urgente do dia. Por
          isso um dia acima do esperado pode pedir para baixar uma delas.
        </p>
      )}
    </div>
  );
}

/** A resposta da aba: quanto falta ou sobra, e em que dias (a área entre as duas linhas). */
function Comparativo({
  days,
  bands,
  titulo,
  detalhe,
}: {
  days: DayPace[];
  bands: GapBands;
  titulo: string;
  detalhe: React.ReactNode;
}) {
  const data = days
    .map((d) => ({
      date: d.date,
      label: d.date.slice(8) + "/" + d.date.slice(5, 7),
      atual: d.atual != null ? Math.round(d.atual * 1000) / 10 : null,
      esperada: d.esperada != null ? Math.round(d.esperada * 1000) / 10 : null,
      gap: d.gap,
      lead: d.lead,
      closed: d.closed,
    }))
    .map((d) => {
      const ok = d.atual != null && d.esperada != null;
      return {
        ...d,
        falta: ok ? [Math.min(d.atual!, d.esperada!), d.esperada!] : null,
        sobra: ok ? [d.esperada!, Math.max(d.atual!, d.esperada!)] : null,
      };
    });
  const has = data.some((d) => d.atual != null || d.esperada != null);
  return (
    <Card className="space-y-2 p-4">
      <h2 className="text-2xl font-semibold">{titulo}</h2>
      <p className="text-sm text-muted-foreground">{detalhe}</p>
      {!has ? (
        <p className="text-sm text-muted-foreground">
          Sem dados para o período e a data-base escolhidos.
        </p>
      ) : (
        <div className="h-72 w-full">
          <ResponsiveContainer>
            <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={16} />
              <YAxis unit="%" tick={{ fontSize: 11 }} domain={[0, 100]} />
              <ChartTooltip content={<LineTip bands={bands} />} />
              <ReferenceLine y={100} stroke="var(--border)" />
              <Area
                isAnimationActive={false}
                type="monotone"
                dataKey="falta"
                stroke="none"
                fill="var(--destructive)"
                fillOpacity={0.3}
                activeDot={false}
              />
              <Area
                isAnimationActive={false}
                type="monotone"
                dataKey="sobra"
                stroke="none"
                fill="var(--success)"
                fillOpacity={0.3}
                activeDot={false}
              />
              <Line
                isAnimationActive={false}
                type="monotone"
                dataKey="esperada"
                name="Esperada"
                stroke="var(--muted-foreground)"
                strokeDasharray="5 4"
                strokeWidth={2}
                dot={false}
                connectNulls={false}
              />
              <Line
                isAnimationActive={false}
                type="monotone"
                dataKey="atual"
                name="Atual"
                stroke="var(--foreground)"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 5 }}
                connectNulls={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="flex gap-4 text-xs text-muted-foreground">
        <span>
          <span className="mr-1 inline-block h-0.5 w-4 bg-foreground align-middle" />
          Vendido
        </span>
        <span>
          <span className="mr-1 inline-block h-0 w-4 border-t-2 border-dashed border-muted-foreground align-middle" />
          Esperado
        </span>
        <span>
          <span className="mr-1 inline-block size-2.5 rounded-sm bg-destructive/40 align-middle" />
          Falta vender
        </span>
        <span>
          <span className="mr-1 inline-block size-2.5 rounded-sm bg-success/40 align-middle" />
          Acima do esperado
        </span>
      </div>
    </Card>
  );
}

function LineTip({
  active,
  payload,
  bands,
}: {
  active?: boolean;
  payload?: {
    payload: {
      date: string;
      atual: number | null;
      esperada: number | null;
      gap: number | null;
      lead: number;
      closed: boolean;
    };
  }[];
  bands: GapBands;
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  const lv = p.gap != null ? LEVEL[gapLevel(p.gap, bands)] : null;
  return (
    <div className="rounded-lg border border-border bg-popover p-2 text-xs shadow-md">
      <div className="font-medium">Retirada: {dataBR(p.date)}</div>
      <div>Ocupação atual: {p.atual != null ? `${p.atual.toFixed(0)}%` : "—"}</div>
      <div>Ocupação esperada: {p.esperada != null ? `${p.esperada.toFixed(0)}%` : "—"}</div>
      <div className={lv?.text}>
        Gap: {gapTxt(p.gap)}
        {lv ? ` · ${lv.label}` : ""}
      </div>
      <div className="text-muted-foreground">
        Antecedência: {p.closed ? "encerrada (D-0)" : `D-${p.lead}`}
      </div>
    </div>
  );
}

/** Pickup do período: por antecedência, média só das datas que já têm foto observada E benchmark. */
function Pickup({
  model,
  byDate,
  from,
  to,
  base,
}: {
  model: PaceModel;
  byDate: Map<string, PaceRow[]>;
  from: string;
  to: string;
  base: string;
}) {
  const data = useMemo(() => {
    const dates: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) if (byDate.has(d)) dates.push(d);
    // Faturamento e diárias com preço das datas `ds`, vendidas até a antecedência L (reserva feita em D-L ou antes).
    const receita = (ds: DayPace[], L: number) => {
      let v = 0;
      let p = 0;
      for (const d of ds)
        for (const r of byDate.get(d.date) ?? []) {
          const x = revenueRow(r, L);
          if (x) {
            v += x.v;
            p += x.p;
          }
        }
      return { v, p };
    };
    const usd = (n: number) => `US$ ${Math.round(n)}`;
    return CURVE_LEADS.map((L, i) => {
      const ds = dates
        .map((d) => dayPace(model, byDate.get(d)!, d, base, L))
        .filter((d) => d.atual != null && d.esperada != null);
      const avg = (f: (d: DayPace) => number) =>
        ds.length ? Math.round((ds.reduce((x, d) => x + f(d), 0) / ds.length) * 1000) / 10 : null;
      // Diária média do que já estava vendido em D-L; e a do que foi vendido no trecho desde a antecedência anterior (mesmas datas).
      const ate = receita(ds, L);
      const prev = i > 0 ? CURVE_LEADS[i - 1]! : null;
      const antes = prev != null ? receita(ds, prev) : null;
      const tv = antes ? ate.v - antes.v : 0;
      const tp = antes ? ate.p - antes.p : 0;
      const acum = ate.p
        ? `já vendido até D-${L}: US$ ${Math.round(ate.v / ate.p)} (${ate.p} diárias)`
        : "";
      const trecho = antes
        ? tp > 0
          ? `${tp} diárias vendidas de D-${prev} a D-${L}`
          : `nada vendido de D-${prev} a D-${L}`
        : "vendido antes de D-90";
      return {
        label: `D-${L}`,
        atual: avg((d) => d.atual!),
        esperada: avg((d) => d.esperada!),
        // Barra = diária do trecho (em D-90, de tudo vendido até ali).
        diaria: antes
          ? tp > 0
            ? Math.round((tv / tp) * 100) / 100
            : null
          : ate.p
            ? Math.round((ate.v / ate.p) * 100) / 100
            : null,
        diariaTxt: [trecho, acum].filter(Boolean).join(" · "),
        n: ds.length,
      };
    });
  }, [model, byDate, from, to, base]);
  return (
    <PickupChart
      title="Curva de pickup do período"
      data={data}
      diaria
      note="Cada ponto usa só as datas do período que já alcançaram aquela antecedência na data-base; antecedências que ainda não chegaram ficam sem ocupação atual, sem previsão. A esperada de cada data é a do melhor dos 2 últimos anos (média da semana da data). Barras embaixo: diária média (preço pago) do que foi vendido em cada trecho, desde a antecedência anterior, para ver se a ocupação subiu com preço maior, igual ou menor."
    />
  );
}

export { PickupChart, type PickupPoint } from "@/components/precificacao/PickupChart";

function Detalhe({
  model,
  date,
  cat,
  byDate,
  base,
  bands,
  tol,
  tarifas,
  onClose,
  naFila,
}: {
  naFila?: React.ReactNode;
  model: PaceModel;
  date: string | null;
  cat: string;
  byDate: Map<string, PaceRow[]>;
  base: string;
  bands: GapBands;
  tol: Tolerancias;
  tarifas: Map<string, number>;
  onClose: () => void;
}) {
  const rows = useMemo(() => (date ? (byDate.get(date) ?? []) : []), [byDate, date]);
  const d = date ? dayPace(model, rows, date, base) : null;
  const precoVenda = date ? precoVendaAtual(rows, tarifas, date) : null;
  const leadTxt = d ? (d.closed ? "encerrada (D-0)" : `D-${d.lead}`) : "";
  return (
    <Sheet open={!!date} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full space-y-4 overflow-y-auto sm:max-w-[min(1280px,94vw)]">
        <SheetHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <SheetTitle>
              {date ? dataBR(date) : ""} · {cat === ALL ? "Todas as categorias" : cat} · {leadTxt}
            </SheetTitle>
            {d ? <EtiquetaFrota capacity={d.capacity} /> : null}
          </div>
          <SheetDescription>Data-base {dataBR(base)}</SheetDescription>
        </SheetHeader>
        {d && date ? (
          <DetalheData
            model={model}
            rows={rows}
            date={date}
            base={base}
            d={d}
            bands={bands}
            tol={tol}
            tarifa={precoVenda?.valor ?? null}
            precoVenda={precoVenda}
            todas={cat === ALL}
            rowsFor={(dt) => byDate.get(dt) ?? []}
            naFila={naFila}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
