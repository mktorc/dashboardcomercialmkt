import { Ajuda } from "@/components/precificacao/Ajuda";
import { useMemo, useState } from "react";
import type { FocoDecisao } from "@/components/precificacao/foco";
import { Carregando } from "./Carregando";
import { SlidersHorizontal } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
  Legend,
  ReferenceLine,
} from "recharts";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ChipsAcao } from "@/components/precificacao/ChipsAcao";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { addDays, usePace, type PacePayload } from "@/lib/occupancy-pace";
import { useOurRates } from "@/lib/competitive-data";
import { faixasPreco, pontosEpoca } from "@/lib/preco-analise";
import { dataBR, pct, usd } from "@/lib/pricing-format";
import type { Range } from "@/lib/pricing-range";
import { Button } from "@/components/ui/button";
import { useDecisorPadrao } from "@/components/precificacao/decisor-padrao";
import { fatoresPago } from "@/lib/decisao-pipeline";
import { rateKey } from "@/lib/categoria";
import {
  DECISAO_PADRAO,
  GRUPOS,
  faixaDentro,
  faixaOtima,
  grupoDe,
  type Decisao,
} from "@/lib/decisao";
import { DEFAULT_CRIT, priorityRows } from "@/lib/prioridades";

const ALL = "__all__";
const MESES = [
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
// Um matiz bem diferente por ano (antes 2024 e 2025 eram dois verdes quase iguais).
const CORES = ["var(--cat-1)", "var(--cat-7)", "var(--cat-4)", "var(--cat-3)", "var(--cat-9)"];

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** Próxima ocorrência do mês (1–12) a partir de hoje: de hoje (ou do dia 1) ao último dia. */
function proximoMes(hoje: string, mes: number): Range {
  const y = Number(hoje.slice(0, 4)) + (mes < Number(hoje.slice(5, 7)) ? 1 : 0);
  const ini = `${y}-${String(mes).padStart(2, "0")}-01`;
  const fim = new Date(Date.UTC(y, mes, 0)).toISOString().slice(0, 10);
  return { from: ini < hoje ? hoje : ini, to: fim };
}

/** Análise separada: que faixa da NOSSA diária final rendeu mais faturamento por veículo em uma época (datas passadas, 2024 em diante). */
export function FaixaPrecoEpoca({
  onAbrirPrioridades,
  foco,
}: {
  onAbrirPrioridades?: ((category: string | null, range: Range) => void) | undefined;
  /** "Por quê?" do pilar Nosso histórico: abre na categoria e no mês da data. */
  foco?: FocoDecisao | null | undefined;
} = {}) {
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
        Nenhum dado de ritmo publicado ainda.
      </Card>
    );
  if (q.data.payload.versao < 6)
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        Dados indisponíveis: o payload publicado não traz o preço de cada diária (precisa de v6 ou
        mais).
      </Card>
    );
  return (
    <Painel payload={q.data.payload} onAbrirPrioridades={onAbrirPrioridades} foco={foco ?? null} />
  );
}

