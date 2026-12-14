import { useMemo, useState, type ReactNode } from "react";
import { mesDaData, type FocoDecisao } from "@/components/precificacao/foco";
import { Carregando } from "./Carregando";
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
import { Info } from "lucide-react";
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
  LOTADO,
  ocupacaoQuinzenal,
  TODAS,
  adrAntecedencia,
  nomeCategoria,
  mesTxt,
  varTxt,
} from "@/lib/demanda-preco";
import { QuadroMeses } from "@/components/precificacao/QuadroMeses";
import { useDemandaPreco } from "@/components/precificacao/useDemandaPreco";
import { usePace } from "@/lib/occupancy-pace";
import { normCategoria } from "@/lib/categoria";
import type { Decisao } from "@/lib/decisao";
import { DEFAULT_CRIT, priorityRows } from "@/lib/prioridades";
import { tomVar } from "@/lib/pricing-format";
import { useDecisorPadrao } from "@/components/precificacao/decisor-padrao";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const usd = (v: number | null) => (v == null ? "—" : `US$ ${v.toFixed(0)}`);
// Três séries com matizes bem distintos (azul, verde, laranja), legíveis no claro e no escuro.
const COR = { mercado: "var(--cat-1)", locacoes: "var(--cat-4)", adr: "var(--cat-7)" };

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

