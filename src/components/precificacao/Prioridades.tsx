import { usePadraoAceite } from "@/components/precificacao/SeuPadrao";
import { decisaoDoBloco } from "@/lib/padrao-aceite";
import { useCallback, useEffect, useMemo, useState } from "react";
import { perfisPreco } from "@/lib/meta-faturamento";
import type { AbrirPorque, PilarNome } from "@/components/precificacao/foco";
import { Carregando } from "./Carregando";
import { AlertTriangle, Lightbulb, ChevronLeft, ChevronRight, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { Ajuda, AjudaItem } from "@/components/precificacao/Ajuda";
import { PeriodFilter } from "@/components/precificacao/PeriodFilter";
import { normCategoria, rateKey } from "@/lib/categoria";
import { usePromocoesAereas } from "@/components/precificacao/usePromocoesAereas";
import { useDemandaPreco } from "@/components/precificacao/useDemandaPreco";
import { TODAS } from "@/lib/demanda-preco";
import type { PickupCategoria } from "@/lib/decisao";
import { DetalheData, EtiquetaFrota } from "@/components/precificacao/DetalheData";
import { TOL_PADRAO } from "@/lib/preco-analise";
import { JANELAS, JANELA_TXT } from "@/lib/captura-categoria";
import {
  analisarMesa,
  avisoRepetindo,
  datasAcima,
  precoMinimo,
  previsoes,
} from "@/lib/dinheiro-mesa";
import {
  DecisaoDaData,
  FilaDecisoes,
  ResumoDecisoes,
  type InfoDia,
} from "@/components/precificacao/FilaDecisoes";
import {
  agruparColetas,
  criarDecisor,
  criarPrecoDe,
  mapaMetaNossas,
  mapaNossas,
} from "@/lib/decisao-pipeline";
import { useRegrasPrecificacao } from "@/lib/regras-precificacao";
import { sugerirAjustes } from "@/lib/ajustes-regras";
import { calibrar } from "@/lib/resultado-decisoes";
import { registrosInferidos } from "@/lib/padrao-aceite";
import { useAvaliacoes } from "@/components/precificacao/ResultadoDecisoes";
import { Link } from "@tanstack/react-router";
import { useRegistrarSugestoes } from "@/components/precificacao/registro-sugestoes";
import {
  agruparBlocos,
  calendarioAcoes,
  COR_ACAO,
  GRUPOS,
  GRUPO_TXT,
  decidirHoje,
  NIVEL_TXT,
  type GrupoAcao,
  resumoDia,
  nivelDe,
  type Decisao,
} from "@/lib/decisao";
import { dataBR, gapTxt, pct } from "@/lib/pricing-format";
import {
  JANELA_COLETAS_DIAS,
  useCompetitorSnapshots,
  useOurRateFreshness,
  useOurRates,
  type SnapshotRow,
} from "@/lib/competitive-data";
import { DEFAULT_PRICE_BANDS, dailyOf, type Equivalence } from "@/lib/competitiveness";
import {
  BENCH_LEVEL_LABEL,
  ESPERADA_ESTATISTICA,
  EVENT_LABEL,
  addDays,
  buildModel,
  daysBetween,
  dayPace,
  DEFAULT_BANDS,
  usePace,
  type PaceModel,
  type PaceRow,
  anosAnteriores,
} from "@/lib/occupancy-pace";
import { captureCurve, captureInfo, type CaptureInfo } from "@/lib/capture";
import { formatLastUpdate } from "@/lib/pricing-forecast";
import { ACAO_ATE, ACAO_DE, todayIso, type Range } from "@/lib/pricing-range";
import {
  DEFAULT_CRIT,
  MARKET_BUCKETS,
  MARKET_LABEL,
  NO_PRICE,
  acompanhamento,
  JANELA_LABEL,
  JANELA_ORDEM,
  janelaRange,
  TENDENCIA_LABEL,
  fatos,
  priorityRows,
  rhythmPooled,
  type Confianca,
  type CritConfig,
  type HistCtx,
  type PriceCtx,
  type PriorityRow,
  type Rhythm,
  type Janela,
  type MarketBucket,
} from "@/lib/prioridades";

/** Linha do recorte: ocupação (Gestão) e preço. Ação e nível vêm da decisão. */
type LinhaBase = PriorityRow & { price: PriceCtx };
/** A linha aberta no detalhe, com ritmo e captura. */
type LinhaTela = LinhaBase & { ritmo: Rhythm | null; capture: CaptureInfo | null };

const ALL = "__all__";
const mercB = (d: Decisao | null): MarketBucket =>
  !d || d.sinalMerc === "sem-mercado" ? "sem-dados" : d.sinalMerc;

const PAGE = 24;
/** Faixas de antecedência em ordem crescente, só com os Ds (sem os nomes das janelas). */
const leadBands = (c: CritConfig) => {
  const rangeLabel = (j: Janela) => (j === "plan" ? `D-${c.leadPlan} ou mais` : janelaRange(j, c));
  const faixas = [
    {
      key: "acao",
      min: ACAO_DE,
      max: ACAO_ATE,
      label: `D-${ACAO_DE} a D-${ACAO_ATE} (janela de ação)`,
    },
    { key: "curto", min: 0, max: c.leadRecup - 1, label: rangeLabel("curto") },
    { key: "recup", min: c.leadRecup, max: c.leadInterv - 1, label: rangeLabel("recup") },
    { key: "p60", min: c.leadInterv, max: 400, label: `D-${c.leadInterv} ou mais` },
    { key: "interv", min: c.leadInterv, max: c.leadAtenc - 1, label: rangeLabel("interv") },
    { key: "atenc", min: c.leadAtenc, max: c.leadStrat - 1, label: rangeLabel("atenc") },
    { key: "estrat", min: c.leadStrat, max: c.leadPlan - 1, label: rangeLabel("estrat") },
    { key: "plan", min: c.leadPlan, max: 400, label: rangeLabel("plan") },
  ].sort((a, b) => a.min - b.min || b.max - a.max);
  return [{ key: "all", label: "Todas as antecedências", min: 0, max: 400 }, ...faixas];
};
const CONF_LABEL: Record<Confianca, string> = { alta: "Alta", media: "Média", baixa: "Baixa" };
const EQ_LABEL: Record<Equivalence, string> = {
  equivalente: "Equivalente",
  parcial: "Parcialmente equivalente",
  nao_equivalente: "Não equivalente",
  nao_avaliada: "Não avaliada",
};
const money = (v: number | null, cur: string) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: cur });
const pctTxt = (v: number | null) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);
const weekday = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
const rowKey = (r: { date: string; category: string }) => `${r.date}|${r.category}`;
export function Prioridades({
  range,
  onRangeChange,
  categoriaInicial,
  detalheInicial,
  onPorque,
}: {
  range: Range;
  onRangeChange: (r: Range) => void;
  /** Abre já filtrada nesta categoria (link "Conferir já" da aba Dinheiro na mesa). */
  categoriaInicial?: string | null;
  /** Abre já com o detalhe desta data × categoria (`data|categoria`), na volta de um "por quê?". */
  detalheInicial?: string | null;
  /** "Por quê?" de um pilar: a categoria filtrada agora (null = todas) vai junto para o caminho de volta. */
  onPorque?:
    | ((pilar: PilarNome, d: { date: string; category: string }, cat: string | null) => void)
    | undefined;
}) {
  const q = usePace();
  // Pedidas já aqui, junto com a ocupação (o Painel só monta depois dela): tudo chega em paralelo, não em fila.
  useCompetitorSnapshots();
  useOurRates();
  useRegrasPrecificacao();
  useDemandaPreco();
  if (q.isLoading) return <Carregando texto="Carregando…" />;
  if (q.error || !q.data)
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        Sem dados de ocupação para calcular prioridades (rode ritmo.py --publicar em
        scripts/precificacao).
      </Card>
    );
  return (
    <Painel
      payload={q.data.payload}
      geradoEm={q.data.generated_at}
      vivoEm={q.data.vivoEm}
      range={range}
      onRangeChange={onRangeChange}
      categoriaInicial={categoriaInicial ?? null}
      detalheInicial={detalheInicial ?? null}
      onPorque={onPorque}
    />
  );
}

