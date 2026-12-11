import { useMemo, useRef, useState, type ReactNode } from "react";
import type { FocoDecisao } from "@/components/precificacao/foco";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowRight, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  CFG,
  LOTADO,
  MIN_BASE_SEMANA,
  ocupacaoQuinzenal,
  TODAS,
  adrAntecedencia,
  nomeCategoria,
  pickupSemanal,
  type LinhaPickup,
} from "@/lib/demanda-preco";
import { useDemandaPreco } from "@/components/precificacao/useDemandaPreco";
import { usePace } from "@/lib/occupancy-pace";
import { normCategoria } from "@/lib/categoria";
import type { Decisao } from "@/lib/decisao";
import { efeitoPickupPorMes, efeitoPickupTxt } from "@/lib/decisao-apoio";
import { DEFAULT_CRIT, priorityRows } from "@/lib/prioridades";
import { useDecisorPadrao } from "@/components/precificacao/decisor-padrao";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesTxt = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
const usd = (v: number | null) => (v == null ? "—" : `US$ ${v.toFixed(0)}`);
const varTxt = (v: number | null) =>
  v == null ? "—" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(0)}%`;
const tom = (v: number | null) =>
  v == null
    ? "text-muted-foreground"
    : v > 0.02
      ? "text-green-700 dark:text-green-300"
      : v < -0.02
        ? "text-red-700 dark:text-red-300"
        : "";

// Três séries com matizes bem distintos (azul, verde, laranja), legíveis no claro e no escuro.
const COR = { mercado: "#3b82f6", locacoes: "#16a34a", adr: "#f97316" };

export function InfoTip({ children, label = "Como ler" }: { children: ReactNode; label?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="text-muted-foreground hover:text-foreground"
        >
          <Info className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs leading-relaxed">{children}</TooltipContent>
    </Tooltip>
  );
}

/** Título do cartão com a explicação curta VISÍVEL (sub) e o detalhe no ícone. */
function Titulo({
  texto,
  sub,
  info,
  children,
}: {
  texto: string;
  sub?: string;
  info: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="space-y-0.5">
        <div className="flex items-center gap-1.5">
          <h2 className="font-semibold">{texto}</h2>
          <InfoTip>{info}</InfoTip>
        </div>
        {sub ? <p className="max-w-3xl text-xs text-muted-foreground">{sub}</p> : null}
      </div>
      {children}
    </div>
  );
}

/** "15/12 a 21/12" a partir da segunda-feira da semana. */
const semanaTxt = (seg: string) => {
  const d = new Date(`${seg}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  const fim = d.toISOString().slice(0, 10);
  return `${seg.slice(8, 10)}/${seg.slice(5, 7)} a ${fim.slice(8, 10)}/${fim.slice(5, 7)}`;
};

/** Cor da célula do mapa de calor pela variação do pickup vs ano anterior (±40% satura). */
function corCelula(p: LinhaPickup | undefined): string {
  if (!p || p.razao == null) return "var(--muted)";
  const v = Math.max(-0.4, Math.min(0.4, p.razao - 1));
  const a = 0.15 + (Math.abs(v) / 0.4) * 0.75;
  return v >= 0 ? `rgb(22 163 74 / ${a})` : `rgb(220 38 38 / ${a})`;
}

