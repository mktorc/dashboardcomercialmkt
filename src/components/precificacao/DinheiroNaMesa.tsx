import { useMemo, useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import { Carregando } from "./Carregando";
import { Segmented } from "@/components/dashboard/Segmented";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
import { ChipsAcao } from "@/components/precificacao/ChipsAcao";
import {
  AjudaPatio,
  DatasPatio,
  DetalhePatio,
  usePatio,
  type AlertaPatio,
} from "@/components/precificacao/DinheiroPatio";
import { MesaMes } from "@/components/precificacao/MesaMes";
import { useDecisorPadrao } from "@/components/precificacao/decisor-padrao";
import { DEFAULT_CRIT, priorityRows } from "@/lib/prioridades";
import { BASE_TXT } from "@/lib/captura-categoria";
import { dinheiro, type Decisao } from "@/lib/decisao";
import { contarAcoes } from "@/lib/decisao-apoio";
import { contraNormal, repeteMesa, repetePatio, type Repete } from "@/lib/erros-preco";
import {
  ACAO_MESA_PADRAO,
  MESA_PADRAO,
  analisarMesa,
  celulaMapa,
  corRecorrencia,
  curvaVendas,
  curvasComparacao,
  mapaAno,
  porqueMesa,
  previsoes,
  resumoMesa,
  type Faixa,
  type Perda,
  type Previsao,
} from "@/lib/dinheiro-mesa";
import { usePace, type PacePayload } from "@/lib/occupancy-pace";
import { dataBR } from "@/lib/pricing-format";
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
  return <Painel payload={q.data.payload} onAbrirPrioridades={onAbrirPrioridades} />;
}

type Erro = {
  key: string;
  category: string;
  mes: number;
  anos: (number | string)[];
  perda: Faixa;
  repete: Repete;
  hoje: string;
  /** Próximas datas do mês. */
  de: string | null;
  ate: string | null;
} & ({ lado: "mesa"; x: Previsao } | { lado: "patio"; x: AlertaPatio });

const LADO = {
  patio: { nome: "Carro parado", cor: "bg-info", frase: "Preço alto: a data fechou vazia" },
  mesa: { nome: "Vendeu barato", cor: "bg-warning", frase: "Preço baixo: lotou antes da hora" },
} as const;
const REPETE_TXT: Record<Repete, string> = {
  agora: "Acontecendo de novo",
  olho: "De olho",
  nao: "Este ano não",
};
const COLUNAS =
  "grid grid-cols-2 items-center gap-x-4 gap-y-1.5 md:grid-cols-[minmax(10rem,1.2fr)_8.5rem_minmax(9rem,1fr)_minmax(10rem,1.1fr)_minmax(8rem,1fr)_1rem]";