function Painel({
  payload,
  onAbrirPrioridades,
  foco,
}: {
  payload: PacePayload;
  onAbrirPrioridades?: ((category: string | null, range: Range) => void) | undefined;
  foco: FocoDecisao | null;
}) {
  // Sem "por quê?", abre na categoria de maior frota: em "Todas" não há tarifa nossa para comparar.
  const [cat, setCat] = useState(() => {
    if (foco && payload.categorias.includes(foco.category)) return foco.category;
    const hoje = payload.linhas.filter((l) => l.d === payload.hoje);
    return hoje.length ? hoje.reduce((a, l) => (l.f > a.f ? l : a)).c : ALL;
  });
  // Abre no mês da janela de ação (daqui a ~30 dias): comparar dentro da mesma época é o que dá sentido à faixa.
  // Vindo de um "por quê?", no mês da data da decisão.
  const [mes, setMes] = useState(() =>
    String(Number((foco?.date ?? addDays(payload.hoje, 30)).slice(5, 7))),
  );
  const [saz, setSaz] = useState(ALL);
  // Abre com as mesmas faixas da decisão das Prioridades (US$ 5, ao menos 5 datas): a faixa destacada é a que a fila usa.
  const [largura, setLargura] = useState(DECISAO_PADRAO.histLargura);
  const rates = useOurRates();
  // Nossa tarifa de hoje para as retiradas futuras do recorte (média), para ver em que faixa estamos.
  const tarifaHoje = useMemo(() => {
    const xs = (rates.data ?? []).filter(
      (r) =>
        r.pickupDate >= payload.hoje &&
        (cat === ALL || r.category === cat) &&
        (mes === ALL || Number(r.pickupDate.slice(5, 7)) === Number(mes)) &&
        (saz === ALL || payload.cal[r.pickupDate]?.[0] === saz),
    );
    return xs.length ? xs.reduce((a, r) => a + r.dailyRate, 0) / xs.length : null;
  }, [rates.data, payload, cat, mes, saz]);
  // A tabela e o gráfico são de diária PAGA; a tarifa do site fica acima dela (descontos, canais). Mesmo fator da decisão.
  const fator = useMemo(() => {
    if (cat === ALL || !rates.data) return null;
    const m = new Map(rates.data.map((r) => [rateKey(r.pickupDate, r.category), r.dailyRate]));
    const f = fatoresPago(payload, payload.hoje, (d, c) => m.get(rateKey(d, c)) ?? null);
    return f.porCat.get(cat) ?? f.geral;
  }, [rates.data, payload, cat]);
  // Nossa tarifa de hoje na régua da tabela (diária paga esperada).
  const pagoHoje = tarifaHoje != null ? tarifaHoje * (fator ?? 1) : null;
  const misturaEpocas = mes === ALL && saz === ALL;
  const [minDatas, setMinDatas] = useState(DECISAO_PADRAO.histMinDatas);
  const sazonalidades = useMemo(
    () => [...new Set(Object.values(payload.cal).map((c) => c[0]))].sort(),
    [payload.cal],
  );
  const pontos = useMemo(
    () =>
      pontosEpoca(payload, {
        categoria: cat === ALL ? null : cat,
        mes: mes === ALL ? null : Number(mes),
        sazonalidade: saz === ALL ? null : saz,
      }),
    [payload, cat, mes, saz],
  );
  const faixas = useMemo(
    () => faixasPreco(pontos, { largura, minDatas }),
    [pontos, largura, minDatas],
  );
  const anos = [...new Set(pontos.map((p) => p.ano))].sort();
  const destaque = faixas.find((f) => f.destaque);
  // Faixa que a decisão usa para esta categoria × mês (mesma conta de criarDecisor: só o mês, US$ 5, 5 datas).
  const faixaDecisao = useMemo(
    () =>
      cat === ALL || mes === ALL
        ? null
        : faixaOtima(
            pontosEpoca(payload, { categoria: cat, mes: Number(mes), sazonalidade: null }),
            [],
          ),
    [payload, cat, mes],
  );
  const fd = faixaDecisao?.faixa ?? null;
  const ehDaDecisao = (f: { de: number; ate: number }) =>
    fd != null && saz === ALL && f.de === fd.de && f.ate === fd.ate;
  const fila = useDecisorPadrao(payload);
  const periodoFila = mes === ALL ? null : proximoMes(payload.hoje, Number(mes));
  // A fila das Prioridades nas próximas datas deste mês e categoria: a ação e onde a tarifa de cada data cai na faixa.
  const naFila = useMemo(() => {
    if (cat === ALL || !periodoFila || !fila.decide || periodoFila.from > periodoFila.to)
      return null;
    const ds = priorityRows(
      fila.model,
      payload.hoje,
      { ...periodoFila, category: cat, minLead: 0, maxLead: 9999 },
      DEFAULT_CRIT,
    )
      .map((r) => fila.decide!(r))
      .filter((d): d is Decisao => d != null);
    const porGrupo = GRUPOS.map((g) => ({
      g,
      n: ds.filter((d) => grupoDe(d.acao) === g).length,
    })).filter((x) => x.n);
    return {
      n: ds.length,
      porGrupo,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fila.decide, fila.model, payload.hoje, cat, periodoFila?.from, periodoFila?.to]);
  const ajustado =
    saz !== ALL ||
    largura !== DECISAO_PADRAO.histLargura ||
    minDatas !== DECISAO_PADRAO.histMinDatas;
  // A melhor faixa: a que a decisão usa, quando os filtros são os dela; senão, a destacada neste recorte.
  const melhor = faixas.find(ehDaDecisao) ?? destaque ?? null;
  const nossa =
    cat !== ALL && pagoHoje != null
      ? {
          de: Math.floor(pagoHoje / largura) * largura,
          f: faixas.find((f) => pagoHoje >= f.de && pagoHoje < f.ate),
        }
      : null;
  const resposta = ((): { titulo: string; detalhe: string } => {
    if (!melhor)
      return {
        titulo: "Ainda não dá para apontar a melhor faixa",
        detalhe: `Nenhuma faixa de diária tem ${minDatas} datas ou mais nesta época.`,
      };
    const rendeu = `De ${usd(melhor.de)} a ${usd(melhor.ate)} de diária paga, cada carro rendeu ${usd(melhor.revVeicMedio)} por dia (${melhor.datas} datas)`;
    if (cat === ALL || tarifaHoje == null || pagoHoje == null)
      return {
        titulo: `A faixa que mais rende: ${usd(melhor.de)} a ${usd(melhor.ate)}`,
        detalhe: `${rendeu}. ${cat === ALL ? "Escolha uma categoria para comparar com a nossa tarifa." : rates.isLoading ? "Carregando a nossa tarifa…" : "Sem tarifa nossa publicada para esta época."}`,
      };
    // Compara na base da tarifa do site e com a mesma folga da fila, para as duas telas darem a mesma resposta.
    const k = fator ?? 1;
    const tol = faixaDentro({ de: melhor.de / k, ate: melhor.ate / k });
    const alvo = `${usd(melhor.de / k)} a ${usd(melhor.ate / k)}`;
    const aqui =
      nossa?.f && nossa.f !== melhor && !nossa.f.pequena
        ? `, contra ${usd(nossa.f.revVeicMedio)} na faixa em que estamos`
        : "";
    const detalhe = `Nossa tarifa média é ${usd(tarifaHoje)}; a faixa equivale a uma tarifa de ${alvo}. ${rendeu}${aqui}.`;
    if (tarifaHoje < tol.de)
      return {
        titulo: `Estamos ${usd(melhor.de / k - tarifaHoje)} abaixo da faixa que mais rende`,
        detalhe,
      };
    if (tarifaHoje > tol.ate)
      return {
        titulo: `Estamos ${usd(tarifaHoje - melhor.ate / k)} acima da faixa que mais rende`,
        detalhe,
      };
    return { titulo: "Estamos na faixa que mais rende", detalhe };
  })();
  // Eixo contínuo: faixas sem nenhuma data aparecem vazias, e a da nossa tarifa entra mesmo fora do histórico.
  const barras = (() => {
    const des = [...faixas.map((f) => f.de), ...(nossa ? [nossa.de] : [])];
    const ini = Math.min(...des);
    const n = Math.round((Math.max(...des) - ini) / largura) + 1;
    if (!des.length || n > 60) return faixas.map((f) => ({ ...f, rotulo: usd(f.de) }));
    return Array.from({ length: n }, (_, i) => {
      const de = ini + i * largura;
      const f = faixas.find((x) => x.de === de);
      return f
        ? { ...f, rotulo: usd(de) }
        : {
            de,
            ate: de + largura,
            datas: 0,
            occMedia: null,
            revVeicMedio: null,
            pequena: true,
            rotulo: usd(de),
          };
    });
  })();
  const num = (v: string, min: number, set: (n: number) => void) => {
    const n = Number(v);
    if (Number.isFinite(n) && n >= min) set(n);
  };
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Campo label="Categoria">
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
        </Campo>
        <Campo label="Mês">
          <Select value={mes} onValueChange={setMes}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos os meses</SelectItem>
              {MESES.map((m, i) => (
                <SelectItem key={m} value={String(i + 1)}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Campo>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant={ajustado ? "secondary" : "outline"} size="sm" className="ml-auto">
              <SlidersHorizontal className="mr-1 size-4" /> Ajustes
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 space-y-3">
            <Campo label="Sazonalidade">
              <Select value={saz} onValueChange={setSaz}>
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Todas</SelectItem>
                  {sazonalidades.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
            <Campo label="Faixa de diária (US$)">
              <Input
                type="number"
                min={1}
                value={largura}
                onChange={(e) => num(e.target.value, 1, setLargura)}
                className="w-28"
              />
            </Campo>
            <Campo label="Mín. de datas para destacar">
              <Input
                type="number"
                min={1}
                value={minDatas}
                onChange={(e) => num(e.target.value, 1, setMinDatas)}
                className="w-28"
              />
            </Campo>
          </PopoverContent>
        </Popover>
      </Card>
      <Card className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 p-4">
        <div className="min-w-0 space-y-1">
          <p className="text-2xl font-semibold">{resposta.titulo}</p>
          <p className="max-w-3xl text-sm text-muted-foreground">{resposta.detalhe}</p>
        </div>
        {naFila?.n && periodoFila ? (
          <div className="space-y-1.5 text-xs text-muted-foreground">
            <span className="block">
              Na fila, {dataBR(periodoFila.from).slice(0, 5)} a {dataBR(periodoFila.to).slice(0, 5)}
            </span>
            <ChipsAcao acoes={naFila.porGrupo} />
            {onAbrirPrioridades ? (
              <button
                type="button"
                className="block font-medium text-link hover:underline"
                onClick={() => onAbrirPrioridades(cat, periodoFila)}
              >
                Decidir nas Prioridades →
              </button>
            ) : null}
          </div>
        ) : cat !== ALL && mes !== ALL && fila.carregando ? (
          <p className="text-xs text-muted-foreground">Carregando a fila das Prioridades…</p>
        ) : null}
      </Card>
      {pontos.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          Sem datas passadas com preço nesta época.
        </Card>
      ) : (
        <>
          <Card className="space-y-2 p-4">
            <div className="flex items-center gap-1.5">
              <h2 className="font-semibold">
                Quanto cada carro rendeu por dia, por faixa de diária
              </h2>
              <Ajuda titulo="Como ler as barras">
                <p>
                  Cada barra é uma faixa de diária paga nas datas passadas desta época. A altura é o
                  faturamento por carro por dia: junta preço e ocupação. Verde = a que mais rendeu;
                  apagada = menos de {minDatas} datas, não entra na disputa.
                </p>
                {fator ? (
                  <p>
                    O cliente paga em média {Math.round(fator * 100)}% da tarifa do site (descontos
                    e canais). Por isso a nossa tarifa de {usd(tarifaHoje)} aparece na faixa de{" "}
                    {usd(pagoHoje)}. A fila faz a mesma conversão.
                  </p>
                ) : null}
                <p>
                  {faixaDecisao
                    ? fd
                      ? `A fila usa a faixa de ${usd(fd.de)} a ${usd(fd.ate)} neste mês, com ${DECISAO_PADRAO.histMargemPct}% de folga nas bordas.`
                      : `Sem faixa com ${DECISAO_PADRAO.histMinDatas} datas neste mês: a fila usa a da sazonalidade de cada data.`
                    : "Escolha uma categoria e um mês para ver a faixa que a fila usa."}
                </p>
              </Ajuda>
            </div>
            {misturaEpocas ? (
              <p className="text-xs text-warning">
                Misturando épocas, a faixa mais cara quase sempre ganha, porque os picos têm preço e
                ocupação altos juntos. Escolha um mês.
              </p>
            ) : null}
            <div className="h-72 w-full">
              <ResponsiveContainer>
                <BarChart data={barras} margin={{ top: 24, right: 12, bottom: 0, left: -8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="rotulo" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `$${v}`} />
                  <ChartTooltip
                    cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                    content={({ active, payload: p }) => {
                      const x = active
                        ? (p?.[0]?.payload as (typeof barras)[number] | undefined)
                        : undefined;
                      if (!x || x.revVeicMedio == null) return null;
                      return (
                        <div className="rounded-md border border-border bg-popover p-2 text-xs shadow-md">
                          <p className="font-medium">
                            {usd(x.de)} a {usd(x.ate)} de diária paga
                          </p>
                          <p>{usd(x.revVeicMedio)} por carro por dia</p>
                          <p>Ocupação final {pct(x.occMedia)}</p>
                          <p>
                            {x.datas} {x.datas === 1 ? "data" : "datas"}
                            {x.pequena ? " · amostra pequena" : ""}
                          </p>
                        </div>
                      );
                    }}
                  />
                  {nossa ? (
                    <ReferenceLine
                      x={usd(nossa.de)}
                      stroke="var(--foreground)"
                      strokeDasharray="4 3"
                      label={{
                        value: "nossa tarifa hoje",
                        position: "top",
                        fontSize: 11,
                        fill: "var(--foreground)",
                      }}
                    />
                  ) : null}
                  <Bar dataKey="revVeicMedio" isAnimationActive={false} radius={[4, 4, 0, 0]}>
                    {barras.map((x) => (
                      <Cell
                        key={x.de}
                        fill={x.de === melhor?.de ? "var(--success)" : "var(--chart-2)"}
                        fillOpacity={x.pequena ? 0.3 : 1}
                      />
                    ))}
                    <LabelList
                      dataKey="revVeicMedio"
                      position="top"
                      fontSize={11}
                      fill="var(--foreground)"
                      formatter={(v: number | null) => (v == null ? "" : `$${Math.round(v)}`)}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card className="space-y-2 p-4">
            <div className="flex items-center gap-1.5">
              <h2 className="font-semibold">Data por data</h2>
              <Ajuda titulo="Como ler o gráfico">
                <p>
                  Cada ponto é uma data passada (2024 em diante, encerrada antes de{" "}
                  {dataBR(payload.hoje)}): nossa diária média final contra o faturamento por veículo
                  final (frota da época). Datas de evento (Carnaval, Semana Santa, Corpus Christi) e
                  datas sem preço ficam de fora. Não usa preço de concorrente.
                  {cat === ALL
                    ? " Em todas as categorias a diária é faturamento ÷ diárias somando as categorias: o mix pode distorcer a faixa."
                    : ""}
                </p>
              </Ajuda>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer>
                <ScatterChart margin={{ top: 8, right: 12, bottom: 16, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis
                    type="number"
                    dataKey="diaria"
                    name="Diária média"
                    unit=" US$"
                    tick={{ fontSize: 11 }}
                    domain={["auto", "auto"]}
                  />
                  <YAxis
                    type="number"
                    dataKey="revVeic"
                    name="Fat./veículo"
                    unit=" US$"
                    tick={{ fontSize: 11 }}
                    domain={[0, "auto"]}
                  />
                  <ChartTooltip
                    cursor={{ strokeDasharray: "3 3" }}
                    contentStyle={{ fontSize: 12 }}
                    formatter={(v: number | string, n: string) =>
                      typeof v === "number" ? (n === "Ocupação" ? pct(v) : usd(v)) : v
                    }
                    labelFormatter={() => ""}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {tarifaHoje != null && pagoHoje != null && cat !== ALL ? (
                    <ReferenceLine
                      x={pagoHoje}
                      stroke="currentColor"
                      strokeDasharray="4 3"
                      label={{
                        value: fator
                          ? `nossa tarifa hoje ${usd(tarifaHoje)} ≈ ${usd(pagoHoje)} pago`
                          : `nossa tarifa hoje ${usd(tarifaHoje)}`,
                        position: "insideTopRight",
                        fontSize: 11,
                        fill: "currentColor",
                      }}
                    />
                  ) : null}
                  {anos.map((a, i) => (
                    <Scatter
                      isAnimationActive={false}
                      key={a}
                      name={a}
                      data={pontos.filter((p) => p.ano === a)}
                      fill={CORES[i % CORES.length]!}
                    />
                  ))}
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