function Painel({
  payload,
  geradoEm,
  vivoEm,
  range,
  onRangeChange,
  categoriaInicial,
  detalheInicial,
  onPorque,
}: {
  payload: NonNullable<ReturnType<typeof usePace>["data"]>["payload"];
  geradoEm: string;
  vivoEm: string | null;
  range: Range;
  onRangeChange: (r: Range) => void;
  categoriaInicial: string | null;
  detalheInicial: string | null;
  onPorque?:
    | ((pilar: PilarNome, d: { date: string; category: string }, cat: string | null) => void)
    | undefined;
}) {
  const snaps = useCompetitorSnapshots();
  const rates = useOurRates();
  const regras = useRegrasPrecificacao();
  const nossaColeta = useOurRateFreshness();
  const [cat, setCat] = useState(categoriaInicial ?? ALL);
  // 4º pilar da decisão: pickup da categoria no mês vs ano anterior (mesma análise da aba Demanda & Preço).
  const demanda = useDemandaPreco();
  const pickupPorCatMes = useMemo(() => {
    const m = new Map<string, PickupCategoria>();
    for (const p of demanda.dados?.pk ?? [])
      if (p.categoria !== TODAS && p.razao != null && p.otbAnoAnterior != null)
        m.set(`${normCategoria(p.categoria)}|${p.mes}`, {
          razao: p.razao,
          otb: p.otb,
          otbAnoAnterior: p.otbAnoAnterior,
        });
    return m;
  }, [demanda.dados]);
  const perfis = useMemo(() => perfisPreco(demanda.dados?.rs ?? []), [demanda.dados]);
  // Preço com 1 motorista adicional e 1 bebê conforto (alguns concorrentes cobram): desligado = só o preço do veículo.
  const [comExtras, setComExtras] = useState(false);
  const [leadKey, setLeadKey] = useState("all");
  // Faixa livre: quando o período escolhido não coincide com nenhuma faixa pronta, a antecedência vira "D-x a D-y".
  const [custom, setCustom] = useState<{ min: number; max: number } | null>(null);
  const [urgF, setUrgF] = useState<string>(ALL);
  const [mktF, setMktF] = useState<string>(ALL);
  // Ação, janela, mercado e extras ficam recolhidos: a barra com 7 controles pesava a primeira tela.
  const [maisFiltros, setMaisFiltros] = useState(false);
  const [crit, setCrit] = useState<CritConfig>(DEFAULT_CRIT);
  // Muda a cada filtro: os grupos do ranking voltam ao tamanho inicial.
  const [filtroVersao, setFiltroVersao] = useState(0);
  const setShown = (_: number) => setFiltroVersao((v) => v + 1);
  const [selKey, setSelKey] = useState<string | null>(detalheInicial);
  const porque: AbrirPorque | undefined = onPorque
    ? (pilar, d) => onPorque(pilar, d, cat === ALL ? null : cat)
    : undefined;
  const [month, setMonth] = useState<string | null>(null);

  // Antecedência atual: a data-base é sempre hoje (nunca se compara uma data em D-49 com a ocupação histórica de D-7).
  const base = payload.hoje;
  const model = useMemo(() => buildModel(payload, ESPERADA_ESTATISTICA), [payload]);
  // O ritmo recente (reservas novas na semana) é comparado com o histórico típico (média), não com o melhor registro.
  const modelRitmo = useMemo(() => buildModel(payload, "media"), [payload]);
  const bands = [
    ...leadBands(crit),
    ...(leadKey === "custom" && custom
      ? [
          {
            key: "custom",
            label: `D-${custom.min} a D-${custom.max}`,
            min: custom.min,
            max: custom.max,
          },
        ]
      : []),
  ];
  const lead = bands.find((b) => b.key === leadKey) ?? bands[0]!;
  // O período de retirada acompanha a antecedência escolhida: D-60+ = retiradas de base+60 até o fim da base de ocupação.
  // "Todas" = de hoje até a última data da base (o padrão ao abrir).
  const periodoDaFaixa = (b: { min: number; max: number }): Range => ({
    from: addDays(base, b.min),
    to: b.max >= 400 ? payload.ate : addDays(base, Math.min(b.max, daysBetween(base, payload.ate))),
  });
  const aplicarAntecedencia = (key: string) => {
    setLeadKey(key);
    const b = bands.find((x) => x.key === key);
    if (b) onRangeChange(periodoDaFaixa(b));
  };
  // Mudar o período muda a antecedência: o mesmo intervalo, lido a partir da data de referência. Se coincide com uma faixa pronta,
  // seleciona a faixa; senão, cria a faixa livre "D-x a D-y".
  const ajustarAntecedencia = (r: Range) => {
    const min = Math.max(0, daysBetween(base, r.from));
    const max = Math.max(min, daysBetween(base, r.to));
    const aberto = r.to >= payload.ate;
    const hit = leadBands(crit).find(
      (b) => b.min === min && (b.max >= 400 ? aberto : b.max === max),
    );
    if (hit) setLeadKey(hit.key);
    else {
      setCustom({ min, max: aberto ? Math.max(max, 400) : max });
      setLeadKey("custom");
    }
  };
  const aplicarPeriodo = (r: Range) => {
    onRangeChange(r);
    ajustarAntecedencia(r);
    setShown(PAGE);
  };
  // Ao abrir, o período manda (padrão: de hoje até a última data da base): a antecedência se ajusta a ele, não o contrário.
  useEffect(() => {
    ajustarAntecedencia(range);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const nFiltrosExtras = [urgF !== ALL, mktF !== ALL, comExtras].filter(Boolean).length;
  const moeda = (rates.data ?? [])[0]?.currency.toUpperCase() ?? "USD";
  const ours = useMemo(() => mapaNossas(rates.data ?? [], comExtras), [rates.data, comExtras]);
  // Coletas de concorrência agrupadas por data × categoria.
  const groups = useMemo(
    () => agruparColetas(snaps.data ?? [], comExtras),
    [snaps.data, comExtras],
  );
  const now = useMemo(() => new Date().toISOString(), []);
  // Última coleta de cada concorrente esperado (uma fonte parada não pode ficar escondida pela outra).
  const fontes = useMemo(() => {
    const ult = new Map<string, string>();
    for (const r of snaps.data ?? [])
      if (!ult.get(r.competitor) || r.collectedAt > ult.get(r.competitor)!)
        ult.set(r.competitor, r.collectedAt);
    // As de coleta automática sempre aparecem (parada há mais de 10 dias some das coletas carregadas: vira "sem coleta").
    const auto = new Set<string>(FONTES_AUTOMATICAS);
    return [
      ...FONTES_AUTOMATICAS.map((n) => ({ nome: n, iso: ult.get(n) ?? null, automatica: true })),
      { nome: "Nosso site", iso: nossaColeta.data ?? null, automatica: true },
      ...[...ult]
        // Fora as automáticas, só as da Rentcars (DiscoverCars e coletas diretas antigas não aparecem).
        .filter(([n]) => !auto.has(n) && /\(rentcars\)/i.test(n))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([nome, iso]) => ({ nome, iso, automatica: false })),
    ];
  }, [snaps.data, nossaColeta.data]);
  const priceOf = useMemo(
    () =>
      criarPrecoDe({ ours, meta: mapaMetaNossas(rates.data ?? []), groups, now, moeda, comExtras }),
    [ours, rates.data, groups, now, moeda, comExtras],
  );

  // Tudo o que a decisão usa já chegou? Antes disso nada é calculado: cada fonte que chegava refazia a conta de todas as datas.
  const pronto = !snaps.isLoading && !rates.isLoading && !demanda.isLoading && !regras.isLoading;
  // Linhas do recorte (data × categoria). Nível e ação vêm só da decisão; ritmo e captura são lidos só no detalhe aberto.
  const linhas = useMemo(
    () =>
      priorityRows(
        model,
        base,
        {
          from: range.from,
          to: range.to,
          category: cat === ALL ? null : cat,
          minLead: lead.min,
          maxLead: lead.max,
        },
        crit,
      ),
    // `lead` é recriado a cada render: o que importa são os limites.
    [model, base, range.from, range.to, cat, lead.min, lead.max, crit],
  );
  const base_rows = useMemo(
    () => (pronto ? linhas.map((r) => ({ ...r, price: priceOf(r.date, r.category) })) : []),
    [pronto, linhas, priceOf],
  );
  const mesa = useMemo(() => analisarMesa(payload), [payload]);
  const minimos = useMemo(() => precoMinimo(mesa, payload), [mesa, payload]);
  // Lição da aba Dinheiro na mesa por categoria × mês: entra na decisão (as duas abas não se contradizem) e vira aviso.
  const prevMesa = useMemo(() => previsoes(mesa, payload), [mesa, payload]);
  // Por data: Subir pelo prêmio só se a própria data está acima do ritmo normal (e o mês não desacelerou); senão, "não baixar".
  const prevPorMes = useMemo(
    () => new Map(prevMesa.map((x) => [`${x.licao.category}|${x.licao.mes}`, x])),
    [prevMesa],
  );
  // Promoções aéreas na data de ida: viram etiqueta nos cards da fila (espere mais procura).
  const promo = usePromocoesAereas(range);
  const promoDatas = useMemo(() => new Set((promo.data ?? []).map((r) => r.ida)), [promo.data]);
  // Registro diário das sugestões (aba Resultados): mesma conta, configuração padrão, sem os filtros desta tela.
  useRegistrarSugestoes({
    pronto: snaps.isSuccess && rates.isSuccess && !demanda.isLoading && !regras.isLoading,
    regras: regras.data,
    minimos,
    model,
    base,
    rates: rates.data,
    snaps: snaps.data,
    prevPorMes,
    pickupPorCatMes,
    perfis,
  });
  const repetindo = useMemo(
    () =>
      prevMesa
        .filter((x) => x.acao.tipo === "repetindo" && x.sit)
        .map((x) => ({
          category: x.licao.category,
          mes: x.licao.mes,
          texto: avisoRepetindo(x.licao.anos.length, x.sit!.pp, x.licao.premio),
          datas: datasAcima(x.sit),
        })),
    [prevMesa],
  );
  // Decisão de cada data × categoria (ocupação da Gestão, faixa ótima da Faixa de preço, mercado da Competitividade); com cache.
  const decisaoDe = useMemo(
    () =>
      criarDecisor({
        model,
        base,
        priceOf,
        now,
        prevPorMes,
        pickupPorCatMes,
        perfis,
        viz: { raio: crit.vizRaio, frac: crit.vizFrac },
        regras: regras.data,
        minimos,
      }),
    [
      model,
      base,
      priceOf,
      now,
      prevPorMes,
      pickupPorCatMes,
      perfis,
      crit.vizRaio,
      crit.vizFrac,
      regras.data,
      minimos,
    ],
  );
  // Só para explicar um recorte vazio: quantas datas existem se a antecedência não filtrasse.
  const semFiltroAntecedencia = useMemo(
    () =>
      base_rows.length
        ? base_rows.length
        : priorityRows(
            model,
            base,
            {
              from: range.from,
              to: range.to,
              category: cat === ALL ? null : cat,
              minLead: 0,
              maxLead: 400,
            },
            crit,
          ).length,
    [base_rows, model, base, range, cat, crit],
  );
  const rows = useMemo(
    () =>
      base_rows.filter((r) => {
        const d = decisaoDe(r);
        return (
          (urgF === ALL || (d != null && (d.captura?.janela ?? null) === urgF)) &&
          (mktF === ALL || mercB(d) === mktF)
        );
      }),
    [base_rows, urgF, mktF, decisaoDe],
  );
  // O calendário filtra a fila.
  const [filtroDia, setFiltroDia] = useState<string | null>(null);
  const filaRows = useMemo(
    () =>
      rows.filter((r) => {
        if (filtroDia && r.date !== filtroDia) return false;
        return true;
      }),
    [rows, filtroDia],
  );
  // Ocupação de cada data para o "ver dia a dia" (nível e vizinhança vêm da própria decisão).
  const infoPorDia = useMemo(
    () => new Map(base_rows.map((r) => [`${r.category}|${r.date}`, r])),
    [base_rows],
  );
  const infoDia = useCallback(
    (category: string, date: string): InfoDia | undefined => {
      const r = infoPorDia.get(`${category}|${date}`);
      return r
        ? {
            atual: r.atual,
            esperada: r.esperada,
            gap: r.gap,
            hoje:
              r.atual != null && r.capacity
                ? { vendidos: Math.round(r.atual * r.capacity), frota: r.capacity }
                : null,
            anos: anosAnteriores(model, date, category, base),
          }
        : undefined;
    },
    [infoPorDia, model, base],
  );
  const blocos = useMemo(
    () => agruparBlocos(filaRows.map(decisaoDe).filter((d): d is Decisao => d != null)),
    [filaRows, decisaoDe],
  );
  // A resposta do topo é do período inteiro: escolher um dia no calendário filtra só a fila.
  const registradas = usePadraoAceite().data?.registros;
  // Os números do topo são do que falta decidir: o que já foi decidido sai, como na fila.
  const { blocosPeriodo, jaDecididas } = useMemo(() => {
    const todos = agruparBlocos(rows.map(decisaoDe).filter((d): d is Decisao => d != null));
    const pendentes = todos.filter((b) => !decisaoDoBloco(b, registradas ?? []));
    return {
      blocosPeriodo: pendentes,
      jaDecididas:
        decidirHoje(todos, todos.length).length - decidirHoje(pendentes, pendentes.length).length,
    };
  }, [rows, decisaoDe, registradas]);
  const resumoDecisoes = useMemo(() => resumoDia(blocosPeriodo), [blocosPeriodo]);
  const dinheiroPorCategoria = useMemo(() => {
    const m = new Map<string, { category: string; valor: number; n: number }>();
    for (const b of decidirHoje(blocosPeriodo, blocosPeriodo.length)) {
      const x = m.get(b.category) ?? { category: b.category, valor: 0, n: 0 };
      m.set(b.category, { ...x, valor: x.valor + b.emJogo, n: x.n + 1 });
    }
    return [...m.values()].filter((x) => x.valor >= 0.5).sort((a, b) => b.valor - a.valor);
  }, [blocosPeriodo]);
  // Sugestões de ajuste das regras (aba Regras): só aviso, nada muda sem o clique lá.
  const { avs: avaliacoes } = useAvaliacoes();
  // O padrão de aceite aprende também pelo que a tarifa mostrou (seguida ou não), sem depender de clique.
  const inferidos = useMemo(() => registrosInferidos(avaliacoes, base), [avaliacoes, base]);
  const ajustesRegras = useMemo(
    () => sugerirAjustes(calibrar(avaliacoes), regras.data, regras.data?._ignoradas ?? {}),
    [avaliacoes, regras.data],
  );

  const filtroTxt = [filtroDia ? dataBR(filtroDia) : null].filter(Boolean).join(" · ");
  const byDate = useMemo(
    () => calendarioAcoes(rows.map(decisaoDe).filter((d): d is Decisao => d != null)),
    [rows, decisaoDe],
  );
  const sel = useMemo<LinhaTela | null>(() => {
    const r = selKey ? base_rows.find((x) => rowKey(x) === selKey) : undefined;
    if (!r) return null;
    const pr = model.byKey.get(rowKey(r));
    return {
      ...r,
      ritmo: pr ? rhythmPooled(modelRitmo, r.date, r.category, base, crit) : null,
      capture: pr ? captureInfo(modelRitmo, pr, r.date, base) : null,
    };
  }, [selKey, base_rows, model, modelRitmo, base, crit]);

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-end gap-x-4 gap-y-3 p-4">
        <PeriodFilter
          from={range.from}
          to={range.to}
          onChange={(from, to) => from && to && from <= to && aplicarPeriodo({ from, to })}
          actions={<CritConfigPopover crit={crit} onChange={setCrit} />}
          ajuda={<AjudaPeriodo />}
        >
          <FilterSelect
            label="Antecedência atual"
            ajuda={<AjudaAntecedencia crit={crit} />}
            value={leadKey}
            onChange={(v) => (aplicarAntecedencia(v), setShown(PAGE))}
            options={bands.map((l) => [l.key, l.label] as [string, string])}
          />
          <FilterSelect
            label="Categoria"
            ajuda={<AjudaCategoria />}
            value={cat}
            onChange={(v) => (setCat(v), setShown(PAGE))}
            options={[
              [ALL, "Todas as categorias"],
              ...payload.categorias.map((c) => [c, c] as [string, string]),
            ]}
          />
          <Button
            type="button"
            variant={nFiltrosExtras ? "secondary" : "outline"}
            size="sm"
            className="self-end"
            aria-expanded={maisFiltros}
            onClick={() => setMaisFiltros((v) => !v)}
          >
            {maisFiltros ? "Menos filtros" : "Mais filtros"}
            {nFiltrosExtras ? ` (${nFiltrosExtras})` : ""}
          </Button>
          {maisFiltros ? (
            <div className="flex basis-full flex-wrap items-end gap-x-4 gap-y-3 border-t border-border pt-3">
              <FilterSelect
                label="Janela de ação"
                value={urgF}
                onChange={(v) => (setUrgF(v), setShown(PAGE))}
                options={[
                  [ALL, "Todas"],
                  ...JANELAS.map((n) => [n, JANELA_TXT[n]] as [string, string]),
                ]}
              />
              <FilterSelect
                label="Situação de mercado"
                ajuda={<AjudaMercado />}
                value={mktF}
                onChange={(v) => (setMktF(v), setShown(PAGE))}
                options={[
                  [ALL, "Todas"],
                  ...MARKET_BUCKETS.map((m) => [m, MARKET_LABEL[m]] as [string, string]),
                ]}
              />
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <Checkbox
                  checked={comExtras}
                  onCheckedChange={(v) => (setComExtras(v === true), setShown(PAGE))}
                />
                <span>Incluir motorista adicional e bebê conforto</span>
                <AjudaExtras />
              </label>
            </div>
          ) : null}
        </PeriodFilter>
      </Card>

      {!(snaps.isLoading || nossaColeta.isLoading) ? (
        <AvisoDadosParados fontes={fontes} geradoEm={geradoEm} />
      ) : null}

      {!pronto ? (
        <Card className="p-6 text-sm text-muted-foreground">
          Carregando cotações de mercado e a nossa tarifa… a fila aparece em seguida (sem elas, as
          decisões sairiam incompletas).
        </Card>
      ) : base_rows.length === 0 ? (
        <RecorteVazio
          todas={semFiltroAntecedencia}
          leadKey={leadKey}
          range={range}
          base={base}
          crit={crit}
          onTodas={() => aplicarAntecedencia("all")}
          onProximos={() =>
            aplicarPeriodo({ from: addDays(base, crit.leadInterv), to: addDays(base, 180) })
          }
        />
      ) : (
        <>
          <ResumoDecisoes
            r={resumoDecisoes}
            moeda={moeda}
            decididas={jaDecididas}
            porCategoria={dinheiroPorCategoria}
            onCategoria={(c) => (setCat((x) => (x === c ? ALL : c)), setShown(PAGE))}
          >
            <CriticalityCalendar
              range={range}
              byDate={byDate}
              month={month}
              setMonth={setMonth}
              selected={filtroDia}
              onPick={(d) => setFiltroDia((f) => (f === d ? null : d))}
            />
          </ResumoDecisoes>
          {ajustesRegras.length ? (
            <Link
              to="/precificacao"
              search={{ aba: "regras" }}
              className="block rounded-md border border-warning/60 bg-warning/10 px-3 py-2 text-sm text-warning hover:text-warning"
            >
              <Lightbulb className="mr-1 inline size-3.5 align-text-bottom" aria-hidden />
              {ajustesRegras.length === 1 ? "1 sugestão" : `${ajustesRegras.length} sugestões`} de
              ajuste nas regras, com base nos resultados das decisões:{" "}
              {ajustesRegras.map((a) => `${a.titulo} ${a.de}% → ${a.para}%`).join(" · ")}. Ver na
              aba Regras →
            </Link>
          ) : null}

          <FilaDecisoes
            blocos={blocos}
            moeda={moeda}
            onOpen={(d) => setSelKey(`${d.date}|${d.category}`)}
            tarifaEm={nossaColeta.data ?? null}
            minimos={minimos}
            repetindo={repetindo}
            promoDatas={promoDatas}
            filtroAtivo={filtroTxt || null}
            onLimparFiltro={() => setFiltroDia(null)}
            infoDia={infoDia}
            onPorque={porque}
            inferidos={inferidos}
          />
        </>
      )}

      <StatusDados
        base={base}
        geradoEm={geradoEm}
        vivoEm={vivoEm}
        fontes={fontes}
        temCancelamentos={payload.versao >= 3 && payload.linhas.some((l) => l.x && l.x.length > 0)}
        coletasCarregando={snaps.isLoading || nossaColeta.isLoading}
        total={base_rows.length}
        aposFiltros={rows.length}
        comBenchmark={base_rows.filter((r) => r.gap != null).length}
      />

      <Detalhe
        row={sel}
        decisao={sel ? decisaoDe(sel) : null}
        siblings={sel ? rows.filter((r) => r.date === sel.date) : []}
        onSwitch={(r) => setSelKey(rowKey(r))}
        onClose={() => setSelKey(null)}
        model={model}
        modelRitmo={modelRitmo}
        base={base}
        crit={crit}
        groups={groups}
        moeda={moeda}
        comExtras={comExtras}
        onPorque={porque}
      />
    </div>
  );
}