export function DemandaPreco({
  onAbrirPrioridades,
  foco,
}: {
  onAbrirPrioridades?: () => void;
  /** "Por quê?" do pilar Demanda: destaca a célula da categoria no mês da data. */
  foco?: FocoDecisao | null | undefined;
}) {
  const q = useDemandaPreco();
  // Rola até a célula do "por quê?" uma vez só (não a cada nova renderização).
  const rolou = useRef(false);
  const { hoje, dados: m } = q;
  const pace = usePace();
  // Ocupação por quinzena: frota inteira ou uma categoria (a trava "época que lota" da fila usa a da categoria).
  const catsPace = useMemo(
    () => [...new Set((pace.data?.payload?.linhas ?? []).map((l) => l.c))].sort(),
    [pace.data],
  );
  const [catQuinzena, setCatQuinzena] = useState<string>(foco?.category ?? TODAS);
  const quinzenas = useMemo(
    () =>
      pace.data?.payload
        ? ocupacaoQuinzenal(
            catQuinzena === TODAS
              ? pace.data.payload.linhas
              : pace.data.payload.linhas.filter((l) => l.c === catQuinzena),
            hoje,
          )
        : null,
    [pace.data, hoje, catQuinzena],
  );
  // O pickup só muda a confiança da fila (4º pilar): o efeito dele nas próximas datas, com o mesmo decisor da fila.
  const fila = useDecisorPadrao(pace.data?.payload ?? null);
  const { decide: decideFila, model: modelFila } = fila;
  const ultimoMesPk = m?.pk.length ? m.pk.reduce((a, p) => (p.mes > a ? p.mes : a), "") : null;
  const efeito = useMemo(() => {
    if (!decideFila || !modelFila || !ultimoMesPk) return null;
    const [y, mm] = ultimoMesPk.split("-").map(Number) as [number, number];
    const fim = new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10);
    const de = modelFila.payload.hoje;
    const ate = fim < modelFila.payload.ate ? fim : modelFila.payload.ate;
    if (ate < de) return null;
    const ds = priorityRows(
      modelFila,
      de,
      { from: de, to: ate, category: null, minLead: 0, maxLead: 9999 },
      DEFAULT_CRIT,
    )
      .map((r) => decideFila(r))
      .filter((d): d is Decisao => d != null);
    return {
      porMes: efeitoPickupPorMes(ds),
      favor: ds.filter((d) => d.evPickup === "favor").length,
      contra: ds.filter((d) => d.evPickup === "contra").length,
      datas: ds.length,
      ate,
    };
  }, [decideFila, modelFila, ultimoMesPk]);
  const [catFaixa, setCatFaixa] = useState<string>(TODAS);
  const [catSemana, setCatSemana] = useState<string>(TODAS);
  const [verDados, setVerDados] = useState(false);
  // Séries ocultas pelo clique na legenda do gráfico de sazonalidade.
  const [ocultas, setOcultas] = useState<Set<string>>(new Set());
  const alternar = (serie: string) =>
    setOcultas((o) => {
      const n = new Set(o);
      if (n.has(serie)) n.delete(serie);
      else n.add(serie);
      return n;
    });

  if (q.isLoading)
    return <Card className="p-6 text-sm text-muted-foreground">Carregando reservas e NTTO…</Card>;
  if (q.error) {
    const msg = (q.error as { message?: string }).message ?? "";
    return (
      <Card className="p-6 text-sm text-destructive">
        {/pick_up_location_id|ntto_chegadas/.test(msg)
          ? "Falta rodar sql-para-gravar/demanda_preco.sql no Supabase."
          : `Não foi possível carregar a aba: ${msg}`}
      </Card>
    );
  }
  if (!m || !m.rs.length)
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        Nenhuma reserva com loja de Orlando.
      </Card>
    );

  const r = m.resumo;
  const faixas = adrAntecedencia(m.rs, hoje, catFaixa);
  const semanas = pickupSemanal(m.rs, hoje, catSemana);
  const maxSemana = Math.max(1, ...semanas.map((x) => Math.max(x.otb, x.finalAnoAnterior ?? 0)));
  const mesesPk = [...new Set(m.pk.map((p) => p.mes))];
  const catsPk = [TODAS, ...m.categorias].filter((c) =>
    m.pk.some((p) => p.categoria === c && (p.otb > 0 || (p.otbAnoAnterior ?? 0) > 0)),
  );
  // Índice → "% acima/abaixo de um mês médio": 1,30 vira +30%, mais fácil de ler que o índice.
  const emPct = (v: number | null) => (v == null ? null : Math.round((v - 1) * 100));
  const dadosSaz = m.saz.map((s) => ({
    mes: MESES[s.mes - 1],
    "Procura de brasileiros": emPct(s.mercado),
    "Nosso preço (ADR)": emPct(s.adr),
  }));
  // O que o gráfico diz, em frases: meses de pico (procura 10%+ acima da média) e se o preço acompanhou.
  const leituras = m.saz
    .filter((s) => s.leitura && s.adr != null)
    .map((s) => {
      const procura = Math.max(s.mercado ?? 0, s.diarias ?? 0);
      return {
        mes: MESES[s.mes - 1]!,
        procura: emPct(procura)!,
        preco: emPct(s.adr)!,
        abaixo: s.leitura.includes("menos"),
      };
    });
  // Preço por antecedência: quem reserva em cima da hora (0–7 dias) contra a média das outras faixas.
  const ult = faixas.find((f) => f.faixa === "0–7");
  const outras = faixas.filter((f) => f.faixa !== "0–7" && f.adr != null);
  const mediaOutras = outras.length ? outras.reduce((a, f) => a + f.adr!, 0) / outras.length : null;
  const difUlt = ult?.adr != null && mediaOutras ? ult.adr / mediaOutras - 1 : null;
  const periodo = `${mesTxt(r.meses[0]!)} a ${mesTxt(r.meses.at(-1)!)}`;

  return (
    <TooltipProvider delayDuration={100}>
      <div className="space-y-4">
        <Card className="space-y-1 p-4 text-sm">
          <h2 className="font-semibold">Como ler esta aba</h2>
          <p className="text-muted-foreground">
            Compara a procura de brasileiros por Orlando com as nossas reservas e o nosso preço.{" "}
            <b className="text-foreground">Pickup</b> = reservas já feitas para retiradas futuras,
            contra o que o ano passado tinha <i>na mesma data</i> (se hoje temos mais, estamos à
            frente). <b className="text-foreground">ADR</b> = diária média paga, já com desconto e
            sem taxas e extras.
          </p>
        </Card>

        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Reservas · {periodo}</div>
            <div className={`text-2xl font-semibold tabular-nums ${tom(r.varPickup)}`}>
              {varTxt(r.varPickup)}
            </div>
            <div className="text-xs text-muted-foreground">
              {r.otb} hoje contra {r.otbAnoAnterior} do ano passado na mesma data
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Diária média (ADR) · {periodo}</div>
            <div className={`text-2xl font-semibold tabular-nums ${tom(r.varAdr)}`}>
              {varTxt(r.varAdr)}
            </div>
            <div className="text-xs text-muted-foreground">
              {usd(r.adr)} hoje contra {usd(r.adrAnoAnterior)} do ano passado
            </div>
          </Card>
          <Card className="flex flex-col justify-between p-4">
            <div className="text-xs text-muted-foreground">Sinais para a fila de decisões</div>
            <div className="text-2xl font-semibold tabular-nums">{m.al.length}</div>
            {onAbrirPrioridades ? (
              <button
                type="button"
                onClick={onAbrirPrioridades}
                className="inline-flex items-center gap-1 self-start text-xs font-medium text-foreground underline-offset-4 hover:underline"
              >
                Ver na Prioridades <ArrowRight className="size-3.5" />
              </button>
            ) : null}
          </Card>
        </div>

        <Card className="space-y-3 p-4">
          <Titulo
            texto="Reservas por mês e categoria"
            sub="Reservas já feitas para cada mês contra o ano passado na mesma data. Verde: à frente; vermelho: atrás."
            info={
              <>
                A cor satura em ±40%. Traço = menos de {CFG.minBase} reservas no ano anterior (base
                pequena para comparar). Passe o mouse para ver reservas e ADR.
              </>
            }
          />
          {efeito ? (
            <p className="text-xs text-muted-foreground">
              <b className="text-foreground">Na fila das Prioridades</b> (até{" "}
              {efeito.ate.split("-").reverse().join("/")}): este pickup deixou a decisão mais
              confiante em <b className="text-foreground">{efeito.favor}</b> e menos confiante em{" "}
              <b className="text-foreground">{efeito.contra}</b> de {efeito.datas} datas ×
              categoria. Ele não muda a ação, só a confiança, e só conta quando o ritmo de reservas
              passa de ±10% contra o mesmo ponto do ano anterior. Passe o mouse numa célula para ver
              o efeito dela.
            </p>
          ) : fila.carregando && pace.data ? (
            <p className="text-xs text-muted-foreground">Carregando a fila das Prioridades…</p>
          ) : null}
          {foco ? (
            <p className="rounded-md border border-primary/40 bg-primary/5 p-2 text-xs">
              Destacado: <b>{foco.category}</b> em <b>{mesTxt(foco.date.slice(0, 7))}</b>, o mês da
              decisão de {foco.date.split("-").reverse().join("/")}.
              {efeito
                ? ` ${efeitoPickupTxt(efeito.porMes.get(`${normCategoria(foco.category)}|${foco.date.slice(0, 7)}`))}`
                : ""}
            </p>
          ) : null}
          <div className="overflow-x-auto">
            <div
              className="grid min-w-[520px] gap-1 text-xs"
              style={{
                gridTemplateColumns: `minmax(140px, 1.4fr) repeat(${mesesPk.length}, minmax(48px, 1fr))`,
              }}
            >
              <div />
              {mesesPk.map((mes) => (
                <div key={mes} className="text-center text-muted-foreground">
                  {mesTxt(mes)}
                </div>
              ))}
              {catsPk.map((c) => (
                <div key={c} className="contents">
                  <div className={`truncate py-1.5 pr-2 ${c === TODAS ? "font-semibold" : ""}`}>
                    {nomeCategoria(c)}
                  </div>
                  {mesesPk.map((mes) => {
                    const p = m.pk.find((x) => x.categoria === c && x.mes === mes);
                    const alvo =
                      !!foco &&
                      c !== TODAS &&
                      mes === foco.date.slice(0, 7) &&
                      normCategoria(c) === normCategoria(foco.category);
                    return (
                      <Tooltip key={mes}>
                        <TooltipTrigger asChild>
                          <div
                            ref={
                              alvo
                                ? (el) => {
                                    if (el && !rolou.current) {
                                      rolou.current = true;
                                      el.scrollIntoView({ block: "center" });
                                    }
                                  }
                                : undefined
                            }
                            className={`flex h-8 cursor-default items-center justify-center rounded-md text-xs font-medium tabular-nums ${alvo ? "outline outline-2 outline-offset-1 outline-foreground" : ""}`}
                            style={{ background: corCelula(p) }}
                            aria-label={`${nomeCategoria(c)} ${mesTxt(mes)}`}
                          >
                            {p?.razao != null ? (
                              varTxt(p.razao - 1)
                            ) : (
                              <span className="text-muted-foreground/60">—</span>
                            )}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent className="text-xs">
                          <p className="font-medium">
                            {nomeCategoria(c)} · {mesTxt(mes)}
                          </p>
                          <p>
                            Reservas: {p?.otb ?? 0} vs {p?.otbAnoAnterior ?? "—"} (
                            {varTxt(p?.razao != null ? p.razao - 1 : null)})
                          </p>
                          <p>
                            ADR: {usd(p?.adr ?? null)} vs {usd(p?.adrAnoAnterior ?? null)} (
                            {varTxt(p?.varAdr ?? null)})
                          </p>
                          {c !== TODAS && efeito ? (
                            <p className="mt-1 max-w-64 border-t border-border pt-1">
                              {efeitoPickupTxt(efeito.porMes.get(`${normCategoria(c)}|${mes}`))}
                            </p>
                          ) : null}
                        </TooltipContent>
                      </Tooltip>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card className="space-y-3 p-4">
          <Titulo
            texto="Ritmo semanal · próximas 12 semanas"
            sub="O mesmo pickup, semana a semana: mostra antes do mês fechar se uma semana está ficando para trás."
            info={
              <>
                Semana de segunda a domingo. Ano passado = a mesma semana 364 dias antes (mesmos
                dias da semana), com as reservas feitas até a mesma data. Variação só com{" "}
                {MIN_BASE_SEMANA} reservas ou mais no ano passado. “Final do ano passado” = quantas
                reservas aquela semana teve no fim: a distância até ele é o que ainda costuma
                entrar.
              </>
            }
          >
            <Select value={catSemana} onValueChange={setCatSemana}>
              <SelectTrigger className="h-8 w-48 text-xs" aria-label="Categoria do ritmo semanal">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[TODAS, ...m.categorias].map((c) => (
                  <SelectItem key={c} value={c}>
                    {nomeCategoria(c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Titulo>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 font-normal">Retiradas na semana</th>
                  <th className="font-normal">Reservas hoje</th>
                  <th className="font-normal">Ano passado na mesma data</th>
                  <th className="font-normal">Variação</th>
                  <th className="font-normal">Final do ano passado</th>
                </tr>
              </thead>
              <tbody>
                {semanas.map((s) => {
                  return (
                    <tr key={s.inicio} className="border-t border-border">
                      <td className="py-1.5 whitespace-nowrap">{semanaTxt(s.inicio)}</td>
                      <td>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="w-8 text-right">{s.otb}</span>
                          <span
                            className="h-2 rounded bg-emerald-500/70"
                            style={{ width: `${(s.otb / maxSemana) * 80}px` }}
                          />
                        </div>
                      </td>
                      <td className="tabular-nums">{s.otbAnoAnterior ?? "—"}</td>
                      <td className={`font-medium tabular-nums ${tom(s.variacao)}`}>
                        {varTxt(s.variacao)}
                      </td>
                      <td className="tabular-nums text-muted-foreground">
                        {s.finalAnoAnterior ?? "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Carnaval e Semana Santa mudam de data de um ano para o outro: a semana do feriado e a do
            ano passado podem ser épocas diferentes (uma variação grande perto do feriado pode ser
            só isso).
          </p>
        </Card>

        <Card className="space-y-3 p-4">
          <Titulo
            texto="Procura × nosso preço ao longo do ano"
            sub="Cada linha mostra quanto o mês costuma ficar acima ou abaixo de um mês normal (0%), já descontado o crescimento da empresa. Se a procura sobe e o nosso preço não sobe junto, estamos cobrando pouco no pico. A ocupação da frota está no gráfico abaixo, por quinzena."
            info={
              <>
                Procura de brasileiros = chegadas de brasileiros pelo aeroporto de Orlando (NTTO,
                2017–2019 e 2022 em diante). Nosso preço = diária média. Dados nossos desde
                ago/2023. Cada mês é comparado com a média dos 12 meses em volta dele, para o
                crescimento da empresa não parecer temporada. Exemplo: “+30%” em julho = julho
                costuma ter 30% mais que um mês normal.
                {m.ultimoNtto
                  ? ` Último mês do NTTO: ${mesTxt(m.ultimoNtto.mes)}${m.ultimoNtto.preliminar ? " (preliminar)" : ""}.`
                  : ""}
              </>
            }
          >
            <Button variant="ghost" size="sm" onClick={() => setVerDados((v) => !v)}>
              {verDados ? "Ocultar dados" : "Ver dados"}
            </Button>
          </Titulo>
          <div className="h-64 w-full">
            <ResponsiveContainer>
              <LineChart data={dadosSaz} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: number) => `${v > 0 ? "+" : ""}${v}%`}
                />
                <ReferenceLine
                  y={0}
                  stroke="var(--muted-foreground)"
                  strokeDasharray="2 3"
                  label={{
                    value: "mês médio",
                    position: "insideTopLeft",
                    fontSize: 10,
                    fill: "currentColor",
                  }}
                />
                <ChartTooltip
                  formatter={(v: number) =>
                    typeof v === "number" ? `${v > 0 ? "+" : ""}${v}% vs mês médio` : "—"
                  }
                  contentStyle={{ fontSize: 12 }}
                />
                <Legend
                  wrapperStyle={{ fontSize: 12, cursor: "pointer" }}
                  onClick={(e: { dataKey?: unknown }) => alternar(String(e.dataKey))}
                  formatter={(valor: string) => (
                    <span
                      style={{ opacity: ocultas.has(valor) ? 0.35 : 1 }}
                      title={ocultas.has(valor) ? "Clique para mostrar" : "Clique para ocultar"}
                    >
                      {valor}
                    </span>
                  )}
                />
                {(
                  [
                    ["Procura de brasileiros", COR.mercado],
                    ["Nosso preço (ADR)", COR.adr],
                  ] as const
                ).map(([serie, cor]) => (
                  <Line
                    isAnimationActive={false}
                    key={serie}
                    dataKey={serie}
                    stroke={cor}
                    strokeWidth={serie === "Nosso preço (ADR)" ? 3 : 2}
                    dot={{ r: 3, fill: cor }}
                    hide={ocultas.has(serie)}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          {leituras.length ? (
            <div className="space-y-1 rounded-md bg-muted/40 p-3 text-sm">
              <p className="text-xs font-medium text-muted-foreground">O que o gráfico diz</p>
              {leituras.map((l) => (
                <p key={l.mes}>
                  <b className="capitalize">{l.mes}</b>: procura {l.procura > 0 ? "+" : ""}
                  {l.procura}% e nosso preço {l.preco > 0 ? "+" : ""}
                  {l.preco}% sobre o mês médio
                  {l.abaixo ? (
                    <span className="text-amber-700 dark:text-amber-300">
                      {" "}
                      · o preço sobe menos que a procura: espaço para cobrar mais nesse pico
                    </span>
                  ) : (
                    <span className="text-muted-foreground"> · o preço acompanha a procura</span>
                  )}
                </p>
              ))}
            </div>
          ) : null}
          {verDados ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mês</TableHead>
                    <TableHead className="text-right">Procura (Orlando)</TableHead>
                    <TableHead className="text-right">Procura (Flórida)</TableHead>
                    <TableHead className="text-right">Frota ocupada</TableHead>
                    <TableHead className="text-right">Nossas diárias</TableHead>
                    <TableHead className="text-right">Nosso preço</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {m.saz.map((s) => (
                    <TableRow key={s.mes}>
                      <TableCell>{MESES[s.mes - 1]}</TableCell>
                      {[s.mercado, s.florida, s.locacoes, s.diarias, s.adr].map((v, i) => (
                        <TableCell key={i} className="text-right tabular-nums">
                          {v == null ? "—" : `${emPct(v)! > 0 ? "+" : ""}${emPct(v)}%`}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </Card>

        <Card className="space-y-3 p-4">
          <Titulo
            texto={
              catQuinzena === TODAS
                ? "Ocupação da frota ao longo do ano"
                : `Ocupação de ${nomeCategoria(catQuinzena)} ao longo do ano`
            }
            sub={`Quanto da frota fica alugada em cada quinzena (média dos anos desde fev/2024). Acima de ${Math.round(LOTADO * 100)}% a frota está lotada: a procura é maior do que conseguimos atender e o sinal aparece no preço, não aqui.`}
            info={
              <>
                Ocupação = diárias vendidas ÷ carros da frota em cada dia, contando os carros que
                existiam na época (inclusive os vendidos depois). Mesma base da Gestão de ocupação.
                Por quinzena para não dividir picos curtos entre dois meses, como o fim de ano
                (20/12 a 06/01). Passe o mouse numa barra para ver os dias lotados e a diária média.
                A trava &quot;época que lota&quot; da fila usa a ocupação da própria categoria.
              </>
            }
          >
            <Select value={catQuinzena} onValueChange={setCatQuinzena}>
              <SelectTrigger
                className="h-8 w-48 text-xs"
                aria-label="Categoria da ocupação por quinzena"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[TODAS, ...catsPace].map((c) => (
                  <SelectItem key={c} value={c}>
                    {nomeCategoria(c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Titulo>
          {pace.isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando ocupação…</p>
          ) : !quinzenas || !quinzenas.some((x) => x.ocupacao != null) ? (
            <p className="text-sm text-muted-foreground">Sem dados de ocupação.</p>
          ) : (
            <>
              <div className="h-64 w-full">
                <ResponsiveContainer>
                  <BarChart
                    data={quinzenas.map((x) => ({
                      ...x,
                      pct: x.ocupacao == null ? null : Math.round(x.ocupacao * 100),
                    }))}
                    margin={{ top: 8, right: 12, bottom: 0, left: -12 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="rotulo"
                      tick={{ fontSize: 10 }}
                      interval={0}
                      angle={-45}
                      textAnchor="end"
                      height={44}
                    />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      domain={[0, 100]}
                      tickFormatter={(v: number) => `${v}%`}
                    />
                    <ReferenceLine
                      y={Math.round(LOTADO * 100)}
                      stroke="#dc2626"
                      strokeDasharray="4 3"
                      label={{
                        value: "frota lotada",
                        position: "insideTopLeft",
                        fontSize: 10,
                        fill: "#dc2626",
                      }}
                    />
                    <ChartTooltip
                      contentStyle={{ fontSize: 12 }}
                      content={({ active, payload }) => {
                        const x = active
                          ? (payload?.[0]?.payload as (typeof quinzenas)[number] | undefined)
                          : undefined;
                        if (!x || x.ocupacao == null) return null;
                        return (
                          <div className="rounded-md border bg-background p-2 text-xs shadow-sm">
                            <p className="font-medium">{x.rotulo}</p>
                            <p>Ocupação: {Math.round(x.ocupacao * 100)}%</p>
                            <p>
                              Dias lotados: {x.diasLotados} de {x.dias}
                            </p>
                            <p>Diária média: {usd(x.adr)}</p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="pct" isAnimationActive={false} radius={[3, 3, 0, 0]}>
                      {quinzenas.map((x) => (
                        <Cell
                          key={x.q}
                          fill={
                            (x.ocupacao ?? 0) >= 0.9
                              ? "#dc2626"
                              : (x.ocupacao ?? 0) >= 0.8
                                ? COR.adr
                                : COR.locacoes
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1 rounded-md bg-muted/40 p-3 text-sm">
                <p className="text-xs font-medium text-muted-foreground">O que o gráfico diz</p>
                {quinzenas.filter((x) => (x.ocupacao ?? 0) >= 0.9).length ? (
                  <p>
                    <b>Frota cheia ou quase</b> (90%+):{" "}
                    {quinzenas
                      .filter((x) => (x.ocupacao ?? 0) >= 0.9)
                      .map(
                        (x) =>
                          `${x.rotulo} (${Math.round(x.ocupacao! * 100)}%, ${x.diasLotados} de ${x.dias} dias lotados)`,
                      )
                      .join(", ")}
                    <span className="text-amber-700 dark:text-amber-300">
                      {" "}
                      · a procura aqui é maior do que conseguimos atender: dá para subir o preço
                    </span>
                  </p>
                ) : null}
                {quinzenas.filter((x) => x.ocupacao != null && x.ocupacao < 0.7).length ? (
                  <p>
                    <b>Sobra carro</b> (abaixo de 70%):{" "}
                    {quinzenas
                      .filter((x) => x.ocupacao != null && x.ocupacao < 0.7)
                      .map((x) => `${x.rotulo} (${Math.round(x.ocupacao! * 100)}%)`)
                      .join(", ")}
                    <span className="text-muted-foreground">
                      {" "}
                      · época para promoção ou preço mais baixo
                    </span>
                  </p>
                ) : null}
              </div>
            </>
          )}
        </Card>

        <Card className="space-y-3 p-4">
          <Titulo
            texto="Preço pago por antecedência"
            sub="Diária média paga por quem reservou com tantos dias de antecedência (últimos 12 meses, só reservas pagas)."
            info={
              <>
                Antecedência = dias entre o dia em que a reserva foi feita e a retirada. Passe o
                mouse numa barra para ver quantas reservas, o desconto médio e a diferença para quem
                reserva com 0 a 7 dias.
              </>
            }
          >
            <Select value={catFaixa} onValueChange={setCatFaixa}>
              <SelectTrigger
                className="h-8 w-48 text-xs"
                aria-label="Categoria do preço por antecedência"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[TODAS, ...m.categorias].map((c) => (
                  <SelectItem key={c} value={c}>
                    {nomeCategoria(c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Titulo>
          <div className="grid gap-4 md:grid-cols-[1fr_280px]">
            <div className="h-52 w-full">
              <ResponsiveContainer>
                <BarChart data={faixas} margin={{ top: 16, right: 4, bottom: 0, left: -18 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="faixa"
                    tick={{ fontSize: 11 }}
                    tickFormatter={(f: string) => `${f} dias`}
                  />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v: number) => `$${v}`}
                    domain={[(min: number) => Math.max(0, Math.floor((min * 0.9) / 5) * 5), "auto"]}
                  />
                  <ChartTooltip
                    cursor={{ fill: "var(--muted)" }}
                    contentStyle={{ fontSize: 12 }}
                    labelFormatter={(l: string) => `Reservou ${l} dias antes`}
                    formatter={(v: number, _n, item: { payload?: (typeof faixas)[number] }) => {
                      const f = item.payload;
                      const extra = f
                        ? ` · ${f.reservas} reservas · desconto ${f.descontoPct == null ? "—" : `${(f.descontoPct * 100).toFixed(1)}%`}${f.faixa === "0–7" ? "" : ` · ${varTxt(f.premio)} vs 0–7`}`
                        : "";
                      return [`${usd(v)}${extra}`, "Diária média"];
                    }}
                  />
                  <Bar isAnimationActive={false} dataKey="adr" fill={COR.adr} radius={[4, 4, 0, 0]}>
                    <LabelList
                      dataKey="adr"
                      position="top"
                      fontSize={10}
                      fill="currentColor"
                      formatter={(v: number) => (v == null ? "" : `$${Math.round(v)}`)}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2 rounded-md bg-muted/40 p-3 text-sm">
              <p className="text-xs font-medium text-muted-foreground">O que o gráfico diz</p>
              {difUlt == null || ult?.adr == null ? (
                <p className="text-muted-foreground">Poucas reservas para comparar.</p>
              ) : Math.abs(difUlt) < 0.03 ? (
                <p>
                  Quem reserva em cima da hora (até 7 dias) paga quase o mesmo que os outros (
                  {usd(ult.adr)}): não há desconto nem prêmio de última hora.
                </p>
              ) : difUlt < 0 ? (
                <p>
                  Quem reserva em cima da hora (até 7 dias) paga <b>{usd(ult.adr)}</b>,{" "}
                  <b className="text-amber-700 dark:text-amber-300">
                    {Math.abs(Math.round(difUlt * 100))}% menos
                  </b>{" "}
                  que a média das outras faixas. Estamos dando desconto de última hora: com a
                  ocupação boa perto da retirada, dá para segurar o preço.
                </p>
              ) : (
                <p>
                  Quem reserva em cima da hora (até 7 dias) paga <b>{usd(ult.adr)}</b>,{" "}
                  <b className="text-emerald-700 dark:text-emerald-300">
                    {Math.round(difUlt * 100)}% mais
                  </b>{" "}
                  que a média das outras faixas: o preço de última hora está funcionando.
                </p>
              )}
            </div>
          </div>
        </Card>
      </div>
    </TooltipProvider>
  );
}
