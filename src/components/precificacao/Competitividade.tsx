import { useMemo, useState, type ReactNode } from "react";
import type { FocoDecisao } from "@/components/precificacao/foco";
import { Carregando } from "./Carregando";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ChevronDown, Info, SlidersHorizontal, X } from "lucide-react";
import { coletarPeriodo } from "@/lib/coleta-periodo.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { rateKey } from "@/lib/categoria";
import { useCompetitorSnapshots, useOurRates, type SnapshotRow } from "@/lib/competitive-data";
import {
  dailyOf,
  diffPct,
  latestOffers,
  preferDirect,
  totalOf,
  type Equivalence,
  type OurRate,
} from "@/lib/competitiveness";
import {
  addDays,
  ageDays,
  ageLabel,
  axisPos,
  buildCalendar,
  cellKey,
  comparacoesPorRetirada,
  collectionAges,
  confidenceOf,
  datesWithoutQuotes,
  distributionOf,
  pickupDates,
  positionOf,
  summarizeCategories,
  symmetricAxis,
  usVsThem,
  STALE_AFTER_DAYS,
  VIEW_BANDS,
  type CalendarCell,
  type CategorySummary,
  type Comparison,
  type Position,
  type QuoteView,
  type ViewBands,
} from "@/lib/competitiveness-view";
import { DEFAULT_BANDS, gapLevel, usePace } from "@/lib/occupancy-pace";
import { LEVEL } from "@/lib/pricing-format";
import { ChipsAcao } from "@/components/precificacao/ChipsAcao";
import { ACAO_TXT, DECISAO_PADRAO, type Decisao } from "@/lib/decisao";
import { contarAcoes, decisoesDaCelula, matrizDaFila } from "@/lib/decisao-apoio";
import { DEFAULT_CRIT, priorityRows } from "@/lib/prioridades";
import {
  MatrizOcupacaoPreco,
  celulaTxt,
  type CelulaSel,
} from "@/components/precificacao/MatrizOcupacaoPreco";
import { useDecisorPadrao } from "@/components/precificacao/decisor-padrao";
import { NaFila } from "@/components/precificacao/FilaDecisoes";
import { HistoricoPrecos } from "@/components/precificacao/HistoricoPrecos";
import { PeriodFilter } from "@/components/precificacao/PeriodFilter";
import type { Range } from "@/lib/pricing-range";

const ALL = "__all__";
const money = (v: number | null, currency: string) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency });
const money0 = (v: number | null, currency: string) =>
  v == null
    ? "—"
    : v.toLocaleString("pt-BR", { style: "currency", currency, maximumFractionDigits: 0 });