/**
 * Concorrentes da coleta automática (2x ao dia: .github/workflows/coleta-concorrentes.yml, FONTES_PROPRIAS do monitor.py).
 * Os demais (DiscoverCars, que é pago, e coletas manuais) aparecem só como informação, sem alerta.
 */
const FONTES_AUTOMATICAS = ["UP Rent a Car", "Allycar", "Florida Rental Car"] as const;

/** Idade de um dado: até 26 h em dia; até 50 h atrasado; acima, parado. */
function nivelIdade(iso: string | null): "ok" | "atrasado" | "parado" {
  if (!iso) return "parado";
  const h = (Date.now() - Date.parse(iso)) / 3600000;
  return h <= 26 ? "ok" : h <= 50 ? "atrasado" : "parado";
}
const txtIdade = (iso: string) => {
  const h = Math.max(0, (Date.now() - Date.parse(iso)) / 3600000);
  return h < 48 ? `há ${Math.round(h)} h` : `há ${Math.round(h / 24)} dias`;
};
const COR_IDADE = {
  ok: "text-success",
  atrasado: "text-warning",
  parado: "text-destructive",
} as const;

const diasAtras = (iso: string) =>
  Math.max(
    0,
    Math.round(
      (Date.parse(`${todayIso()}T00:00:00Z`) - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) /
        86400000,
    ),
  );

