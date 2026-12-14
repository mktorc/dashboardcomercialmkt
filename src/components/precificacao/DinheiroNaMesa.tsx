import { useMemo, useState } from "react";
import { ArrowRight, Info } from "lucide-react";
import { Carregando } from "./Carregando";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PickupChart } from "@/components/precificacao/PickupChart";
import { Ajuda, AjudaItem } from "@/components/precificacao/Ajuda";
import { DinheiroPatio } from "@/components/precificacao/DinheiroPatio";
import { MesaMes } from "@/components/precificacao/MesaMes";
import { useDecisorPadrao } from "@/components/precificacao/decisor-padrao";
import { mesDecisao } from "@/lib/mesa-mes";
import { DEFAULT_CRIT, priorityRows } from "@/lib/prioridades";
import { BASE_TXT } from "@/lib/captura-categoria";
import { dinheiro, grupoDe } from "@/lib/decisao";
import {
  FAIXAS_LEAD,
  analisarMesa,
  celulaMapa,
  corRecorrencia,
  curvaVendas,
  mapaAno,
  faixaLeadDe,
  curvasComparacao,
  datasAcima,
  previsoes,
  tarifaProximasDoMes,
  resumoMesa,
  rotuloMeses,
  type Faixa,
  type Perda,
  ACAO_MESA_PADRAO,
  datasAtrasadas,
  MESA_PADRAO,
  type AcaoMesa,
} from "@/lib/dinheiro-mesa";
import { usePace, type PacePayload } from "@/lib/occupancy-pace";

/** Ganho mínimo (%) do preço possível sobre o cobrado para um padrão virar cartão. */
import type { Range } from "@/lib/pricing-range";

const ALL_CAT = "__all__";
/** Opções "Próximos N meses" (valores que não colidem com o número de um mês). */
const PRESETS = [3, 6, 9, 12].map((n) => ({
  value: `proximos-${n}`,
  n,
  label: `Próximos ${n} meses`,
}));
const PROXIMOS = "proximos-6";
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const dataBR = (iso: string) => iso.split("-").reverse().join("/");
const faixaTxt = (f: Faixa | null) =>
  !f
    ? "—"
    : Math.round(f.min) === Math.round(f.max)
      ? dinheiro(f.min)
      : `${dinheiro(f.min)} a ${dinheiro(f.max).replace("US$ ", "")}`;

export type AbrirPrioridades = (category: string, range: Range) => void;

export function DinheiroNaMesa({ onAbrirPrioridades }: { onAbrirPrioridades?: AbrirPrioridades }) {
  const q = usePace();
  if (q.isLoading) return <Carregando texto="Carregando…" />;
  if (q.error || !q.data)
    return (
      <Card className="p-6 text-sm text-muted-foreground">Sem dados de ocupação publicados.</Card>
    );
  if (!q.data.payload.linhas.some((l) => l.m))
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        O payload publicado não traz o preço de cada diária (precisa de v6 ou mais).
      </Card>
    );
  return <DoisLados payload={q.data.payload} onAbrirPrioridades={onAbrirPrioridades} />;
}

/** Os dois lados do erro de preço: vender barato e cedo demais (mesa) e ficar com carro parado com preço alto (pátio). */
function DoisLados({
  payload,
  onAbrirPrioridades,
}: {
  payload: PacePayload;
  onAbrirPrioridades?: AbrirPrioridades | undefined;
}) {
  const [lado, setLado] = useState<"mesa" | "patio">("mesa");
  const opcao = (k: "mesa" | "patio", titulo: string, sub: string) => (
    <button
      type="button"
      onClick={() => setLado(k)}
      aria-pressed={lado === k}
      className={`flex-1 rounded-lg border px-4 py-2 text-left transition-colors ${
        lado === k ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-muted/40"
      }`}
    >
      <div className="text-sm font-semibold">{titulo}</div>
      <div className="text-xs text-muted-foreground">{sub}</div>
    </button>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        {opcao("mesa", "Dinheiro na mesa", "Vendemos barato e cedo demais: lotou antes da hora")}
        {opcao("patio", "Dinheiro no pátio", "Preço alto e carro parado: fechou vazio")}
      </div>
      {lado === "mesa" ? (
        <Painel payload={payload} onAbrirPrioridades={onAbrirPrioridades} />
      ) : (
        <DinheiroPatio payload={payload} onAbrirPrioridades={onAbrirPrioridades} />
      )}
    </div>
  );
}