/** Os dois lados do erro de preço numa lista só, do mais caro ao mais barato, separando o que está se repetindo agora. */
function Painel({
  payload,
  onAbrirPrioridades,
}: {
  payload: PacePayload;
  onAbrirPrioridades?: AbrirPrioridades | undefined;
}) {
  const perdas = useMemo(() => analisarMesa(payload), [payload]);
  const resumo = useMemo(() => resumoMesa(perdas), [perdas]);
  const prev = useMemo(() => previsoes(perdas, payload), [perdas, payload]);
  const patio = usePatio(payload);
  const [lado, setLado] = useState<"mesa" | "patio" | null>(null);
  const [aba, setAba] = useState<Repete>("agora");
  const [mesF, setMesF] = useState<string>(PROXIMOS);
  const [catF, setCatF] = useState<string>(ALL_CAT);
  const [aberto, setAberto] = useState<string | null>(null);
  const [verHistorico, setVerHistorico] = useState(false);

  const proximosMeses = Array.from(
    { length: 12 },
    (_, i) => ((Number(payload.hoje.slice(5, 7)) - 1 + i) % 12) + 1,
  );
  const preset = PRESETS.find((p) => p.value === mesF);
  const mesesOk = preset ? proximosMeses.slice(0, preset.n) : [Number(mesF)];
  const todos: Erro[] = [
    ...prev
      .filter((x) => x.acao.tipo !== "sem-padrao")
      .map((x): Erro => ({
        lado: "mesa",
        x,
        key: `mesa|${x.licao.category}|${x.licao.mes}`,
        category: x.licao.category,
        mes: x.licao.mes,
        anos: x.licao.anos,
        perda: x.licao.perda,
        repete: repeteMesa(x.acao.tipo),
        hoje: !x.sit
          ? "sem datas à venda"
          : parouDeVender(x.sit)
            ? "parou de vender há 14 dias"
            : x.acao.tipo === "desacelerou"
              ? "vendeu cedo, mas desacelerou"
              : `vendendo ${contraNormal(x.sit.pp)}`,
        de: x.sit?.datas[0] ?? null,
        ate: x.sit?.datas.at(-1) ?? null,
      })),
    ...patio.alertas.map((x): Erro => ({
      lado: "patio",
      x,
      key: `patio|${x.category}|${x.mes}`,
      category: x.category,
      mes: x.mes,
      anos: x.anos,
      perda: x.perda,
      repete: repetePatio(x.acima),
      hoje:
        x.acima == null
          ? "sem tarifa publicada"
          : Math.round(x.acima * 100) === 0
            ? "tarifa no normal"
            : `tarifa ${Math.abs(Math.round(x.acima * 100))}% ${x.acima > 0 ? "acima" : "abaixo"} do normal`,
      de: x.de,
      ate: x.ate,
    })),
  ];
  const filtrados = todos
    .filter(
      (e) =>
        mesesOk.includes(e.mes) &&
        (catF === ALL_CAT || e.category === catF) &&
        (lado == null || e.lado === lado),
    )
    .sort((a, b) => b.perda.max - a.perda.max);
  const lista = filtrados.filter((e) => e.repete === aba);
  const maior = Math.max(1, ...filtrados.map((e) => e.perda.max));
  const cats = [...new Set(todos.map((e) => e.category))].sort();

  // O que a fila manda em cada categoria × mês (a mesma decisão das Prioridades), só na próxima ocorrência do mês.
  const { model, decide, carregando } = useDecisorPadrao(payload);
  const decisoes = useMemo(() => {
    if (!model || !decide) return [];
    return priorityRows(
      model,
      payload.hoje,
      { from: payload.hoje, to: payload.ate, category: null, minLead: 0, maxLead: 9999 },
      DEFAULT_CRIT,
    )
      .map((r) => decide(r))
      .filter((d): d is Decisao => d != null);
  }, [model, decide, payload.hoje, payload.ate]);

  const custo = { mesa: resumo.total, patio: patio.total };
  const custoMax = Math.max(1, custo.mesa.max, custo.patio.max);
  const pior = custo.patio.max >= custo.mesa.max ? "patio" : "mesa";

  return (
    <TooltipProvider delayDuration={150}>
      <div className="space-y-4">
        <Card className="space-y-4 p-4">
          <div>
            <p className="text-2xl font-semibold">
              {pior === "patio"
                ? "O erro que mais custa é o carro parado com preço alto"
                : "O erro que mais custa é vender barato e lotar cedo"}
            </p>
            <p className="text-sm text-muted-foreground">
              Estimativa do que deixamos de faturar desde 2024. Clique num lado para ver só ele.
            </p>
          </div>
          <div className="max-w-3xl space-y-1">
            {(["patio", "mesa"] as const)
              .slice()
              .sort((a, b) => custo[b].max - custo[a].max)
              .map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={lado === k}
                  onClick={() => setLado((x) => (x === k ? null : k))}
                  className={`grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-md px-2 py-2 text-left text-sm hover:bg-muted/40 sm:grid-cols-[14rem_1fr_11rem] ${lado === k ? "bg-primary/30" : ""} ${lado && lado !== k ? "opacity-50" : ""}`}
                >
                  <span>
                    <span className="block font-medium">{LADO[k].nome}</span>
                    <span className="block text-xs text-muted-foreground">{LADO[k].frase}</span>
                  </span>
                  <span className="order-last col-span-2 h-3 overflow-hidden rounded-full bg-muted/50 sm:order-none sm:col-span-1">
                    <span
                      className={`block h-full rounded-full ${LADO[k].cor}`}
                      style={{ width: `${(custo[k].max / custoMax) * 100}%` }}
                    />
                  </span>
                  <span className="text-right font-semibold tabular-nums">
                    {faixaTxt(custo[k].max ? custo[k] : null)}
                  </span>
                </button>
              ))}
          </div>
        </Card>

        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <h2 className="font-semibold">Onde o erro pode se repetir</h2>
              <ComoAvaliamos />
              <AjudaPatio />
            </div>
            <div className="flex flex-wrap gap-2">
              <Select value={mesF} onValueChange={setMesF}>
                <SelectTrigger className="w-44" aria-label="Meses">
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
                <SelectTrigger className="w-48" aria-label="Categoria">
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
          <Segmented
            label="Está se repetindo?"
            value={aba}
            onChange={(v) => (setAba(v), setAberto(null))}
            options={(["agora", "olho", "nao"] as const).map((k) => ({
              value: k,
              label: `${REPETE_TXT[k]} ${filtrados.filter((e) => e.repete === k).length}`,
            }))}
          />
          {lista.length ? (
            <div>
              <div
                className={`hidden border-b border-border pb-1 text-xs text-muted-foreground md:grid ${COLUNAS}`}
              >
                <span>Categoria e mês</span>
                <span>Erro</span>
                <span>Custou desde 2024</span>
                <span>Hoje</span>
                <span>Na fila</span>
                <span />
              </div>
              {lista.map((e) => {
                const on = aberto === e.key;
                const ds =
                  e.de && e.ate
                    ? decisoes.filter(
                        (d) => d.category === e.category && d.date >= e.de! && d.date <= e.ate!,
                      )
                    : [];
                return (
                  <div key={e.key} className="border-b border-border last:border-0">
                    <div
                      onClick={() => setAberto(on ? null : e.key)}
                      className={`cursor-pointer py-3 text-sm hover:bg-muted/40 ${COLUNAS}`}
                    >
                      <div>
                        <button type="button" aria-expanded={on} className="text-left font-medium">
                          {e.category} · {MESES[e.mes - 1]}
                        </button>
                        <div className="text-xs text-muted-foreground">
                          aconteceu em {e.anos.join(", ")}
                        </div>
                      </div>
                      <span className="flex items-center gap-1.5 text-xs">
                        <span
                          className={`size-2 shrink-0 rounded-full ${LADO[e.lado].cor}`}
                          aria-hidden
                        />
                        {LADO[e.lado].nome}
                      </span>
                      <span className="space-y-1">
                        <span className="block h-1.5 overflow-hidden rounded-full bg-muted/50">
                          <span
                            className={`block h-full rounded-full ${LADO[e.lado].cor}`}
                            style={{ width: `${(e.perda.max / maior) * 100}%` }}
                          />
                        </span>
                        <span className="block text-xs tabular-nums">
                          {e.perda.max > 0 ? faixaTxt(e.perda) : "sem sinal de preço maior"}
                        </span>
                      </span>
                      <span
                        className={`text-xs ${e.repete === "agora" ? "text-destructive" : "text-muted-foreground"}`}
                      >
                        {e.hoje}
                      </span>
                      <div className="col-span-2 md:col-span-1">
                        {carregando ? (
                          <span className="text-xs text-muted-foreground">carregando…</span>
                        ) : (
                          <ChipsAcao acoes={contarAcoes(ds)} />
                        )}
                      </div>
                      <ChevronDown
                        aria-hidden
                        className={`hidden size-4 text-muted-foreground transition-transform md:block ${on ? "rotate-180" : ""}`}
                      />
                    </div>
                    {on ? (
                      <div className="space-y-4 border-t border-border bg-muted/20 px-3 py-4 text-sm">
                        {e.lado === "mesa" ? (
                          <DetalheMesa
                            x={e.x}
                            payload={payload}
                            onAbrirPrioridades={onAbrirPrioridades}
                          />
                        ) : (
                          <DetalhePatio a={e.x} datas={patio.datas} />
                        )}
                        {onAbrirPrioridades && e.de && e.ate ? (
                          <button
                            type="button"
                            className="text-xs font-medium text-link hover:underline"
                            onClick={() =>
                              onAbrirPrioridades(e.category, { from: e.de!, to: e.ate! })
                            }
                          >
                            Decidir {e.category} em {MESES[e.mes - 1]} nas Prioridades →
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded border border-dashed border-border p-3 text-sm text-muted-foreground">
              {aba === "agora"
                ? "Nenhum erro antigo se repetindo neste recorte."
                : "Nada nesta lista com os filtros de agora."}
            </p>
          )}
        </Card>

        <button
          type="button"
          aria-expanded={verHistorico}
          onClick={() => setVerHistorico((v) => !v)}
          className="inline-flex items-center gap-1 text-sm font-medium text-link hover:underline"
        >
          <ChevronDown
            className={`size-4 transition-transform ${verHistorico ? "rotate-180" : ""}`}
            aria-hidden
          />
          {verHistorico ? "Esconder o histórico" : "Ver o histórico, data por data"}
        </button>
        {verHistorico ? (
          <>
            {lado !== "mesa" && patio.datas.length ? (
              <Card className="space-y-3 p-4">
                <h2 className="font-semibold">Datas com mais carro parado</h2>
                <DatasPatio lista={patio.datas} />
              </Card>
            ) : null}
            {lado !== "patio" ? <HistoricoMesa perdas={perdas} payload={payload} /> : null}
          </>
        ) : null}
      </div>
    </TooltipProvider>
  );
}

/** Um mês que já esgotou cedo: o que aconteceu, como está agora e o calendário dele. */
function DetalheMesa({
  x,
  payload,
  onAbrirPrioridades,
}: {
  x: Previsao;
  payload: PacePayload;
  onAbrirPrioridades?: AbrirPrioridades | undefined;
}) {
  const { licao: l, sit, acao } = x;
  return (
    <>
      <p className="max-w-[75ch]">{porqueMesa(l, sit, acao)}</p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Numero
          rotulo={`Esgotou (${l.anos.join(", ")})`}
          valor={l.esgotaEm != null ? `D-${Math.round(l.esgotaEm)}` : "—"}
          sub={l.janela != null ? `normal do mês: D-${Math.round(l.janela)}` : undefined}
        />
        <Numero
          rotulo="Hoje × normal"
          valor={sit ? sinalPp(sit.pp) : "—"}
          sub={
            sit
              ? sit.pp >= 0
                ? "vendido a mais que o normal"
                : "vendido a menos que o normal"
              : undefined
          }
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
          sub="contra os primeiros"
        />
      </div>
      {sit ? (
        <MesaMes
          payload={payload}
          category={sit.category}
          datas={sit.datas}
          onAbrirPrioridades={onAbrirPrioridades}
        />
      ) : null}
      {x.curva && x.fin != null ? (
        <PickupChart
          title="Ocupação da frota por antecedência"
          data={curvasComparacao(payload.linhas, l, x.curva, x.fin, sit, payload.hoje).map((p) => ({
            label: p.label,
            atual: p.atual,
            atualTxt: p.atualTxt,
            esperada: p.normal,
            tipica: p.tipica,
          }))}
          esperadaNome="Ritmo normal"
          extras={[
            {
              key: "tipica",
              name: "Anos que esgotaram cedo",
              color: "var(--destructive)",
              dash: "4 3",
            },
          ]}
          yMax={100}
          note="Atual: % da frota já vendida nas próximas datas do mês, cada ponto só com as datas que já chegaram àquela antecedência. Ritmo normal: média de TODAS as datas do mês (as que lotam e as que não lotam), por isso termina abaixo de 100%. Anos que esgotaram cedo: só as datas que lotaram antes da hora."
        />
      ) : null}
    </>
  );
}

/** Mapa do ano, uma data de exemplo e todas as datas que esgotaram cedo. */
function HistoricoMesa({ perdas, payload }: { perdas: Perda[]; payload: PacePayload }) {
  const [celula, setCelula] = useState<{ category: string; mes: number } | null>(null);
  const [exemploKey, setExemploKey] = useState<string | null>(null);
  const [verDatas, setVerDatas] = useState(false);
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
    <>
      {/* Mapa do ano */}
      {cats.length ? (
        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-semibold">Meses que esgotaram cedo</h2>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="size-4 cursor-help text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-xs">
                  Todos os anos juntos. Cor: em quantos anos aquele mês esgotou cedo (1, 2, 3 ou
                  mais). Número: perda estimada somada (conservadora). Clique para ver o exemplo e
                  as datas daquela célula.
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
                                {celulaMapa(v).tipo === "perda" ? ` · perda ${faixaTxt(v)}` : ""}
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
                          ? Math.round(p.possivel.conservador) === Math.round(p.possivel.otimista)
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
      <div
        className={`text-lg font-semibold tabular-nums ${tom === "alto" ? "text-destructive" : ""}`}
      >
        {valor}
      </div>
      {sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

/** As condições da avaliação, num lugar só (antes estavam espalhadas em parágrafos). */
function ComoAvaliamos() {
  const m = MESA_PADRAO;
  const a = ACAO_MESA_PADRAO;
  return (
    <Ajuda titulo="Vendeu barato: como avaliamos">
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