/** Aviso no topo quando um dado de coleta automática parou (mais de 50 h): no rodapé ele passava despercebido. */
function AvisoDadosParados({
  fontes,
  geradoEm,
}: {
  fontes: { nome: string; iso: string | null; automatica: boolean }[];
  geradoEm: string;
}) {
  const parados = [
    ...(nivelIdade(geradoEm) === "parado" ? [`Histórico da ocupação (${txtIdade(geradoEm)})`] : []),
    ...fontes
      .filter((f) => f.automatica && nivelIdade(f.iso) === "parado")
      .map((f) => `${f.nome} (${f.iso ? txtIdade(f.iso) : `mais de ${JANELA_COLETAS_DIAS} dias`})`),
  ];
  if (!parados.length) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm text-warning">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <p>
        <b>Dados parados:</b> {parados.join(" · ")}. Sem coleta recente, essa fonte não entra (ou
        entra velha) na posição de mercado e nas sugestões. Detalhes na saúde dos dados, no fim da
        página.
      </p>
    </div>
  );
}

/** Datas e atualizações separadas: referência da análise, geração dos dados de ocupação e última coleta de concorrentes. */
function StatusDados({
  base,
  geradoEm,
  vivoEm,
  fontes,
  temCancelamentos,
  coletasCarregando,
  total,
  aposFiltros,
  comBenchmark,
}: {
  base: string;
  /** Publicação diária (histórico e cancelamentos). */
  geradoEm: string;
  /** Leitura ao vivo das reservas; null = sem leitura ao vivo, vale a publicação. */
  vivoEm: string | null;
  fontes: { nome: string; iso: string | null; automatica: boolean }[];
  temCancelamentos: boolean;
  coletasCarregando: boolean;
  total: number;
  aposFiltros: number;
  comBenchmark: number;
}) {
  const defasagem = diasAtras(base);
  const velhas =
    !coletasCarregando && fontes.some((f) => f.automatica && nivelIdade(f.iso) !== "ok");
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">
        Dados:{" "}
        <span className={COR_IDADE[nivelIdade(vivoEm ?? geradoEm)]}>
          ocupação {vivoEm ? "ao vivo" : txtIdade(geradoEm)}
        </span>
        {defasagem > 0 || velhas ? (
          <span className="text-warning">
            {defasagem > 0 ? ` · reservas até ${dataBR(base)}` : ""}
            {velhas ? " · há coleta de mercado atrasada" : ""}
          </span>
        ) : null}
      </summary>
      <div className="mt-2 space-y-1">
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <span>
            Referência da análise: <b className="text-foreground">{dataBR(base)}</b> (antecedências
            contadas a partir dessa data)
          </span>
          <span>
            Ocupação{vivoEm ? " ao vivo, lida" : " atualizada"} em:{" "}
            <b className="text-foreground">{formatLastUpdate(vivoEm ?? geradoEm)}</b>
          </span>
        </div>
        {defasagem > 0 ? (
          <p className="text-warning">
            Dados de ocupação defasados: a posição das reservas é de {defasagem} dia
            {defasagem > 1 ? "s" : ""} atrás. A análise não reflete reservas feitas desde então.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium text-foreground">Saúde dos dados:</span>
          <span className={COR_IDADE[nivelIdade(geradoEm)]}>
            Histórico e cancelamentos {txtIdade(geradoEm)}
          </span>
          <span className={temCancelamentos ? COR_IDADE.ok : COR_IDADE.atrasado}>
            Cancelamentos {temCancelamentos ? "publicados" : "ausentes no relatório"}
          </span>
          {coletasCarregando ? (
            <span>coletas: carregando…</span>
          ) : (
            <>
              {fontes
                .filter((f) => f.automatica)
                .map((f) => (
                  <span key={f.nome} className={COR_IDADE[nivelIdade(f.iso)]}>
                    {f.nome}{" "}
                    {f.iso ? txtIdade(f.iso) : `sem coleta há mais de ${JANELA_COLETAS_DIAS} dias`}
                  </span>
                ))}
              {fontes.some((f) => !f.automatica) ? (
                <span title="Rentcars (busca manual no navegador): não gera alerta.">
                  Rentcars:{" "}
                  {fontes
                    .filter((f) => !f.automatica)
                    .map((f) => `${f.nome} ${f.iso ? txtIdade(f.iso) : "—"}`)
                    .join(" · ")}
                </span>
              ) : null}
            </>
          )}
        </div>
        {velhas ? (
          <p className="text-warning">
            Há coleta automática com mais de 26 h (ou sem registro): a comparação de mercado pode
            estar desatualizada. Coletas com mais de 9 dias não entram no posicionamento.
          </p>
        ) : null}
        <p>
          Ocupação esperada = o melhor dos 2 últimos anos (o de maior faturamento por carro), na
          mesma semana e na mesma antecedência. É uma meta, não uma previsão.
        </p>
        {total > 0 ? (
          <p>
            {total} combinações de data × categoria no período ({comBenchmark} com benchmark)
            {aposFiltros !== total
              ? `; ${aposFiltros} após os filtros de criticidade e mercado`
              : ""}
            .
          </p>
        ) : null}
      </div>
    </details>
  );
}

function RecorteVazio({
  todas,
  leadKey,
  range,
  base,
  crit,
  onTodas,
  onProximos,
}: {
  todas: number;
  leadKey: string;
  range: Range;
  base: string;
  crit: CritConfig;
  onTodas: () => void;
  onProximos: () => void;
}) {
  const porAntecedencia = leadKey !== "all" && todas > 0;
  return (
    <Card className="space-y-3 p-6 text-sm">
      <p className="font-medium">Nenhuma data no recorte selecionado.</p>
      {porAntecedencia ? (
        <p className="text-muted-foreground">
          Há {todas} combinações de data × categoria em {dataBR(range.from)} a {dataBR(range.to)},
          mas nenhuma na antecedência escolhida
          {leadKey === "p60"
            ? ` (D-${crit.leadInterv} ou mais): o período está a menos de ${crit.leadInterv} dias de ${dataBR(base)}`
            : ""}
          .
        </p>
      ) : (
        <p className="text-muted-foreground">
          Não há datas futuras com ocupação carregada entre {dataBR(range.from)} e{" "}
          {dataBR(range.to)} para a categoria escolhida (a base de ocupação é de {dataBR(base)}).
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {porAntecedencia ? (
          <Button size="sm" variant="outline" onClick={onTodas}>
            Mostrar todas as antecedências
          </Button>
        ) : null}
        <Button size="sm" variant="outline" onClick={onProximos}>
          Ver os próximos meses (D-{crit.leadInterv} em diante)
        </Button>
      </div>
    </Card>
  );
}

function AjudaCalendario() {
  return (
    <Ajuda titulo="Calendário de ações">
      <p>
        Cada dia é uma data de retirada, colorida pela <b>ação mais urgente</b> entre as categorias
        do recorte (Manter só quando todas mantêm). Clique no dia para filtrar a fila.
      </p>
      <AjudaItem nome="Azul">Baixar</AjudaItem>
      <AjudaItem nome="Verde">Subir</AjudaItem>
      <AjudaItem nome="Âmbar">Revisar canais e demanda (não mexer no preço)</AjudaItem>
      <AjudaItem nome="Cinza tracejado">Verificar dados (sem mercado e sem histórico)</AjudaItem>
      <AjudaItem nome="Sem cor de fundo">Manter</AjudaItem>
      <p>Dias sem número destacado estão fora do período, dos filtros ou sem sinal de ocupação.</p>
    </Ajuda>
  );
}

function AjudaPeriodo() {
  return (
    <Ajuda titulo="Período de retirada">
      <p>
        Datas em que o cliente retira o veículo. A análise avalia cada data de retirada futura do
        período.
      </p>
      <p>
        Está ligado à antecedência: mudar o período ajusta a antecedência e escolher uma
        antecedência ajusta o período.
      </p>
    </Ajuda>
  );
}

function AjudaAntecedencia({ crit }: { crit: CritConfig }) {
  return (
    <Ajuda titulo="Antecedência atual">
      <p>
        Quantos dias faltam, hoje, para a retirada (D-60 = faltam 60 dias). Quanto mais longe, mais
        tempo para influenciar a demanda; perto da retirada entra pouca reserva nova.
      </p>
      {JANELA_ORDEM.slice()
        .reverse()
        .map((j) => (
          <AjudaItem key={j} nome={janelaRange(j, crit)}>
            {JANELA_LABEL[j].toLowerCase()}
          </AjudaItem>
        ))}
      <p>
        A tela abre em todas as antecedências, de hoje até a última data analisada. Para ver só a
        janela de ação, escolha D-{ACAO_DE} a D-{ACAO_ATE}: antes de D-{ACAO_DE} quase todas as
        reservas já entraram e o preço pouco muda o resultado; até D-{ACAO_ATE} estão as datas em
        “Agora” e “Última chance” da maioria das categorias. As faixas são editáveis em “Níveis”.
      </p>
    </Ajuda>
  );
}

function AjudaCategoria() {
  return (
    <Ajuda titulo="Categoria">
      <p>Categoria de veículo do nosso catálogo (ex.: Midsize SUV).</p>
      <p>
        Ocupação esperada, captura de reservas e preços de concorrentes são sempre comparados dentro
        da mesma categoria.
      </p>
    </Ajuda>
  );
}

function AjudaExtras() {
  return (
    <Ajuda titulo="Motorista adicional e bebê conforto">
      <p>
        Alguns concorrentes cobram motorista adicional e bebê conforto (ou cadeirinha); outros não.
        Por padrão os preços são só os do veículo (sem taxas e seguros).
      </p>
      <p>
        Marcado, soma 1 motorista adicional e 1 bebê conforto ao preço de cada concorrente (valor
        único ou por diária, como cobrado na data) e ao nosso (hoje grátis), para comparar o custo
        equivalente.
      </p>
      <p>
        Cotações antigas, que não leram os extras, usam o último valor lido do mesmo concorrente e
        aparecem como “estimados” (premissa: ele cobra o mesmo valor). Concorrente sem nenhuma
        leitura de extras fica de fora enquanto a opção estiver marcada: não se presume que seja
        grátis. As coletas novas leem os extras na própria data.
      </p>
    </Ajuda>
  );
}

function AjudaMercado() {
  const { close, significant } = DEFAULT_PRICE_BANDS;
  return (
    <Ajuda titulo="Situação de mercado">
      <p>
        Nossa tarifa comparada com a mediana dos concorrentes para a mesma data e categoria (coletas
        dos últimos 9 dias, na mesma moeda). Por padrão compara só o preço do veículo; marque
        “Incluir motorista adicional e bebê conforto” para somar esses extras, que alguns
        concorrentes cobram.
      </p>
      <AjudaItem nome="Acima do mercado">
        nossa tarifa está mais de {close}% acima da mediana.
      </AjudaItem>
      <AjudaItem nome="Alinhada ao mercado">dentro de ±{close}% da mediana.</AjudaItem>
      <AjudaItem nome="Abaixo do mercado">
        nossa tarifa está mais de {close}% abaixo da mediana.
      </AjudaItem>
      <AjudaItem nome="Sem dados de mercado">
        nenhum concorrente comparável (ou sem nossa tarifa): nenhuma posição é assumida.
      </AjudaItem>
      <p>
        Mais de {significant}% de diferença é tratado como desvio forte. Com 1 ou 2 concorrentes, ou
        ofertas só parcialmente equivalentes, a comparação é de baixa confiança e aparece como
        “(parcial)”.
      </p>
    </Ajuda>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  ajuda,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
  ajuda?: React.ReactNode;
}) {
  return (
    <label className="space-y-1 text-sm">
      <span className="flex items-center gap-1 text-muted-foreground">
        {label}
        {ajuda}
      </span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([v, l]) => (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

const monthOf = (iso: string) => iso.slice(0, 7);
const addMonth = (m: string, n: number) => {
  const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

function CriticalityCalendar({
  range,
  byDate,
  month,
  setMonth,
  selected,
  onPick,
}: {
  range: Range;
  byDate: ReturnType<typeof calendarioAcoes>;
  month: string | null;
  setMonth: (m: string) => void;
  selected: string | null;
  onPick: (date: string) => void;
}) {
  const first = monthOf(range.from);
  const last = monthOf(range.to);
  const m = month && month >= first && month <= last ? month : first;
  const [y, mo] = [Number(m.slice(0, 4)), Number(m.slice(5, 7))];
  const lead = new Date(y, mo - 1, 1).getDay();
  const days = new Date(y, mo, 0).getDate();
  // "Dezembro de 2026": só a primeira letra maiúscula (o capitalize do CSS fazia "Dezembro De 2026").
  const mesAno = new Date(y, mo - 1, 1).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  const title = mesAno.charAt(0).toUpperCase() + mesAno.slice(1);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm text-muted-foreground">Filtrar por dia</h2>
          <AjudaCalendario />
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            disabled={m <= first}
            onClick={() => setMonth(addMonth(m, -1))}
            aria-label="Mês anterior"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="w-36 text-center text-sm">{title}</span>
          <Button
            size="icon"
            variant="ghost"
            disabled={m >= last}
            onClick={() => setMonth(addMonth(m, 1))}
            aria-label="Próximo mês"
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
        {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => (
          <div key={i}>{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => (
          <div key={`b${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const iso = `${m}-${String(i + 1).padStart(2, "0")}`;
          const w = byDate.get(iso);
          if (!w)
            return (
              <div
                key={iso}
                className="rounded border border-transparent py-1.5 text-center text-xs text-muted-foreground/40"
              >
                {i + 1}
              </div>
            );
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onPick(iso)}
              title={`${dataBR(iso)} · ${GRUPO_TXT[w.grupo]} (${w.decisao.category}, urgência ${NIVEL_TXT[w.decisao.urgencia].toLowerCase()})${w.count > 1 ? ` · ${w.count} categorias` : ""}`}
              className={`rounded border py-1.5 text-center text-xs font-medium hover:ring-2 hover:ring-foreground ${COR_ACAO[w.grupo]} ${selected === iso ? "ring-2 ring-foreground" : ""}`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {GRUPOS.map((g: GrupoAcao) => (
          <span key={g} className="flex items-center gap-1">
            <span className={`size-3 rounded border ${COR_ACAO[g]}`} />
            {GRUPO_TXT[g]}
          </span>
        ))}
      </div>
    </div>
  );
}

function CritConfigPopover({
  crit,
  onChange,
}: {
  crit: CritConfig;
  onChange: (c: CritConfig) => void;
}) {
  const campos: {
    k: keyof CritConfig;
    label: string;
    ajuda: string;
    step?: number;
    neg?: boolean;
  }[] = [
    {
      k: "vizRaio",
      label: "Vizinhança: dias para cada lado",
      ajuda:
        "Quantas datas para trás e para frente são comparadas (2 = de 2 dias antes a 2 dias depois). Data abaixo do esperado com as vizinhas no esperado é um dia isolado: a decisão fica em Manter (não baixa nem pede revisar canais). Vale para a fila e para o detalhe; o registro diário usa o padrão.",
    },
    {
      k: "vizFrac",
      label: "Vizinhança ruim: fração das vizinhas abaixo",
      ajuda:
        "Parcela das vizinhas abaixo do esperado (mesma régua da ação: ±5 p.p. ou ±1 carro) para a janela contar como ruim e liberar Baixar ou Revisar canais (0,75 = 3 de 4).",
      step: 0.05,
    },
    {
      k: "leadPlan",
      label: "Planejamento: a partir de D-",
      ajuda:
        "Dias de antecedência a partir dos quais a data é planejamento antecipado (ex.: 120 = D-120 ou mais). Mantenha as faixas em ordem: Planejamento > Estratégica > Atenção prioritária > Intervenção > Recuperação.",
    },
    {
      k: "leadStrat",
      label: "Estratégica: a partir de D-",
      ajuda:
        "Início da janela estratégica (ex.: 90 = D-90 a D-119). Deve ser menor que o início de Planejamento.",
    },
    {
      k: "leadAtenc",
      label: "Atenção prioritária: a partir de D-",
      ajuda:
        "Início da janela de atenção prioritária (ex.: 75 = D-75 a D-89). Deve ser menor que a Estratégica.",
    },
    {
      k: "leadInterv",
      label: "Intervenção: a partir de D-",
      ajuda:
        "Início da janela de intervenção (ex.: 60 = D-60 a D-74). Também define o “D-60 ou mais” dos indicadores e do filtro de antecedência.",
    },
    {
      k: "leadRecup",
      label: "Recuperação: a partir de D-",
      ajuda:
        "Início da janela de recuperação (ex.: 30 = D-30 a D-59). Abaixo disso é acompanhamento final: a data não pode ser Crítica, pois resta pouco tempo de conversão.",
    },
    {
      k: "ritmoZ",
      label: "Tendência: z mínimo",
      step: 0.1,
      ajuda:
        "Quão forte deve ser a diferença entre reservas novas e esperadas para declarar acelerando ou desacelerando. Maior = exige mais evidência (1,28 ≈ 90% de confiança).",
    },
    {
      k: "ritmoDisp",
      label: "Tendência: dispersão (var/média)",
      step: 0.5,
      ajuda:
        "Irregularidade das reservas novas: reservas longas cobrem várias datas e fazem as vizinhas variarem juntas. Maior = mais cautela para declarar tendência. O padrão (8) vem do histórico.",
    },
    {
      k: "ritmoVizinhos",
      label: "Tendência: datas vizinhas (±)",
      ajuda:
        "Quantas datas de cada lado (mesma categoria) são somadas para medir o ritmo. Mais vizinhas = mais dados e mais tendências disponíveis, mas mistura datas diferentes.",
    },
  ];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline">
          <Settings2 className="mr-1 size-4" /> Níveis
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-[70vh] w-96 space-y-2 overflow-y-auto">
        <p className="text-xs text-muted-foreground">
          Janelas, critérios dos níveis e pesos da pontuação (não alteram a ocupação nem as
          tarifas). Padrões calibrados no histórico: docs/central-prioridades-captura.md.
        </p>
        {campos.map(({ k, label, ajuda, step, neg }) => (
          <label key={k} className="flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-1">
              {label}
              <Ajuda titulo={label}>
                <p>{ajuda}</p>
              </Ajuda>
            </span>
            <Input
              type="number"
              step={step ?? 1}
              value={crit[k]}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (neg ? v < 0 : v > 0) onChange({ ...crit, [k]: v });
              }}
              className="w-20"
            />
          </label>
        ))}
        <Button size="sm" variant="ghost" onClick={() => onChange(DEFAULT_CRIT)}>
          Restaurar padrão
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function Detalhe({
  row,
  decisao,
  siblings,
  onSwitch,
  onClose,
  model,
  modelRitmo,
  base,
  crit,
  groups,
  moeda,
  comExtras,
  onPorque,
}: {
  onPorque?: AbrirPorque | undefined;
  row: LinhaTela | null;
  /** A mesma decisão da fila (ação, nível, pilares). */
  decisao: Decisao | null;
  siblings: LinhaBase[];
  onSwitch: (r: LinhaBase) => void;
  onClose: () => void;
  model: PaceModel;
  modelRitmo: PaceModel;
  base: string;
  crit: CritConfig;
  groups: Map<string, SnapshotRow[]>;
  moeda: string;
  comExtras: boolean;
}) {
  const paceRow: PaceRow | undefined = useMemo(
    () => (row ? model.byKey.get(rowKey(row)) : undefined),
    [row, model],
  );
  const p = row?.price ?? NO_PRICE;
  const r = row?.ritmo ?? null;
  const dPace = useMemo(
    () => (row && paceRow ? dayPace(model, [paceRow], row.date, base) : null),
    [row, paceRow, model, base],
  );
  // Preços individuais: a coleta mais recente de cada oferta de concorrente para a data e a categoria.
  const concorrentes = useMemo(() => {
    if (!row) return [];
    const list = groups.get(rateKey(row.date, row.category)) ?? [];
    const last = new Map<string, string>();
    for (const s of list)
      if (!last.get(s.competitor) || s.collectedAt > last.get(s.competitor)!)
        last.set(s.competitor, s.collectedAt);
    return list.filter((s) => s.collectedAt === last.get(s.competitor));
  }, [row, groups]);
  const cap = row?.capture ?? null;
  const capCurve = useMemo(
    () =>
      row && paceRow
        ? captureCurve(modelRitmo, paceRow, row.date, base).map((c) => ({
            label: c.label,
            atual: c.atual,
            esperada: c.hist,
          }))
        : [],
    [row, paceRow, modelRitmo, base],
  );
  const fts = row ? fatos(row, p, r, cap) : [];
  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full space-y-3 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>
            {row ? `${dataBR(row.date)} ${weekday(row.date)}` : ""} · {row?.category}
          </SheetTitle>
          <SheetDescription>
            {row ? `D-${row.lead} em ${dataBR(base)}` : ""}
            {row ? ` · ${row.event ? EVENT_LABEL[row.event] : row.season}` : ""}
          </SheetDescription>
        </SheetHeader>
        {row ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="ml-auto">
                <EtiquetaFrota capacity={row.capacity} />
              </span>
              {siblings.length > 1
                ? siblings.map((s) => (
                    <Button
                      key={s.category}
                      size="sm"
                      variant={s.category === row.category ? "default" : "outline"}
                      onClick={() => onSwitch(s)}
                    >
                      {s.category}
                    </Button>
                  ))
                : null}
            </div>
            <Tabs defaultValue="decisao" key={rowKey(row)}>
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger value="decisao">Decisão</TabsTrigger>
                <TabsTrigger value="demanda">Ocupação</TabsTrigger>
                <TabsTrigger value="concorrencia">Mercado</TabsTrigger>
                <TabsTrigger value="diagnostico">Fatos</TabsTrigger>
              </TabsList>

              <TabsContent value="decisao" className="space-y-3">
                {decisao ? (
                  <DecisaoDaData d={decisao} moeda={moeda} onPorque={onPorque} />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {row.gap == null
                      ? "Sem benchmark histórico de ocupação para esta data: nenhuma decisão é feita."
                      : "Sem sinal de ocupação suficiente para decidir esta data."}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Acompanhamento: {acompanhamento(row.lead, crit)}
                </p>
              </TabsContent>

              <TabsContent value="demanda" className="space-y-3">
                {paceRow && dPace ? (
                  <DetalheData
                    model={model}
                    rows={[paceRow]}
                    date={row.date}
                    base={base}
                    d={dPace}
                    bands={DEFAULT_BANDS}
                    tol={TOL_PADRAO}
                    tarifa={row.price.ourRate}
                    precoVenda={
                      row.price.ourRate != null
                        ? { valor: row.price.ourRate, cobertas: 1, total: 1, faltam: [] }
                        : null
                    }
                    todas={false}
                    rowsFor={(dt) => {
                      const h = model.byKey.get(`${dt}|${row.category}`);
                      return h ? [h] : [];
                    }}
                  />
                ) : null}
                <p className="text-xs text-muted-foreground">
                  Referência: {CONF_LABEL[row.confianca]}
                  {row.level ? ` · ${BENCH_LEVEL_LABEL[row.level]} (${row.n} datas)` : ""}.
                  Benchmark = melhor dos 2 últimos anos em D-{row.lead}.
                </p>
                <Card className="space-y-2 p-4 text-sm">
                  <h3 className="font-semibold">Captura de reservas</h3>
                  {cap ? (
                    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div>
                        <dt className="text-xs text-muted-foreground">Esperado (histórico)</dt>
                        <dd className="font-medium tabular-nums">{pct(cap.histShare)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Atual</dt>
                        <dd className="font-medium tabular-nums">{pct(cap.atualShare)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Diferença</dt>
                        <dd className="font-medium tabular-nums">{gapTxt(cap.diffPp)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Faltam vs. padrão</dt>
                        <dd className="font-medium tabular-nums">
                          {cap.faltam == null ? "—" : `${Math.round(cap.faltam)} diárias`}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="text-muted-foreground">
                      Sem referência histórica válida de captura para esta data (amostra
                      insuficiente): nada é estimado.
                    </p>
                  )}
                  <p className="text-xs">
                    {r && r.tendencia ? (
                      <>
                        Ritmo (janela de {r.dias ?? 7} dias, {r.datas ?? 1} datas vizinhas somadas):{" "}
                        {r.novas} diárias novas contra {r.esperadas!.toFixed(1)} esperadas
                        {r.anteriores != null ? ` (janela anterior: ${r.anteriores})` : ""} →{" "}
                        <b>{TENDENCIA_LABEL[r.tendencia].toLowerCase()}</b>, confiança {r.confianca}
                        .
                      </>
                    ) : (
                      <>
                        <b>Tendência indisponível</b>
                        {r?.esperadas != null
                          ? `: o histórico esperaria só ${r.esperadas.toFixed(1)} diárias na janela (amostra insuficiente); isso não significa ritmo estável.`
                          : ": sem referência histórica comparável."}
                      </>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Captura = % da ocupação final típica já contratada; não é a ocupação da frota
                    acima.
                    {cap ? ` ${cap.n} datas comparáveis (${BENCH_LEVEL_LABEL[cap.level]}).` : ""}
                  </p>
                </Card>
              </TabsContent>

              <TabsContent value="concorrencia" className="space-y-3 text-sm">
                <dl className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-muted-foreground">Nossa tarifa (tabela HQ)</dt>
                    <dd className="font-medium tabular-nums">{money(p.ourRate, moeda)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Mediana do mercado</dt>
                    <dd className="font-medium tabular-nums">{money(p.median, moeda)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Menor / maior preço</dt>
                    <dd className="font-medium tabular-nums">
                      {money(p.min, moeda)} / {money(p.max, moeda)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Diferença vs. mediana</dt>
                    <dd className="font-medium tabular-nums">{pctTxt(p.pct)}</dd>
                  </div>
                </dl>
                {p.level === "sem-dados" ? (
                  <p className="text-xs text-muted-foreground">
                    Sem dados de concorrência comparáveis (ou sem nossa tarifa) para esta data:
                    nenhum posicionamento é assumido.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {p.n} concorrente{p.n > 1 ? "s" : ""} comparável
                    {p.n > 1 ? "is" : ""}
                    {p.n < 3 || !p.reliable ? " · benchmark de baixa confiabilidade" : ""}
                    {p.lastCollectedAt
                      ? ` · última coleta ${formatLastUpdate(p.lastCollectedAt)}`
                      : ""}
                    . Só entram ofertas equivalentes, na mesma moeda e coletadas nos últimos 9 dias.
                  </p>
                )}
                {concorrentes.length ? (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">
                      Preços individuais (coleta mais recente)
                    </p>
                    {concorrentes.map((c) => (
                      <div key={c.id} className="flex justify-between gap-2 text-xs">
                        <span>
                          {c.competitor}
                          {c.cotadaPara ? ` · cotação de ${dataBR(c.cotadaPara)}` : ""}
                        </span>
                        <span className="text-right tabular-nums">
                          {money(dailyOf(c, comExtras), c.currency.toUpperCase())}
                          {comExtras
                            ? c.extrasEstimados
                              ? " (c/ extras estimados)"
                              : " (c/ extras)"
                            : ""}{" "}
                          · {EQ_LABEL[c.equivalence]} · {formatLastUpdate(c.collectedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </TabsContent>

              <TabsContent value="diagnostico" className="space-y-3 text-sm">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Fatos observados</p>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {fts.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
                <p className="text-xs text-muted-foreground">
                  Só os números da data, sem interpretação: a leitura deles é a da aba Decisão.
                  Referência de ocupação: {CONF_LABEL[row.confianca]}.
                </p>
              </TabsContent>
            </Tabs>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