function Painel({
  payload,
  onAbrirPrioridades,
}: {
  payload: PacePayload;
  onAbrirPrioridades?: AbrirPrioridades | undefined;
}) {
  const [celula, setCelula] = useState<{ category: string; mes: number } | null>(null);
  const [exemploKey, setExemploKey] = useState<string | null>(null);
  const [verDatas, setVerDatas] = useState(false);
  const [verHistorico, setVerHistorico] = useState(false);
  const perdas = useMemo(() => analisarMesa(payload), [payload]);
  const resumo = useMemo(() => resumoMesa(perdas), [perdas]);
  const mapa = useMemo(() => mapaAno(perdas), [perdas]);
  const filtradas = celula
    ? perdas.filter(
        (p) => p.category === celula.category && Number(p.date.slice(5, 7)) === celula.mes,
      )
    : perdas;
  const exemplo =
    (exemploKey && perdas.find((p) => `${p.date}|${p.category}` === exemploKey)) ||
    filtradas[0] ||
    null;
  const cats = [...new Set(perdas.map((p) => p.category))].sort();

  return (
    <TooltipProvider delayDuration={150}>
      <div className="space-y-4">
        {resumo.comPerda ? (
          <Card className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-4">
            <span className="text-sm text-muted-foreground">Deixado na mesa desde 2024</span>
            <span className="text-2xl font-semibold tabular-nums">{faixaTxt(resumo.total)}</span>
            <span className="text-sm text-muted-foreground">
              em {resumo.datas} datas que lotaram cedo (estimativa: com preço maior, parte das
              reservas poderia não acontecer)
            </span>
          </Card>
        ) : null}

        <OndeRepete payload={payload} perdas={perdas} onAbrirPrioridades={onAbrirPrioridades} />

        <Card className="p-4">
          <button
            type="button"
            className="flex w-full items-center gap-1 text-left font-semibold"
            onClick={() => setVerHistorico((v) => !v)}
          >
            <span>{verHistorico ? "▾" : "▸"}</span>
            Histórico completo{" "}
            <span className="font-normal text-muted-foreground">
              (mapa do ano, uma data de exemplo e a lista de todas as datas que esgotaram cedo)
            </span>
          </button>
        </Card>
        {verHistorico ? (
          <>
            {/* Mapa do ano */}
            {cats.length ? (
              <Card className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold">Mapa do ano</h2>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info className="size-4 cursor-help text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs text-xs">
                        Todos os anos juntos. Cor: em quantos anos aquele mês esgotou cedo (1, 2, 3
                        ou mais). Número: perda estimada somada (conservadora). Clique para ver o
                        exemplo e as datas daquela célula.
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  {celula ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => (setCelula(null), setExemploKey(null))}
                    >
                      Limpar filtro ({celula.category} · {MESES[celula.mes - 1]})
                    </Button>
                  ) : null}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] border-separate border-spacing-1 text-xs">
                    <thead>
                      <tr>
                        <th />
                        {MESES.map((m) => (
                          <th key={m} className="font-normal text-muted-foreground">
                            {m}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {cats.map((c) => (
                        <tr key={c}>
                          <td className="whitespace-nowrap pr-2 text-muted-foreground">{c}</td>
                          {MESES.map((_, i) => {
                            const mes = i + 1;
                            const v = mapa.get(`${c}|${mes}`);
                            const ativo = celula?.category === c && celula.mes === mes;
                            return (
                              <td key={mes} className="p-0">
                                {v ? (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <button
                                        type="button"
                                        onClick={() => (
                                          setCelula(ativo ? null : { category: c, mes }),
                                          setExemploKey(null)
                                        )}
                                        className={`h-9 w-full rounded px-1 tabular-nums ${celulaMapa(v).classe} ${ativo ? "ring-2 ring-foreground" : ""}`}
                                      >
                                        {celulaMapa(v).valor != null
                                          ? dinheiro(celulaMapa(v).valor!)
                                          : ""}
                                      </button>
                                    </TooltipTrigger>
                                    <TooltipContent className="text-xs">
                                      {c} · {MESES[i]}: {celulaMapa(v).dica}
                                      {celulaMapa(v).tipo === "perda"
                                        ? ` · perda ${faixaTxt(v)}`
                                        : ""}
                                    </TooltipContent>
                                  </Tooltip>
                                ) : (
                                  <div className="h-9 rounded bg-muted/30" />
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex gap-3 text-xs text-muted-foreground">
                  {[1, 2, 3].map((n) => (
                    <span key={n} className="flex items-center gap-1">
                      <span className={`size-3 rounded ${corRecorrencia(n)}`} />
                      perda em {n === 3 ? "3+ anos" : `${n} ano${n > 1 ? "s" : ""}`}
                    </span>
                  ))}
                  <span className="flex items-center gap-1">
                    <span className="size-3 rounded border border-dashed border-muted-foreground/50 bg-muted/30" />
                    esgotou cedo sem sinal de preço maior
                  </span>
                </div>
              </Card>
            ) : null}

            {/* Exemplo */}
            {exemplo ? (
              <div id="exemplo-mesa" className="scroll-mt-4">
                <Exemplo p={exemplo} payload={payload} />
              </div>
            ) : null}

            {/* Todas as datas */}
            <Card className="space-y-3 p-4">
              <button
                type="button"
                className="flex w-full items-center gap-1 text-left font-semibold"
                onClick={() => setVerDatas((v) => !v)}
              >
                <span>{verDatas ? "▾" : "▸"}</span>
                Ver todas as datas{" "}
                <span className="font-normal text-muted-foreground">
                  ({filtradas.length}
                  {celula ? ` em ${celula.category} · ${MESES[celula.mes - 1]}` : ""})
                </span>
              </button>
              {verDatas ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead className="text-xs text-muted-foreground">
                      <tr className="text-left">
                        <th className="py-1 font-normal">Data</th>
                        <th className="font-normal">Categoria</th>
                        <th className="font-normal">Lotou em</th>
                        <th className="font-normal">Maior adiantamento</th>
                        <th className="font-normal">Diária paga</th>
                        <th className="font-normal">Preço possível</th>
                        <th className="font-normal">Perda estimada</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtradas.map((p) => {
                        const k = `${p.date}|${p.category}`;
                        return (
                          <tr
                            key={k}
                            className={`cursor-pointer border-t border-border hover:bg-muted/40 ${exemplo && `${exemplo.date}|${exemplo.category}` === k ? "bg-muted/50" : ""}`}
                            onClick={() => {
                              setExemploKey(k);
                              // Leva até o exemplo (antes subia para o topo da página, acima dele).
                              document
                                .getElementById("exemplo-mesa")
                                ?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}
                          >
                            <td className="py-1.5">{dataBR(p.date)}</td>
                            <td>{p.category}</td>
                            <td>D-{p.lotouEm}</td>
                            <td className="tabular-nums">
                              +{Math.round(p.ppMax)} p.p. em D-{p.ppEm}
                            </td>
                            <td className="tabular-nums">
                              {p.diariaPaga != null ? dinheiro(p.diariaPaga) : "—"}
                            </td>
                            <td className="tabular-nums">
                              {p.possivel
                                ? Math.round(p.possivel.conservador) ===
                                  Math.round(p.possivel.otimista)
                                  ? dinheiro(p.possivel.conservador)
                                  : `${dinheiro(p.possivel.conservador)}–${Math.round(p.possivel.otimista)}`
                                : "sem referência acima"}
                            </td>
                            <td className="font-medium tabular-nums">{faixaTxt(p.perda)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </Card>
          </>
        ) : null}
      </div>
    </TooltipProvider>
  );
}

function Exemplo({ p, payload }: { p: Perda; payload: PacePayload }) {
  const row = payload.linhas.find((r) => r.d === p.date && r.c === p.category);
  if (!row) return null;
  const cv = curvaVendas(row, p.curva);
  const dados = cv.pontos.map((x) => ({
    label: x.L === p.lotouEm ? `D-${x.L} (esgotou)` : x.label,
    atual: x.atual != null ? Math.round(x.atual) : null,
    esperada: x.normal != null ? Math.round(x.normal) : null,
  }));
  const topo = Math.max(100, ...dados.flatMap((d) => [d.atual ?? 0, d.esperada ?? 0]));
  const yMax = topo > 100 ? Math.ceil(topo / 10) * 10 : 100;
  const EIXO = 180;
  const antes = Math.max(0, Math.min(1, (EIXO - Math.min(p.lotouEm, EIXO)) / EIXO));
  const pagaAntes = p.diariaPagaCedo ?? p.diariaPaga;
  return (
    <Card className="space-y-3 p-4">
      <div>
        <h2 className="text-lg font-semibold">
          Exemplo: {dataBR(p.date)} · {p.category}
        </h2>
        <p className="text-xs text-muted-foreground">
          Esgotou em D-{p.lotouEm}, com até {Math.round(p.ppMax)} p.p. acima do ritmo normal (D-
          {p.ppEm}). Perda estimada {faixaTxt(p.perda)}.
        </p>
      </div>
      <PickupChart
        title="Ocupação da frota em cada antecedência"
        data={dados}
        yMax={yMax}
        esperadaNome={`Ritmo normal (${BASE_TXT[p.curva.base]})`}
        note={`Linha cheia: como esta data vendeu. Tracejada: o ritmo normal da categoria e mês, levado à ocupação final desta data. Esgotou em D-${p.lotouEm}.`}
      />
      <div>
        <div className="flex overflow-hidden rounded-md text-xs">
          <div
            className="bg-info/20 px-2 py-2 text-info"
            style={{ width: `${Math.max(antes * 100, 20)}%` }}
          >
            até D-{p.lotouEm}: vendido a {pagaAntes != null ? dinheiro(pagaAntes) : "—"}
          </div>
          <div className="flex-1 bg-destructive/15 px-2 py-2 text-destructive">
            depois: sem carro para vender
            {p.possivel ? ` (clientes pagariam ~${dinheiro(p.possivel.conservador)})` : ""}
          </div>
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>D-{EIXO}</span>
          <span>D-0</span>
        </div>
      </div>
    </Card>
  );
}

/* ───────────────────────── onde o erro pode se repetir ───────────────────────── */

const sinalPp = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v))} p.p.`;
const sinalPct = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v * 100))}%`;
const ORDEM_ACAO = {
  repetindo: 0,
  desacelerou: 1,
  acelerado: 2,
  risco: 3,
  atrasado: 4,
  passou: 5,
  "sem-padrao": 6,
} as const;

function OndeRepete({
  payload,
  perdas,
  onAbrirPrioridades,
}: {
  payload: PacePayload;
  perdas: Perda[];
  onAbrirPrioridades?: AbrirPrioridades | undefined;
}) {
  const hoje = payload.hoje;
  const proximosMeses = Array.from(
    { length: 12 },
    (_, i) => ((Number(hoje.slice(5, 7)) - 1 + i) % 12) + 1,
  );
  const [mesF, setMesF] = useState<string>(PROXIMOS);
  const [catF, setCatF] = useState<string>(ALL_CAT);
  const [sel, setSel] = useState<string | null>(null);
  const todas = useMemo(() => previsoes(perdas, payload), [perdas, payload]);
  const preset = PRESETS.find((p) => p.value === mesF);
  const mesesOk = preset ? proximosMeses.slice(0, preset.n) : [Number(mesF)];
  const lista = todas
    .filter(
      (x) =>
        x.acao.tipo !== "sem-padrao" &&
        mesesOk.includes(x.licao.mes) &&
        (catF === ALL_CAT || x.licao.category === catF),
    )
    .sort(
      (a, b) =>
        ORDEM_ACAO[a.acao.tipo] - ORDEM_ACAO[b.acao.tipo] || b.licao.perda.max - a.licao.perda.max,
    );
  const cats = [...new Set(todas.map((x) => x.licao.category))].sort();
  const escolhido = lista.find((x) => `${x.licao.category}|${x.licao.mes}` === sel) ?? null;
  // A etiqueta do card é a contagem da própria fila (mesma decisão do calendário e da Prioridades).
  const { model, decide } = useDecisorPadrao(payload);
  const fila = useMemo(() => {
    const out = new Map<string, Record<"subir" | "baixar" | "manter" | "verificar", number>>();
    if (!model) return out;
    for (const x of lista) {
      const d = x.sit?.datas;
      if (!d?.length) continue;
      const linhas = priorityRows(
        model,
        payload.hoje,
        {
          from: d[0]!,
          to: d[d.length - 1]!,
          category: x.licao.category,
          minLead: 0,
          maxLead: 9999,
        },
        DEFAULT_CRIT,
      );
      const c = { subir: 0, baixar: 0, manter: 0, verificar: 0 };
      for (const dia of mesDecisao({ linhas, decide }).dias) {
        const a = dia.decisao?.acao;
        if (!a) continue;
        const g = grupoDe(a);
        if (g === "subir") c.subir++;
        else if (g === "baixar") c.baixar++;
        else if (g === "verificar") c.verificar++;
        else c.manter++;
      }
      out.set(`${x.licao.category}|${x.licao.mes}`, c);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, decide, payload.hoje, lista.map((x) => `${x.licao.category}|${x.licao.mes}`).join()]);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold">Onde o erro pode se repetir</h2>
            <ComoAvaliamos />
          </div>
          <p className="text-xs text-muted-foreground">
            Meses que esgotaram antes da hora em 2 anos ou mais, e como as próximas datas estão
            vendendo. Clique num card para ver o gráfico.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={mesF} onValueChange={setMesF}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRESETS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
              {proximosMeses.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {MESES[m - 1]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={catF} onValueChange={setCatF}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CAT}>Todas as categorias</SelectItem>
              {cats.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {lista.length === 0 ? (
        <Card className="p-4 text-sm text-muted-foreground">
          Nenhum mês com padrão recorrente de esgotar cedo neste recorte.
        </Card>
      ) : (
        lista.map((x) => {
          const k = `${x.licao.category}|${x.licao.mes}`;
          const { licao: l, sit, acao } = x;
          const borda =
            acao.tipo === "repetindo" || parouDeVender(sit)
              ? "border-destructive/70"
              : acao.tipo === "risco" || acao.tipo === "acelerado" || acao.tipo === "desacelerou"
                ? "border-warning/70"
                : "border-border";
          return (
            <div
              key={k}
              role="button"
              tabIndex={0}
              onClick={() => setSel(sel === k ? null : k)}
              onKeyDown={(e) => e.key === "Enter" && setSel(sel === k ? null : k)}
              className={`cursor-pointer space-y-3 rounded-lg border-2 p-4 text-sm hover:bg-muted/40 ${borda}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">
                    {l.category} · {MESES[l.mes - 1]}
                  </h3>
                  <EtiquetaFila c={fila.get(k)} parou={parouDeVender(sit)} />
                  <span className="text-xs text-muted-foreground">
                    {sit ? `${sit.datas.length} datas · faltam ~${Math.round(sit.lead)} dias` : ""}
                  </span>
                </div>
                {onAbrirPrioridades && sit ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAbrirPrioridades(l.category, {
                        from: sit.datas[0]!,
                        to: sit.datas[sit.datas.length - 1]!,
                      });
                    }}
                  >
                    Ver na Prioridades
                  </Button>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                <Numero
                  rotulo={`Esgotou (${l.anos.join(", ")})`}
                  valor={l.esgotaEm != null ? `D-${Math.round(l.esgotaEm)}` : "—"}
                  sub={l.janela != null ? `normal do mês: D-${Math.round(l.janela)}` : undefined}
                />
                <Numero
                  rotulo="Hoje × normal"
                  valor={sit ? sinalPp(sit.pp) : "—"}
                  sub="vendido a mais que o normal"
                  tom={sit && sit.pp >= 10 ? "alto" : undefined}
                />
                <Numero
                  rotulo="Últimos 14 dias"
                  valor={sit ? `${sit.ritmo.atual}` : "—"}
                  sub={sit ? `diárias · normal ~${Math.round(sit.ritmo.normal)}` : undefined}
                  tom={parouDeVender(sit) ? "alto" : undefined}
                />
                <Numero
                  rotulo="Últimos clientes pagaram"
                  valor={l.premio != null ? sinalPct(l.premio) : "—"}
                  sub={`perda ${faixaTxt(l.perda.max ? l.perda : null)}`}
                />
              </div>
              {acao.tipo === "repetindo" && sit ? (
                <p className="text-xs text-muted-foreground">
                  Datas acima do normal: {intervalosTxt(datasAcima(sit))}
                </p>
              ) : null}
              {escolhido && sel === k && x.curva && x.fin != null ? (
                <div onClick={(e) => e.stopPropagation()}>
                  {sit ? (
                    <MesaMes
                      payload={payload}
                      category={sit.category}
                      datas={sit.datas}
                      onAbrirPrioridades={onAbrirPrioridades}
                    />
                  ) : null}
                  <PickupChart
                    title="Ocupação da frota por antecedência"
                    data={curvasComparacao(payload.linhas, l, x.curva, x.fin, sit, hoje).map(
                      (p) => ({
                        label: p.label,
                        atual: p.atual,
                        atualTxt: p.atualTxt,
                        esperada: p.normal,
                        tipica: p.tipica,
                      }),
                    )}
                    esperadaNome="Ritmo normal"
                    extras={[
                      {
                        key: "tipica",
                        name: "Anos que esgotaram cedo",
                        color: "rgb(239 68 68)",
                        dash: "4 3",
                      },
                    ]}
                    yMax={100}
                    note="Atual: % da frota já vendida nas próximas datas do mês, cada ponto só com as datas que já chegaram àquela antecedência (em D-30, só as retiradas até 30 dias de hoje; o mês inteiro está na linha acima do gráfico). Ritmo normal: média de TODAS as datas do mês (as que lotam e as que não lotam), por isso termina abaixo de 100%. Anos que esgotaram cedo: a média só das datas que lotaram antes da hora."
                  />
                </div>
              ) : null}
            </div>
          );
        })
      )}
    </section>
  );
}

function Numero({
  rotulo,
  valor,
  sub,
  tom,
}: {
  rotulo: string;
  valor: string;
  sub?: string | undefined;
  tom?: "alto" | undefined;
}) {
  return (
    <div className="rounded-md bg-muted/40 px-3 py-2">
      <div className="text-xs text-muted-foreground">{rotulo}</div>
      <div className={`text-lg font-semibold tabular-nums ${tom === "alto" ? "text-destructive" : ""}`}>
        {valor}
      </div>
      {sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function EtiquetaFila({
  c,
  parou,
}: {
  c: Record<"subir" | "baixar" | "manter" | "verificar", number> | undefined;
  parou: boolean;
}) {
  const partes = c
    ? (
        [
          ["Subir", c.subir, "text-success"],
          ["Baixar", c.baixar, "text-destructive"],
          ["Manter", c.manter, "text-muted-foreground"],
          ["Verificar", c.verificar, "text-warning"],
        ] as const
      ).filter(([, n]) => n > 0)
    : [];
  return (
    <>
      {parou ? (
        <span className="rounded border border-destructive/70 px-1.5 py-0.5 text-xs font-medium text-destructive">
          Parou de vender
        </span>
      ) : null}
      {partes.length ? (
        <span className="rounded border border-border px-1.5 py-0.5 text-xs font-medium">
          Fila:{" "}
          {partes.map(([t, n, cls], i) => (
            <span key={t} className={cls}>
              {i ? " · " : ""}
              {t} {n}
            </span>
          ))}
        </span>
      ) : null}
    </>
  );
}

export function EtiquetaAcao({ acao, parou }: { acao: AcaoMesa; parou: boolean }) {
  const [txt, cls] = parou
    ? ["Parou de vender", "border-destructive/70 text-destructive"]
    : acao.tipo === "repetindo"
      ? [`Subir ~${acao.subirPct}%`, "border-destructive/70 text-destructive"]
      : acao.tipo === "desacelerou"
        ? ["Segurar: desacelerou", "border-warning/70 text-warning"]
        : acao.tipo === "acelerado" || acao.tipo === "risco"
          ? ["Não baixar", "border-warning/70 text-warning"]
          : acao.tipo === "atrasado"
            ? ["Atrás do ritmo: trava solta", "border-destructive/70 text-destructive"]
            : ["Janela passou", "border-border text-muted-foreground"];
  return <span className={`rounded border px-1.5 py-0.5 text-xs font-medium ${cls}`}>{txt}</span>;
}

/** As condições da avaliação, num lugar só (antes estavam espalhadas em parágrafos). */
function ComoAvaliamos() {
  const m = MESA_PADRAO;
  const a = ACAO_MESA_PADRAO;
  return (
    <Ajuda titulo="Como avaliamos">
      <AjudaItem nome="Esgotou cedo">
        a data chegou a {Math.round(m.ocupLotou * 100)}% da frota pelo menos {m.margemJanela} dias
        antes da janela normal do mês.
      </AjudaItem>
      <AjudaItem nome="Janela normal do mês">
        a antecedência típica (mediana) em que as outras datas do mesmo mês e categoria esgotaram,
        em todos os anos. Com menos de {m.minEsgotadas} datas esgotadas, a antecedência em que o mês
        costuma ter {Math.round(m.capturaJanela * 100)}% das reservas. Ex.: janela D-30 e esgotou em
        D-30 = normal; em D-45 = cedo.
      </AjudaItem>
      <AjudaItem nome="Padrão">esgotou cedo em {a.minAnos} anos ou mais.</AjudaItem>
      <AjudaItem nome="Hoje × normal">
        % da frota já vendida hoje nas próximas datas do mês menos o normal nessa antecedência. O
        normal é a média de todas as datas do mês (as que lotam e as que não lotam), por isso a
        curva dele termina abaixo de 100%.
      </AjudaItem>
      <AjudaItem nome="Fila">
        quantas datas do mês a fila de decisões manda subir, baixar, manter ou verificar. É a mesma
        decisão do calendário do card e da Prioridades: meta de passar o faturamento por veículo do
        melhor ano.
      </AjudaItem>
      <AjudaItem nome="Parou de vender">
        nenhuma diária nova em 14 dias quando o normal era {PAROU_NORMAL_MIN} ou mais.
      </AjudaItem>
    </Ajuda>
  );
}

/** Ritmo zerado com histórico de venda no mesmo trecho: alarme, não "segure o preço". */
const PAROU_NORMAL_MIN = 10;
function parouDeVender(sit: { ritmo: { atual: number; normal: number } } | null | undefined) {
  return !!sit && sit.ritmo.atual === 0 && sit.ritmo.normal >= PAROU_NORMAL_MIN;
}

/** "02/05 a 19/05, 22/05": datas seguidas viram intervalo (antes era uma parede de datas). */
function intervalosTxt(datas: string[]): string {
  const ds = [...datas].sort();
  const out: string[] = [];
  let ini = ds[0];
  let fim = ds[0];
  const prox = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  };
  const fecha = () => {
    if (!ini || !fim) return;
    out.push(
      ini === fim
        ? dataBR(ini).slice(0, 5)
        : `${dataBR(ini).slice(0, 5)} a ${dataBR(fim).slice(0, 5)}`,
    );
  };
  for (const d of ds.slice(1)) {
    if (d === prox(fim!)) fim = d;
    else {
      fecha();
      ini = d;
      fim = d;
    }
  }
  fecha();
  return out.join(", ");
}