export function DemandaPreco({
  onAbrirPrioridades,
  foco,
}: {
  onAbrirPrioridades?: (cat: string | null, range: { from: string; to: string }) => void;
  /** "Por quê?" do pilar Demanda: destaca a célula da categoria no mês da data. */
  foco?: FocoDecisao | null | undefined;
}) {
  const q = useDemandaPreco();
  const { hoje, dados: m } = q;
  const pace = usePace();
  // Ocupação por quinzena: frota inteira ou uma categoria (a trava "época que lota" da fila usa a da categoria).
  const catsPace = useMemo(
    () => [...new Set((pace.data?.payload?.linhas ?? []).map((l) => l.c))].sort(),
    [pace.data],
  );
  const quinzenasFrota = useMemo(
    () => (pace.data?.payload ? ocupacaoQuinzenal(pace.data.payload.linhas, hoje) : null),
    [pace.data, hoje],
  );
  const [mesSel, setMesSel] = useState<string | null>(foco?.date.slice(0, 7) ?? null);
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
  // As decisões da fila nos meses do quadro, com o mesmo decisor das Prioridades.
  const fila = useDecisorPadrao(pace.data?.payload ?? null);
  const { decide: decideFila, model: modelFila } = fila;
  const ultimoMesPk = m?.pk.length ? m.pk.reduce((a, p) => (p.mes > a ? p.mes : a), "") : null;
  const decisoes = useMemo(() => {
    if (!decideFila || !modelFila || !ultimoMesPk) return [];
    const [y, mm] = ultimoMesPk.split("-").map(Number) as [number, number];
    const fim = new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10);
    const de = modelFila.payload.hoje;
    const ate = fim < modelFila.payload.ate ? fim : modelFila.payload.ate;
    if (ate < de) return [];
    return priorityRows(
      modelFila,
      de,
      { from: de, to: ate, category: null, minLead: 0, maxLead: 9999 },
      DEFAULT_CRIT,
    )
      .map((r) => decideFila(r))
      .filter((d): d is Decisao => d != null);
  }, [decideFila, modelFila, ultimoMesPk]);
  const [catFaixa, setCatFaixa] = useState<string>(TODAS);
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

  if (q.isLoading) return <Carregando texto="Carregando reservas e NTTO…" />;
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
  // Índice → "% acima/abaixo de um mês médio": 1,30 vira +30%, mais fácil de ler que o índice.
  const emPct = (v: number | null) => (v == null ? null : Math.round((v - 1) * 100));
  const dadosSaz = m.saz.map((s) => ({
    mes: MESES[s.mes - 1],
    Procura: emPct(s.procura),
    "Nosso preço (ADR)": emPct(s.adr),
  }));
  // Preço por antecedência: quem reserva em cima da hora (0–7 dias) contra a média das outras faixas.
  const ult = faixas.find((f) => f.faixa === "0–7");
  const outras = faixas.filter((f) => f.faixa !== "0–7" && f.adr != null);
  const mediaOutras = outras.length ? outras.reduce((a, f) => a + f.adr!, 0) / outras.length : null;
  const difUlt = ult?.adr != null && mediaOutras ? ult.adr / mediaOutras - 1 : null;
  const descontoUltimaHora = m.al.filter(
    (a) => a.categoria !== TODAS && a.acao === "Revisar desconto de última hora",
  );
  const periodo = `${mesTxt(r.meses[0]!)} a ${mesTxt(r.meses.at(-1)!)}`;

  // Abre a fila no mês do sinal, sem passar da base de ocupação.
  const verNaFila = (categoria: string | null, mes: string) => {
    const r = mesDaData(`${mes}-01`, hoje);
    const p = pace.data?.payload;
    const cat = categoria
      ? p?.categorias.find((c) => normCategoria(c) === normCategoria(categoria))
      : undefined;
    onAbrirPrioridades?.(cat ?? null, { from: r.from, to: p && p.ate < r.to ? p.ate : r.to });
  };

  return (
    <TooltipProvider delayDuration={100}>
      <div className="space-y-4">
        <p className="text-xl font-semibold">
          De {periodo}, reservas{" "}
          <span
            className={tomVar(r.varPickup)}
            title={`${r.otb} hoje, ${r.otbAnoAnterior} no ano passado`}
          >
            {varTxt(r.varPickup)}
          </span>{" "}
          e diária{" "}
          <span
            className={tomVar(r.varAdr)}
            title={`${usd(r.adr)} hoje, ${usd(r.adrAnoAnterior)} no ano passado`}
          >
            {varTxt(r.varAdr)}
          </span>{" "}
          <span className="text-sm font-normal text-muted-foreground">
            contra o ano passado na mesma data
          </span>
        </p>

        <QuadroMeses
          rs={m.rs}
          saz={m.saz}
          pk={m.pk}
          alertas={m.al}
          hoje={hoje}
          quinzenas={quinzenasFrota}
          decisoes={decisoes}
          carregandoFila={fila.carregando || pace.isLoading}
          mesSel={mesSel}
          onMes={setMesSel}
          categoriaFoco={foco?.category ?? null}
          onVerNaFila={onAbrirPrioridades ? verNaFila : undefined}
        />

        <Card className="space-y-3 p-4">
          <Titulo
            texto="Procura × nosso preço ao longo do ano"
            sub="Quanto cada mês costuma ficar acima ou abaixo de um mês comum. Onde a procura passa do preço, há espaço para cobrar mais."
            info={
              <>
                Procura = o maior entre as chegadas de brasileiros pelo aeroporto de Orlando (NTTO,
                2017–2019 e 2022 em diante) e as nossas diárias do mês; “Ver dados” mostra os dois.
                Nosso preço = diária média. Dados nossos desde ago/2023. Cada mês é comparado com a
                média dos 12 meses em volta dele, para o crescimento da empresa não parecer
                temporada. Exemplo: “+30%” em julho = julho costuma ter 30% mais que um mês normal.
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
                {mesSel ? (
                  <ReferenceLine
                    x={MESES[Number(mesSel.slice(5, 7)) - 1]!}
                    stroke="var(--foreground)"
                    strokeOpacity={0.6}
                  />
                ) : null}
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
                    ["Procura", COR.mercado],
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
            sub={`Média por quinzena desde fev/2024. A partir de ${Math.round(LOTADO * 100)}% a frota está lotada.`}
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
                      stroke="var(--destructive)"
                      strokeDasharray="4 3"
                      label={{
                        value: "frota lotada",
                        position: "insideTopLeft",
                        fontSize: 10,
                        fill: "var(--destructive)",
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
                          fillOpacity={
                            mesSel && Math.floor(x.q / 2) !== Number(mesSel.slice(5, 7)) - 1
                              ? 0.3
                              : 1
                          }
                          fill={
                            (x.ocupacao ?? 0) >= 0.9
                              ? "var(--destructive)"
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
                  <b className="text-warning">{Math.abs(Math.round(difUlt * 100))}% menos</b> que a
                  média das outras faixas. Estamos dando desconto de última hora: com a ocupação boa
                  perto da retirada, dá para segurar o preço.
                </p>
              ) : (
                <p>
                  Quem reserva em cima da hora (até 7 dias) paga <b>{usd(ult.adr)}</b>,{" "}
                  <b className="text-success">{Math.round(difUlt * 100)}% mais</b> que a média das
                  outras faixas: o preço de última hora está funcionando.
                </p>
              )}
              {catFaixa === TODAS && descontoUltimaHora.length ? (
                <p className="text-xs text-muted-foreground">
                  Onde o desconto é maior:{" "}
                  {[...descontoUltimaHora]
                    .sort((a, b) => a.valor - b.valor)
                    .slice(0, 3)
                    .map((a) => `${nomeCategoria(a.categoria)} ${varTxt(a.valor)}`)
                    .join(", ")}
                  .
                </p>
              ) : null}
            </div>
          </div>
        </Card>
      </div>
    </TooltipProvider>
  );
}