const pctAbs = (v: number) => `${Math.abs(v).toFixed(Math.abs(v) < 10 ? 1 : 0)}%`;
const pctSigned = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(0)}%`;
const EQ_LABEL: Record<Equivalence, string> = {
  equivalente: "Equivalente",
  parcial: "Parcialmente equivalente",
  nao_equivalente: "Não equivalente",
  nao_avaliada: "Não avaliada",
};
const ALERT_TEXT =
  "Verificar equivalência: diferença grande ou poucos concorrentes; confira se o modelo é equivalente e se o preço inclui as mesmas taxas.";
type Comp = Comparison<SnapshotRow>;
type Quote = QuoteView<SnapshotRow>;
type Sel = { date: string; category: string } | null;
type CompPoint = {
  competitor: string;
  vsUs: number;
  min: number;
  max: number;
  dailyMin: number;
  dailyMax: number;
  n: number;
  dates: number;
  excluded: boolean;
  only: { q: Quote; c: Comp } | null;
  newest: string;
  oldest: string;
};

const br = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const brShort = (iso: string) => iso.slice(5, 10).split("-").reverse().join("/");
const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;
/** "preços de hoje", "preços de 6 dias atrás", "preços de hoje a 6 dias atrás", "preços de 1 a 6 dias atrás". */
const idadePrecos = (novo: number, velho: number) => {
  const d = (n: number) => (n === 1 ? "1 dia" : `${n} dias`);
  if (velho === 0) return "preços de hoje";
  if (novo === velho) return `preços de ${d(velho)} atrás`;
  return `preços de ${novo === 0 ? "hoje" : novo} a ${d(velho)} atrás`;
};

/** Cores categóricas dos concorrentes (legíveis no tema escuro). 15 cores: cobre as locadoras diretas, as locais e as do
 * DiscoverCars sem repetir (só repete a partir do 16º concorrente). */
const COMP_COLORS = [
  "var(--cat-1)",
  "var(--cat-2)",
  "var(--cat-3)",
  "var(--cat-4)",
  "var(--cat-5)",
  "var(--cat-6)",
  "var(--cat-7)",
  "var(--cat-8)",
  "var(--cat-9)",
  "var(--cat-10)",
  "var(--cat-11)",
  "var(--cat-12)",
  "var(--cat-13)",
  "var(--cat-14)",
  "var(--cat-15)",
];
/** Cor fixa por locadora (pelo início do nome), para não mudar entre telas nem ficarem parecidas. */
const FIXED_COLORS: Record<string, string> = {
  alamo: "var(--cat-1)",
  allycar: "var(--cat-2)",
  avis: "var(--cat-3)",
  europcar: "var(--cat-4)",
  florida: "var(--cat-8)",
  national: "var(--cat-6)",
  sixt: "var(--cat-16)",
  up: "var(--cat-10)",
  budget: "var(--cat-15)",
  enterprise: "var(--cat-12)",
  hertz: "var(--cat-9)",
  thrifty: "var(--cat-13)",
  dollar: "var(--cat-14)",
};
const POS_TEXT: Record<Position, string> = {
  acima: "text-destructive",
  alinhado: "text-muted-foreground",
  abaixo: "text-success",
};

export function Competitividade({
  range,
  onRangeChange,
  onAbrirPrioridades,
  foco,
}: {
  range: Range;
  onRangeChange: (r: Range) => void;
  /** "Ver nas Prioridades": categoria (null = todas) e período. */
  onAbrirPrioridades?: ((category: string | null, range: Range) => void) | undefined;
  /** "Por quê?" do pilar Mercado: abre na categoria com a data selecionada. */
  foco?: FocoDecisao | null | undefined;
}) {
  const snaps = useCompetitorSnapshots();
  const pace = usePace();
  const rates = useOurRates();
  // A categoria aberta na tabela: concorrentes, dias, histórico e cotações dela.
  const [aberta, setAberta] = useState<string | null>(foco?.category ?? null);
  const [celula, setCelula] = useState<CelulaSel | null>(null);
  const [comp, setComp] = useState(ALL);
  const [bandsTela, setBands] = useState<ViewBands>(VIEW_BANDS);
  // "Alinhado" é a mesma faixa da fila (±5%): a cor do calendário nunca contradiz o sinal de mercado da decisão.
  const bands = useMemo<ViewBands>(
    () => ({ close: DECISAO_PADRAO.mercadoPct, significant: bandsTela.significant }),
    [bandsTela.significant],
  );
  const [staleAfter, setStaleAfter] = useState(STALE_AFTER_DAYS);
  // Vindo de um "por quê?" do pilar Mercado: a data da decisão já selecionada.
  const [selRaw, setSel] = useState<Sel>(
    foco ? { date: foco.date, category: foco.category } : null,
  );
  const coletar = useServerFn(coletarPeriodo);
  const [pedido, setPedido] = useState<string | null>(null);
  // Só a coleta mais recente de cada oferta: coletas repetidas ou antigas não aparecem como atuais.
  const rows = useMemo(() => preferDirect(latestOffers(snaps.data ?? [])), [snaps.data]);
  // Moeda da nossa tarifa (HQ): concorrentes só entram na referência se estiverem nela, sem conversão cambial.
  const moeda = (rates.data ?? [])[0]?.currency.toUpperCase() ?? "USD";
  const ours = useMemo(
    () =>
      new Map(
        (rates.data ?? []).map((r: OurRate) => [rateKey(r.pickupDate, r.category), r.dailyRate]),
      ),
    [rates.data],
  );
  const categorias = useMemo(
    () =>
      [
        ...(pace.data?.payload.categorias ?? [
          ...new Set((rates.data ?? []).map((r) => r.category)),
        ]),
      ].sort(),
    [pace.data, rates.data],
  );
  const now = useMemo(() => new Date().toISOString(), [snaps.data]);
  // O filtro é UMA locação: retirada em range.from, devolução em range.to.
  const duration = Math.max(
    1,
    Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86400000),
  );
  const lastNight = addDays(range.from, duration - 1);
  // Cada data de retirada do período com a MESMA régua da fila (criarPrecoDe): cotações que começam na data contra a nossa
  // diária da data. Calendário, banner, régua e tabela leem daqui; com "Todos" os concorrentes, o % é o da decisão.
  const comps: Comp[] = useMemo(
    () =>
      comparacoesPorRetirada({
        rows: rows.filter((r) => r.category && (comp === ALL || r.competitor === comp)),
        categories: categorias,
        from: range.from,
        to: lastNight,
        rateOf: (d, c) => ours.get(rateKey(d, c)),
        now,
        currency: moeda,
      }),
    [rows, comp, categorias, range.from, lastNight, ours, now, moeda],
  );
  const cells = useMemo(() => buildCalendar(comps, now, bands), [comps, now, bands]);
  // A decisão da fila (mesmo decisor padrão da Mesa, da Gestão e do registro diário) para cada noite × categoria do período:
  // o "% do mercado" e a matriz usam o número que a fila usou, não um cálculo desta aba.
  const fila = useDecisorPadrao(pace.data?.payload ?? null);
  const { decide: decideFila, model: modelFila } = fila;
  const hojeFila = pace.data?.payload.hoje ?? null;
  const decisoes = useMemo(() => {
    if (!decideFila || !modelFila || !hojeFila) return [] as Decisao[];
    return priorityRows(
      modelFila,
      hojeFila,
      {
        from: range.from,
        to: lastNight,
        category: null,
        minLead: 0,
        maxLead: 9999,
      },
      DEFAULT_CRIT,
    )
      .map((r) => decideFila(r))
      .filter((d): d is Decisao => d != null);
  }, [decideFila, modelFila, hojeFila, range.from, lastNight]);
  const filaPorCelula = useMemo(
    () => new Map(decisoes.map((d) => [cellKey(d.date, d.category), d])),
    [decisoes],
  );
  const matriz = useMemo(
    () => (fila.carregando || !decisoes.length ? null : matrizDaFila(decisoes)),
    [decisoes, fila.carregando],
  );
  if (snaps.isLoading || rates.isLoading) return <Carregando texto="Carregando…" />;
  if (snaps.error || rates.error)
    return (
      <Card className="p-6 text-sm text-destructive">Não foi possível carregar os dados.</Card>
    );
  if (!rows.length)
    return (
      <Card className="space-y-2 p-6 text-sm">
        <p className="font-medium">Nenhuma coleta de preços de concorrentes ainda.</p>
        <p className="text-muted-foreground">
          Os dados dos concorrentes ainda não estão disponíveis: nenhuma fonte foi importada. Nada é
          estimado nem preenchido. Importe uma planilha de coletas para ver o posicionamento de
          mercado.
          {(rates.data ?? []).length
            ? ""
            : " Nossa tarifa de tabela do HQ também ainda não foi publicada."}
        </p>
      </Card>
    );

  const concorrentes = [...new Set(rows.map((r) => r.competitor))].sort();
  const colorOf = (c: string) => {
    const k = Object.keys(FIXED_COLORS).find((n) => c.toLowerCase().startsWith(n));
    if (k) return FIXED_COLORS[k]!;
    const livres = COMP_COLORS.filter((x) => !Object.values(FIXED_COLORS).includes(x));
    const outros = concorrentes.filter(
      (n) => !Object.keys(FIXED_COLORS).some((k) => n.toLowerCase().startsWith(k)),
    );
    return livres[outros.indexOf(c) % livres.length]!;
  };
  const dates = pickupDates(range.from, lastNight);
  const summaries = summarizeCategories(comps);
  const porCat = new Map(summaries.map((x) => [x.category, x]));
  const dist = distributionOf(summaries, bands);
  const used = comps.flatMap((c) => c.quotes.filter((q) => q.reason == null));
  const ages = collectionAges(
    used.map((q) => q.row.collectedAt),
    now,
  );
  const nComp = new Set(used.map((q) => q.row.competitor)).size;
  // A matriz filtra a tabela: só as categorias com datas naquela situação, e só as ações dessas datas.
  const dsVis = celula ? decisoesDaCelula(decisoes, celula) : decisoes;
  const dsPorCat = new Map<string, Decisao[]>();
  for (const d of dsVis) dsPorCat.set(d.category, [...(dsPorCat.get(d.category) ?? []), d]);
  // Mais caras que o mercado primeiro; sem cotação, no fim.
  const linhas = categorias
    .filter((c) => (celula ? dsPorCat.has(c) : porCat.has(c) || dsPorCat.has(c)))
    .sort((a, b) => (porCat.get(b)?.pct ?? -Infinity) - (porCat.get(a)?.pct ?? -Infinity));
  const pontos = pontosRegua(comps);
  const extent = Math.min(EIXO_MAX, symmetricAxis([...pontos.values()].flat().map((p) => p.vsUs)));

  const retirada = range.from;
  const devolucao = range.to;
  const pedirColeta = async () => {
    setPedido("Pedindo a coleta…");
    try {
      const r = await coletar({ data: { retirada, devolucao } });
      setPedido(
        r.ok
          ? `Coleta de ${br(retirada)} a ${br(devolucao)} pedida: leva alguns minutos; recarregue a página depois.`
          : `Não foi possível pedir a coleta: ${r.error}`,
      );
    } catch (e) {
      setPedido(`Não foi possível pedir a coleta: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <TooltipProvider delayDuration={100}>
      <div className="space-y-4">
        <Card className="flex flex-wrap items-end gap-x-4 gap-y-3 p-4">
          <PeriodFilter
            label="Retirada → devolução"
            from={range.from}
            to={range.to}
            onChange={(from, to) => from && to && from <= to && onRangeChange({ from, to })}
          >
            <Filtro
              label="Concorrente"
              value={comp}
              onChange={setComp}
              options={concorrentes}
              all="Todos"
            />
          </PeriodFilter>
          <Ajustes
            bands={bands}
            setBands={setBands}
            staleAfter={staleAfter}
            setStaleAfter={setStaleAfter}
          />
        </Card>

        {(rates.data ?? []).length === 0 ? (
          <Card className="p-3 text-sm text-muted-foreground">
            Nossa tarifa de tabela do HQ ainda não foi publicada: sem ela não há comparação, só os
            preços dos concorrentes.
          </Card>
        ) : null}

        <Card className="grid gap-x-8 gap-y-4 p-4 lg:grid-cols-[1fr_24rem]">
          <div className="space-y-2">
            {summaries.length ? (
              <>
                <p className="text-2xl font-semibold">
                  <span className="text-destructive">
                    {plural(dist.acima, "categoria cara", "categorias caras")}
                  </span>
                  , {dist.alinhado} na média e{" "}
                  <span className="text-success">{plural(dist.abaixo, "barata", "baratas")}</span>
                </p>
                <p className="text-sm text-muted-foreground">
                  {[
                    dist.topAcima.length
                      ? `Mais caras que o mercado: ${dist.topAcima.map((c) => `${c.category} ${pctSigned(c.pct)}`).join(", ")}`
                      : "",
                    dist.topAbaixo.length
                      ? `Mais baratas: ${dist.topAbaixo.map((c) => `${c.category} ${pctSigned(c.pct)}`).join(", ")}`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ") || `Todas dentro de ±${bands.close}% do mercado.`}
                </p>
              </>
            ) : (
              <>
                <p className="text-2xl font-semibold text-muted-foreground">
                  Sem comparação no período
                </p>
                <p className="text-sm text-muted-foreground">
                  Falta cotação válida dos concorrentes ou a nossa tarifa nestas datas.
                </p>
              </>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {ages ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span>
                      <Selo tone={ages.oldest > staleAfter ? "amber" : "muted"}>
                        {idadePrecos(ages.newest, ages.oldest)}
                      </Selo>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    A coleta diária cota cada data de retirada uma vez por semana, então até 7 dias
                    é normal (entram no mercado coletas de até 9).
                  </TooltipContent>
                </Tooltip>
              ) : null}
              <Selo tone={nComp < 3 ? "amber" : "muted"}>
                {plural(nComp, "concorrente", "concorrentes")}
                {nComp < 3 ? " · confiança baixa" : ""}
              </Selo>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="outline" onClick={pedirColeta}>
                    Buscar preço novo: {brShort(retirada)} → {brShort(devolucao)}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  Pede agora aos concorrentes a cotação desta locação exata (retirada {br(retirada)}
                  , devolução {br(devolucao)}). Leva alguns minutos.
                </TooltipContent>
              </Tooltip>
              {pedido ? <span className="text-xs text-muted-foreground">{pedido}</span> : null}
            </div>
          </div>
          {matriz ? (
            <MatrizOcupacaoPreco
              cells={matriz.cells}
              sel={celula}
              onSel={(c) => {
                setCelula(c);
                setAberta(null);
              }}
            />
          ) : fila.carregando && pace.data ? (
            <p className="text-xs text-muted-foreground">Carregando a fila das Prioridades…</p>
          ) : null}
        </Card>

        <Card className="p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">Categoria por categoria</h2>
            <InfoTip>
              Cada data de retirada compara a nossa diária com a mediana das cotações de 7 diárias
              que começam nela; a diferença é a média dos dias, o mesmo % que a fila usa, e por isso
              pode não ser a conta exata entre as colunas Nós e Mercado. Alinhado = ±{bands.close}%.
              Na régua, cada ponto é uma locadora e o centro somos nós: à direita, mais caras; à
              esquerda, mais baratas. Clique numa categoria para abrir.
            </InfoTip>
            {celula ? (
              <button
                type="button"
                onClick={() => setCelula(null)}
                className="inline-flex items-center gap-1 rounded-full bg-primary/30 px-2 py-0.5 text-xs"
              >
                {celulaTxt(celula)} <X className="size-3" aria-label="Limpar filtro" />
              </button>
            ) : null}
            <span className="ml-auto text-xs text-muted-foreground">
              Retiradas de {brShort(range.from)} a {brShort(lastNight)}
            </span>
          </div>
          <div
            className={`hidden border-b border-border pb-1 text-xs text-muted-foreground md:grid ${COLUNAS}`}
          >
            <span>Categoria</span>
            <span className="text-right">Nós</span>
            <span className="text-right">Mercado</span>
            <span className="text-right" title="Média da diferença de cada dia">
              Diferença
            </span>
            <span className="text-center">mais baratas ← nós → mais caras</span>
            <span>Ocupação</span>
            <span>Na fila</span>
            <span />
          </div>
          {linhas.map((c) => {
            const x = porCat.get(c);
            const ds = dsPorCat.get(c) ?? [];
            const gaps = ds.map((d) => d.gapPp).filter((g): g is number => g != null);
            const gap = gaps.length ? gaps.reduce((a, g) => a + g, 0) / gaps.length : null;
            const on = aberta === c;
            return (
              <div key={c} className="border-b border-border last:border-0">
                <div
                  onClick={() => {
                    setAberta(on ? null : c);
                    setSel(null);
                  }}
                  className={`cursor-pointer py-2.5 text-sm hover:bg-muted/40 ${COLUNAS}`}
                >
                  <button
                    type="button"
                    aria-expanded={on}
                    className="col-span-3 flex items-center gap-1 text-left font-medium md:col-span-1"
                  >
                    {c}
                    {x?.alert ? <AlertTip /> : null}
                  </button>
                  <span className="tabular-nums md:text-right">
                    <Rotulo>Nós</Rotulo>
                    {money0(x?.ours ?? null, moeda)}
                  </span>
                  <span className="tabular-nums md:text-right">
                    <Rotulo>Mercado</Rotulo>
                    {money0(x?.median ?? null, moeda)}
                  </span>
                  <span
                    className={`font-medium tabular-nums md:text-right ${x ? POS_TEXT[positionOf(x.pct, bands)!] : "text-muted-foreground"}`}
                  >
                    <Rotulo>Diferença</Rotulo>
                    {x ? pctSigned(x.pct) : "—"}
                  </span>
                  <div className="col-span-3 md:col-span-1">
                    <LinhaRegua
                      pontos={pontos.get(c) ?? []}
                      mediana={x?.medianVsUs ?? null}
                      extent={extent}
                      moeda={moeda}
                      colorOf={colorOf}
                      now={now}
                    />
                  </div>
                  <span
                    className={`text-xs tabular-nums ${gap == null ? "text-muted-foreground" : LEVEL[gapLevel(gap, DEFAULT_BANDS)].text}`}
                  >
                    {gap == null
                      ? "sem base"
                      : Math.round(gap) === 0
                        ? "no esperado"
                        : `${Math.abs(Math.round(gap))} p.p. ${gap < 0 ? "abaixo" : "acima"}`}
                  </span>
                  <div className="col-span-2 md:col-span-1">
                    <ChipsAcao acoes={contarAcoes(ds)} />
                  </div>
                  <ChevronDown
                    aria-hidden
                    className={`hidden size-4 text-muted-foreground transition-transform md:block ${on ? "rotate-180" : ""}`}
                  />
                </div>
                {on ? (
                  <DetalheCategoria
                    key={c}
                    categoria={c}
                    comps={comps.filter((k) => k.category === c)}
                    cells={cells}
                    dates={dates}
                    sel={selRaw?.category === c ? selRaw.date : null}
                    onSel={(d) => setSel(d ? { date: d, category: c } : null)}
                    filaDe={(d) => filaPorCelula.get(cellKey(d, c))}
                    moeda={moeda}
                    now={now}
                    bands={bands}
                    colorOf={colorOf}
                    mesInicial={range.from}
                    onAbrirPrioridades={
                      onAbrirPrioridades
                        ? (d) =>
                            onAbrirPrioridades(c, {
                              from: d ?? range.from,
                              to: d ?? lastNight,
                            })
                        : undefined
                    }
                  />
                ) : null}
              </div>
            );
          })}
          {!linhas.length ? (
            <p className="py-3 text-sm text-muted-foreground">Nenhuma categoria neste recorte.</p>
          ) : null}
        </Card>
      </div>
    </TooltipProvider>
  );
}

function QuoteDetails({
  q,
  c,
  moeda,
  now,
  extra,
}: {
  q: Quote;
  c: Comp;
  moeda: string;
  now: string;
  extra?: ReactNode;
}) {
  const r = q.row;
  const cur = r.currency.toUpperCase();
  return (
    <div className="space-y-0.5">
      <div className="font-medium">
        {r.competitor} · {r.sourceCategory ?? "—"}
      </div>
      {r.taxesIncluded ? (
        <div className="text-warning">
          Preço com taxas: o site deste concorrente só mostra o valor com taxas incluídas
        </div>
      ) : null}
      <div>
        {c.category} · retirada {br(c.date)} → {br(c.returnDate)}
      </div>
      <div>
        Diária {money(dailyOf(r), cur)} · reserva final {money(totalOf(r), cur)}
        {c.ours != null ? ` · nossa diária ${money(c.ours, moeda)}` : ""}
      </div>
      {extra}
      <div>
        Base:{" "}
        {r.composta
          ? `composta (${r.base?.map((b) => b.split(" → ").map(br).join(" → ")).join("; ")})`
          : r.cotadaPara
            ? `cotação da retirada de ${br(r.cotadaPara)}, a mais próxima pesquisada na Rentcars`
            : "cotação exata"}
      </div>
      <div>
        {EQ_LABEL[r.equivalence]} · {r.source} · coleta {br(r.collectedAt)} (
        {ageLabel(ageDays(r.collectedAt, now))})
      </div>
      {q.reason ? <div className="font-medium">Fora da mediana: {q.reason}</div> : null}
    </div>
  );
}

function Selo({ tone, children }: { tone: "amber" | "muted"; children: ReactNode }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-xs ${
        tone === "amber"
          ? "border-warning/50 bg-warning/15 text-warning"
          : "border-border bg-muted text-muted-foreground"
      }`}
    >
      {children}
    </span>
  );
}

function InfoTip({ children }: { children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label="Mais informações" className="text-muted-foreground">
          <Info className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-sm">{children}</TooltipContent>
    </Tooltip>
  );
}

function AlertTip() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span aria-label="Verificar equivalência" className="text-warning">
          <AlertTriangle className="size-3.5" />
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{ALERT_TEXT}</TooltipContent>
    </Tooltip>
  );
}

/** Grade da tabela de categorias: empilha no celular, 8 colunas no computador. */
const COLUNAS =
  "grid grid-cols-3 items-center gap-x-3 gap-y-1.5 md:grid-cols-[minmax(8rem,1.2fr)_4.5rem_4.5rem_4.5rem_minmax(10rem,2fr)_6rem_minmax(9rem,1.4fr)_1rem]";
/** A régua para em ±100%: uma locadora muito cara espremia todas as outras no centro (o valor real fica no balão). */
const EIXO_MAX = 100;

function Rotulo({ children }: { children: ReactNode }) {
  return (
    <span className="block text-xs font-normal text-muted-foreground md:hidden">{children}</span>
  );
}

/** Um ponto por concorrente em cada categoria: mediana das cotações dele no escopo, com o menor e o maior. */
function pontosRegua(scope: Comp[]): Map<string, CompPoint[]> {
  const points = new Map<string, CompPoint[]>();
  const byKey = new Map<string, { q: Quote; c: Comp }[]>();
  for (const c of scope)
    for (const q of c.quotes)
      if (q.vsUs != null) {
        const k = `${c.category}|${q.row.competitor}`;
        byKey.set(k, [...(byKey.get(k) ?? []), { q, c }]);
      }
  for (const [k, all] of byKey) {
    const [category, competitor] = k.split("|") as [string, string];
    const valid = all.filter((x) => x.q.reason == null);
    const base = valid.length ? valid : all;
    const vs = base.map((x) => x.q.vsUs!).sort((a, b) => a - b);
    const mid = vs.length >> 1;
    const med = vs.length % 2 ? vs[mid]! : (vs[mid - 1]! + vs[mid]!) / 2;
    const daily = base.map((x) => dailyOf(x.q.row)!).sort((a, b) => a - b);
    const newest = base
      .map((x) => x.q.row.collectedAt)
      .sort()
      .at(-1)!;
    const oldest = base.map((x) => x.q.row.collectedAt).sort()[0]!;
    points.set(category, [
      ...(points.get(category) ?? []),
      {
        competitor,
        vsUs: med,
        min: vs[0]!,
        max: vs.at(-1)!,
        dailyMin: daily[0]!,
        dailyMax: daily.at(-1)!,
        n: base.length,
        dates: new Set(base.map((x) => x.c.date)).size,
        excluded: !valid.length,
        only: base.length === 1 ? base[0]! : null,
        newest,
        oldest,
      },
    ]);
  }
  return points;
}

function LinhaRegua({
  pontos,
  mediana,
  extent,
  moeda,
  colorOf,
  now,
}: {
  pontos: CompPoint[];
  mediana: number | null;
  extent: number;
  moeda: string;
  colorOf: (c: string) => string;
  now: string;
}) {
  const left = (v: number) => `${axisPos(v, extent) * 100}%`;
  return (
    <div className="relative mx-1.5 h-6">
      <div className="absolute left-0 right-0 top-1/2 border-t border-border" />
      <div className="absolute top-0 h-6 w-px bg-foreground/70" style={{ left: left(0) }} />
      {mediana != null ? (
        <div
          className="absolute top-0.5 h-5 w-[3px] -translate-x-1/2 rounded bg-muted-foreground"
          style={{ left: left(mediana) }}
          title={`Mediana do mercado: ${pctSigned(mediana)} contra a nossa diária`}
        />
      ) : null}
      {pontos.map((p) => (
        <Tooltip key={p.competitor}>
          <TooltipTrigger asChild>
            <span className={p.excluded ? "opacity-25" : ""}>
              {p.max > p.min ? (
                <span
                  className="absolute top-1/2 h-0.5 -translate-y-1/2 rounded"
                  style={{
                    left: left(p.min),
                    width: `calc(${left(p.max)} - ${left(p.min)})`,
                    background: colorOf(p.competitor),
                    opacity: 0.45,
                  }}
                />
              ) : null}
              <span
                className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background"
                style={{ left: left(p.vsUs), background: colorOf(p.competitor) }}
              />
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-sm">
            {p.only ? (
              <>
                <div className="mb-0.5">{pctSigned(p.vsUs)} contra a nossa diária da data</div>
                <QuoteDetails q={p.only.q} c={p.only.c} moeda={moeda} now={now} />
              </>
            ) : (
              <div className="space-y-0.5">
                <div className="font-medium">{p.competitor}</div>
                <div>
                  {pctSigned(p.vsUs)} contra nossa diária (mediana de{" "}
                  {plural(p.dates, "data de retirada", "datas de retirada")})
                </div>
                <div>
                  Diária de {money(p.dailyMin, moeda)} a {money(p.dailyMax, moeda)} (
                  {pctSigned(p.min)} a {pctSigned(p.max)})
                </div>
                <div className="text-muted-foreground">
                  Cotações de {ageLabel(ageDays(p.newest, now))} a{" "}
                  {ageLabel(ageDays(p.oldest, now))}
                  {p.excluded ? " · fora da mediana" : ""}
                </div>
              </div>
            )}
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/** Uma categoria aberta: quem está em volta do nosso preço, dia a dia, como mudou e as cotações. */
function DetalheCategoria({
  categoria,
  comps,
  cells,
  dates,
  sel,
  onSel,
  filaDe,
  moeda,
  now,
  bands,
  colorOf,
  mesInicial,
  onAbrirPrioridades,
}: {
  categoria: string;
  comps: Comp[];
  cells: Map<string, CalendarCell>;
  dates: string[];
  sel: string | null;
  onSel: (d: string | null) => void;
  filaDe: (date: string) => Decisao | undefined;
  moeda: string;
  now: string;
  bands: ViewBands;
  colorOf: (c: string) => string;
  mesInicial: string;
  onAbrirPrioridades?: ((date: string | null) => void) | undefined;
}) {
  const [verCotacoes, setVerCotacoes] = useState(false);
  const escopo = sel ? comps.filter((c) => c.date === sel) : comps;
  const resumo = summarizeCategories(escopo)[0];
  const precos = [...(pontosRegua(escopo).get(categoria) ?? [])].sort((a, b) => a.vsUs - b.vsUs);
  const semCotacao = dates.filter((d) => cells.get(cellKey(d, categoria))?.empty !== false);
  const cotacoes = cotacoesUnicas(escopo);
  const decisao = sel ? filaDe(sel) : undefined;
  return (
    <div className="space-y-5 border-t border-border bg-muted/20 px-3 py-4">
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">
            Quem está em volta do nosso preço{sel ? ` em ${brShort(sel)}` : ""}
          </h3>
          {precos.length && resumo ? (
            <ul className="text-sm">
              {[
                ...precos.filter((p) => p.vsUs < 0),
                null,
                ...precos.filter((p) => p.vsUs >= 0),
              ].map((p) =>
                p ? (
                  <li
                    key={p.competitor}
                    className={`flex items-center gap-2 py-1 ${p.excluded ? "opacity-45" : ""}`}
                    title={p.excluded ? "Fora da mediana" : undefined}
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{ background: colorOf(p.competitor) }}
                    />
                    <span className="min-w-0 flex-1 truncate">{p.competitor}</span>
                    <span className="tabular-nums">
                      {money0(p.dailyMin, moeda)}
                      {Math.round(p.dailyMax) !== Math.round(p.dailyMin)
                        ? ` a ${money0(p.dailyMax, moeda)}`
                        : ""}
                    </span>
                    <span className="w-14 text-right tabular-nums text-muted-foreground">
                      {pctSigned(p.vsUs)}
                    </span>
                  </li>
                ) : (
                  <li
                    key="nos"
                    className="flex items-center gap-2 rounded bg-primary/30 px-2 py-1 font-semibold"
                  >
                    <span className="flex-1">Nós</span>
                    <span className="tabular-nums">{money0(resumo.ours, moeda)}</span>
                    <span className="w-12" />
                  </li>
                ),
              )}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Sem cotação ou sem a nossa tarifa.</p>
          )}
        </section>
        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            Dia a dia
            <InfoTip>
              Nossa diária contra a mediana do mercado em cada data de retirada. Vermelho: mais
              caros; verde: mais baratos; cinza: alinhados (±{bands.close}%). Pontos: número de
              locadoras (1, 2, 3 ou mais). Clique num dia para ver só ele.
            </InfoTip>
          </h3>
          <div className="flex flex-wrap gap-1">
            {dates
              .filter((d) => !semCotacao.includes(d))
              .map((d) => (
                <CelulaDia
                  key={d}
                  date={d}
                  cell={cells.get(cellKey(d, categoria))!}
                  sel={sel === d}
                  onClick={() => onSel(sel === d ? null : d)}
                  moeda={moeda}
                  fila={filaDe(d)}
                />
              ))}
          </div>
          {semCotacao.length ? (
            <p className="text-xs text-muted-foreground" title={semCotacao.map(brShort).join(", ")}>
              {plural(semCotacao.length, "data sem cotação", "datas sem cotação")}: nelas a fila
              também fica sem mercado.
            </p>
          ) : null}
          {sel ? <NaFila ds={decisao ? [decisao] : []} moeda={moeda} /> : null}
          {onAbrirPrioridades ? (
            <button
              type="button"
              className="text-xs font-medium text-link hover:underline"
              onClick={() => onAbrirPrioridades(sel)}
            >
              Decidir nas Prioridades →
            </button>
          ) : null}
        </section>
      </div>

      <HistoricoPrecos
        categorias={[categoria]}
        categoriaInicial={categoria}
        mesInicial={mesInicial}
        moeda={moeda}
        colorOf={colorOf}
      />

      {cotacoes.length ? (
        <section className="space-y-2">
          <button
            type="button"
            aria-expanded={verCotacoes}
            onClick={() => setVerCotacoes((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-link hover:underline"
          >
            <ChevronDown
              className={`size-3.5 transition-transform ${verCotacoes ? "rotate-180" : ""}`}
              aria-hidden
            />
            {verCotacoes ? "Esconder cotações" : `Ver as ${cotacoes.length} cotações usadas`}
          </button>
          {verCotacoes ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 font-normal">Locadora</th>
                    <th className="font-normal">Modelo</th>
                    <th className="font-normal">Diária deles</th>
                    <th className="font-normal">Nós × eles</th>
                    <th className="font-normal">Retiradas</th>
                    <th className="font-normal">Coleta</th>
                  </tr>
                </thead>
                <tbody>
                  {cotacoes.map(({ q, c, datas }) => {
                    const r = q.row;
                    const vs = usVsThem(diffPct(c.ours ?? 0, dailyOf(r)), bands);
                    return (
                      <Tooltip key={`${r.competitor}|${r.sourceCategory}|${dailyOf(r)}|${c.ours}`}>
                        <TooltipTrigger asChild>
                          <tr className={`border-t border-border ${q.reason ? "opacity-45" : ""}`}>
                            <td className="py-1 pr-2">
                              <span
                                className="mr-1.5 inline-block size-2 rounded-full"
                                style={{ background: colorOf(r.competitor) }}
                              />
                              {r.competitor}
                              {r.taxesIncluded ? (
                                <span className="ml-1.5 rounded bg-warning/15 px-1 text-xs text-warning">
                                  com taxas
                                </span>
                              ) : null}
                            </td>
                            <td className="pr-2">{r.sourceCategory ?? "—"}</td>
                            <td className="pr-2 tabular-nums">
                              {r.available === false
                                ? "Indisponível"
                                : money(dailyOf(r), r.currency.toUpperCase())}
                            </td>
                            <td className={`pr-2 ${vs.position ? POS_TEXT[vs.position] : ""}`}>
                              {vs.text}
                            </td>
                            <td className="pr-2 tabular-nums" title={datas.map(brShort).join(", ")}>
                              {datas.length === 1
                                ? brShort(datas[0]!)
                                : `${datas.length} datas, ${brShort(datas[0]!)} a ${brShort(datas.at(-1)!)}`}
                            </td>
                            <td className="text-muted-foreground">
                              {ageLabel(ageDays(r.collectedAt, now))}
                            </td>
                          </tr>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-sm">
                          <QuoteDetails q={q} c={c} moeda={moeda} now={now} />
                        </TooltipContent>
                      </Tooltip>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/** Mesma locadora, modelo e diária (contra a mesma diária nossa) em várias datas viram uma linha só, da coleta mais nova. */
function cotacoesUnicas(scope: Comp[]): { q: Quote; c: Comp; datas: string[] }[] {
  const m = new Map<string, { q: Quote; c: Comp; datas: string[] }>();
  for (const c of scope)
    for (const q of c.quotes) {
      const k = `${q.row.competitor}|${q.row.sourceCategory}|${dailyOf(q.row)}|${c.ours}|${q.reason}`;
      const cur = m.get(k);
      const datas = [...new Set([...(cur?.datas ?? []), c.date])].sort();
      const nova = !cur || q.row.collectedAt > cur.q.row.collectedAt;
      m.set(k, { ...(nova ? { q, c } : { q: cur.q, c: cur.c }), datas });
    }
  return [...m.values()].sort(
    (a, b) => (dailyOf(a.q.row) ?? Infinity) - (dailyOf(b.q.row) ?? Infinity),
  );
}

function cellClass(c: CalendarCell | undefined) {
  if (!c || c.empty) return "border border-dashed border-border text-muted-foreground/50";
  if (c.position === "acima")
    return c.strong ? "bg-destructive/80 text-white" : "bg-destructive/30";
  if (c.position === "abaixo") return c.strong ? "bg-success/80 text-white" : "bg-success/30";
  return "bg-muted text-muted-foreground";
}

function CelulaDia({
  date,
  cell,
  sel,
  onClick,
  moeda,
  fila,
}: {
  date: string;
  cell: CalendarCell;
  sel: boolean;
  onClick: () => void;
  moeda: string;
  fila: Decisao | undefined;
}) {
  const dots = Math.min(3, cell.n);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-pressed={sel}
          onClick={onClick}
          className={`flex h-12 w-12 flex-col items-center justify-center gap-0.5 rounded text-xs tabular-nums leading-none ${cellClass(cell)} ${
            sel ? "outline outline-2 outline-foreground" : ""
          }`}
        >
          <span className="opacity-80">{brShort(date)}</span>
          <span className="font-semibold">{cell.pct != null ? pctSigned(cell.pct) : "·"}</span>
          <span className="flex gap-0.5">
            {Array.from({ length: dots }, (_, i) => (
              <span key={i} className="size-1 rounded-full bg-current opacity-70" />
            ))}
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent className="space-y-0.5">
        <div>
          Nossa diária {money(cell.ours, moeda)} · mediana {money(cell.median, moeda)}
        </div>
        <div>
          {plural(cell.n, "concorrente", "concorrentes")} · confiança {confidenceOf(cell.n)}
          {cell.ageDays != null ? ` · coleta ${ageLabel(cell.ageDays)}` : ""}
        </div>
        {fila ? <div>Na fila: {ACAO_TXT[fila.acao]}</div> : null}
      </TooltipContent>
    </Tooltip>
  );
}

function Ajustes(p: {
  bands: ViewBands;
  setBands: (b: ViewBands) => void;
  staleAfter: number;
  setStaleAfter: (n: number) => void;
}) {
  const num = (v: string, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const field = (label: string, value: number, set: (v: string) => void) => (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <Input
        type="number"
        className="h-8 w-20"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="ml-auto">
          <SlidersHorizontal className="mr-1 size-4" />
          Ajustes
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-2">
        <p className="text-xs text-muted-foreground">
          Alinhado: ±{p.bands.close}%, a mesma faixa da fila (fixa, para a cor nunca contradizer a
          decisão).
        </p>
        {field("Significativo a partir de ±%", p.bands.significant, (v) =>
          p.setBands({ ...p.bands, significant: num(v, 0, 100, p.bands.significant) }),
        )}
        {field("Coleta antiga após (dias)", p.staleAfter, (v) =>
          p.setStaleAfter(num(v, 0, 30, p.staleAfter)),
        )}
      </PopoverContent>
    </Popover>
  );
}

function Filtro({
  label,
  value,
  onChange,
  options,
  all,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  all: string;
}) {
  return (
    <label className="space-y-1 text-sm">
      <span className="block text-muted-foreground">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{all}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}
