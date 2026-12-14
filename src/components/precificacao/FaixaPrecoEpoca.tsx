import { Ajuda } from "@/components/precificacao/Ajuda";
import { useMemo, useState } from "react";
import type { FocoDecisao } from "@/components/precificacao/foco";
import { Carregando } from "./Carregando";
import {
  CartesianGrid,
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
  GRUPO_TXT,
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
  const [cat, setCat] = useState(
    foco && payload.categorias.includes(foco.category) ? foco.category : ALL,
  );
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
    const hist = (k: Decisao["sinalHist"]) => ds.filter((d) => d.sinalHist === k).length;
    return {
      n: ds.length,
      porGrupo,
      acima: hist("acima"),
      dentro: hist("dentro"),
      abaixo: hist("abaixo"),
      semFaixaMes: ds.filter((d) => d.hist.fonte === "sazonalidade").length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fila.decide, fila.model, payload.hoje, cat, periodoFila?.from, periodoFila?.to]);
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
      </Card>
      {naFila && periodoFila ? (
        <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 text-sm">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-xs font-medium text-muted-foreground">
              Na fila das Prioridades · {cat} · {dataBR(periodoFila.from)} a{" "}
              {dataBR(periodoFila.to)}
            </div>
            {naFila.n ? (
              <>
                <p>
                  {naFila.porGrupo.map((x) => `${x.n} ${GRUPO_TXT[x.g]}`).join(" · ")}{" "}
                  <span className="text-muted-foreground">
                    ({naFila.n} {naFila.n === 1 ? "data" : "datas"})
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  Tarifa de cada data contra a faixa que mais rende: {naFila.acima} acima ·{" "}
                  {naFila.dentro} dentro · {naFila.abaixo} abaixo
                  {naFila.semFaixaMes ? ` (${naFila.semFaixaMes} pela faixa da sazonalidade)` : ""}.
                  Esta aba não decide: a ação é a da fila.
                </p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Nenhuma data com decisão neste mês (sem esperada de ocupação para comparar).
              </p>
            )}
          </div>
          {onAbrirPrioridades && naFila.n ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onAbrirPrioridades(cat, periodoFila)}
            >
              Ver nas Prioridades →
            </Button>
          ) : null}
        </Card>
      ) : cat !== ALL && mes !== ALL && fila.carregando ? (
        <p className="text-xs text-muted-foreground">Carregando a fila das Prioridades…</p>
      ) : null}
      {pontos.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          Sem datas passadas com preço nesta época.
        </Card>
      ) : (
        <>
          <Card className="space-y-2 p-4">
            <div className="flex items-center gap-1.5">
              <h2 className="font-semibold">Diária média final × faturamento por veículo final</h2>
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
          <Card className="space-y-2 p-4">
            <h2 className="font-semibold">Por faixa de diária</h2>
            {misturaEpocas ? (
              <p className="rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-xs text-warning">
                Misturando épocas, a faixa mais cara quase sempre ganha: os dias de pico têm preço e
                ocupação altos ao mesmo tempo. Escolha um mês ou uma sazonalidade para comparar o
                preço dentro da mesma época.
              </p>
            ) : null}
            {tarifaHoje != null && cat !== ALL ? (
              <p className="text-sm">
                Nossa tarifa de hoje para estas retiradas: <b>{usd(tarifaHoje)}</b> (média das datas
                futuras do recorte).
                {fator && pagoHoje != null ? (
                  <>
                    {" "}
                    O cliente paga em média {Math.round(fator * 100)}% da tarifa do site (descontos
                    e canais, medido nas reservas já feitas para datas futuras), então ela equivale
                    a <b>{usd(pagoHoje)}</b> de diária paga, a medida desta tabela. A decisão das
                    Prioridades faz a mesma conversão.
                  </>
                ) : null}
              </p>
            ) : cat === ALL ? (
              <p className="text-xs text-muted-foreground">
                Escolha uma categoria para ver a nossa tarifa de hoje no gráfico.
              </p>
            ) : null}
            {destaque ? (
              <p className="text-sm">
                Maior faturamento/veículo médio:{" "}
                <span className="font-medium">
                  {usd(destaque.de)} a {usd(destaque.ate)}
                </span>{" "}
                ({usd(destaque.revVeicMedio)} por veículo, {destaque.datas} datas).
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nenhuma faixa com ao menos {minDatas} datas: sem destaque.
              </p>
            )}
            {faixaDecisao ? (
              <p className="text-xs text-muted-foreground">
                {fd
                  ? `Usada na decisão das Prioridades: ${usd(fd.de)} a ${usd(fd.ate)} de diária paga${fator ? ` (≈ tarifa de ${usd(fd.de / fator)} a ${usd(fd.ate / fator)})` : ""} (faixas de US$ ${DECISAO_PADRAO.histLargura}, ao menos ${DECISAO_PADRAO.histMinDatas} datas, só ${MESES[Number(mes) - 1]!.toLowerCase()}, todas as sazonalidades). Cada data da fila compara a sua tarifa com essa faixa, aceitando ${DECISAO_PADRAO.histMargemPct}% de folga nas bordas.${!faixas.some(ehDaDecisao) ? " Com os filtros de agora a tabela não tem essa faixa: volte para US$ 5, 5 datas e todas as sazonalidades para vê-la marcada." : ""}`
                  : `Sem faixa com ${DECISAO_PADRAO.histMinDatas} datas neste mês: a decisão das Prioridades usa a faixa da sazonalidade de cada data.`}
              </p>
            ) : null}
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="py-1 pr-2 font-normal">Faixa de diária</th>
                    <th className="px-2 font-normal">Datas</th>
                    <th className="px-2 font-normal">Ocupação final média</th>
                    <th className="px-2 font-normal">Fat./veículo médio</th>
                    <th className="px-2 font-normal" />
                  </tr>
                </thead>
                <tbody>
                  {faixas.map((f) => (
                    <tr
                      key={f.de}
                      className={`border-t ${f.destaque || ehDaDecisao(f) ? "bg-primary/10 font-medium" : ""}`}
                    >
                      <td className="py-1 pr-2">
                        {usd(f.de)} a {usd(f.ate)}
                      </td>
                      <td className="px-2">{f.datas}</td>
                      <td className="px-2">{pct(f.occMedia)}</td>
                      <td className="px-2">{usd(f.revVeicMedio)}</td>
                      <td className="px-2 text-xs text-muted-foreground">
                        {[
                          f.destaque ? "maior fat./veículo" : f.pequena ? "amostra pequena" : "",
                          ehDaDecisao(f) ? "usada na decisão" : "",
                          cat !== ALL && pagoHoje != null && pagoHoje >= f.de && pagoHoje < f.ate
                            ? "← nossa tarifa hoje"
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
