import { useMemo } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronRight, Megaphone, Minus } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDecisorPadrao } from "@/components/precificacao/decisor-padrao";
import { agruparBlocos, dinheiro, etiquetaAcao, type IconeAcao } from "@/lib/decisao";
import { mesDecisao, type DiaMes, type Ritmo } from "@/lib/mesa-mes";
import type { PacePayload } from "@/lib/occupancy-pace";
import { DEFAULT_CRIT, priorityRows } from "@/lib/prioridades";
import type { Range } from "@/lib/pricing-range";

const ICONE: Record<IconeAcao, typeof ArrowDown> = {
  baixar: ArrowDown,
  subir: ArrowUp,
  canais: Megaphone,
  verificar: AlertTriangle,
  manter: Minus,
};

const RITMO_TXT: Record<Ritmo, string> = {
  rapido: "Acima do esperado",
  normal: "No esperado",
  devagar: "Abaixo do esperado",
};
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const pp = (v: number | null) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(0)}`);
const COR_RAPIDO = (a: number) => `oklch(0.62 0.17 25 / ${a.toFixed(2)})`;
const COR_DEVAGAR = (a: number) => `oklch(0.62 0.15 235 / ${a.toFixed(2)})`;

/** Cor da célula: a intensidade acompanha o tamanho do desvio (5 a 30 p.p.), no matiz do sinal. */
function fundo(d: DiaMes): React.CSSProperties | undefined {
  if (d.gap == null || d.ritmo === "normal" || d.ritmo == null) return undefined;
  const a = 0.18 + 0.5 * Math.min(1, (Math.abs(d.gap) - 5) / 25);
  const cor = d.ritmo === "rapido" ? COR_RAPIDO : COR_DEVAGAR;
  return { backgroundColor: cor(a), borderColor: cor(Math.min(1, a + 0.3)) };
}

function motivo(d: DiaMes["decisao"]): string | null {
  if (!d) return null;
  return (
    d.alertaDentro ??
    d.forteMotivo ??
    d.manterMotivo ??
    d.metaMotivo ??
    d.padraoMotivo ??
    d.confianca.motivos[0] ??
    null
  );
}

function Resumo({ rotulo, valor, sub }: { rotulo: string; valor: string; sub?: string }) {
  return (
    <div className="rounded-md bg-muted/40 px-3 py-2">
      <div className="text-[11px] text-muted-foreground">{rotulo}</div>
      <div className="text-lg font-semibold tabular-nums">{valor}</div>
      {sub ? <div className="text-[11px] text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function Legenda({ cor, texto }: { cor: string; texto: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="size-2.5 rounded-sm" style={{ backgroundColor: cor }} />
      {texto}
    </span>
  );
}

/**
 * Mês da categoria, data a data: onde estou vendendo barato (calendário), quanto fica na mesa e o que fazer
 * (a mesma ação da fila das Prioridades).
 */
export function MesaMes({
  payload,
  category,
  datas,
  onAbrirPrioridades,
}: {
  payload: PacePayload;
  category: string;
  /** Próximas datas do mês (situação atual). */
  datas: string[];
  onAbrirPrioridades?: ((category: string, range: Range) => void) | undefined;
}) {
  const { model, decide, moeda, carregando } = useDecisorPadrao(payload);
  const de = datas[0];
  const ate = datas[datas.length - 1];
  const mes = useMemo(() => {
    if (!de || !ate) return null;
    const linhas = priorityRows(
      model,
      payload.hoje,
      { from: de, to: ate, category, minLead: 0, maxLead: 9999 },
      DEFAULT_CRIT,
    );
    return mesDecisao({ linhas, decide });
  }, [model, payload.hoje, de, ate, category, decide]);
  if (!mes || !mes.dias.length) return null;
  const vazias = new Date(`${mes.dias[0]!.date}T12:00:00`).getDay();
  const blocos = [...mes.blocos].sort(
    (a, b) => b.mesa - a.mesa || (a.de < b.de ? -1 : a.de > b.de ? 1 : 0),
  );

  return (
    <div className="mb-4 space-y-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Resumo
          rotulo="Mês inteiro hoje"
          valor={pct(mes.atual)}
          sub={`esperado nesta altura: ${pct(mes.esperada)}`}
        />
        <Resumo
          rotulo="Datas vendendo rápido"
          valor={`${mes.rapidos} de ${mes.dias.length}`}
          sub="ocupação acima do esperado (régua da fila)"
        />
        <Resumo
          rotulo="Na mesa se o preço não subir"
          valor={mes.mesaTotal > 0 ? `~${dinheiro(mes.mesaTotal, moeda)}` : dinheiro(0, moeda)}
          sub={
            mes.mesaTotal > 0
              ? "onde a fila manda subir: carros acima do esperado × aumento"
              : "a fila não manda subir nenhuma data"
          }
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section aria-label="Calendário do mês">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">Onde estou vendendo barato</h3>
            <span className="text-[11px] text-muted-foreground">
              cor: ocupação na régua da fila · número: p.p. contra o esperado
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {SEMANA.map((s) => (
              <div key={s} className="pb-0.5 text-center text-[10px] text-muted-foreground">
                {s}
              </div>
            ))}
            {Array.from({ length: vazias }).map((_, i) => (
              <div key={`v${i}`} />
            ))}
            {mes.dias.map((d) => (
              <Tooltip key={d.date}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onAbrirPrioridades?.(category, { from: d.date, to: d.date })}
                    style={fundo(d)}
                    className={`flex aspect-square min-h-10 flex-col justify-between rounded-md border p-1 text-left tabular-nums transition-[filter] hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${d.ritmo == null ? "border-dashed border-border text-muted-foreground" : d.ritmo === "normal" ? "border-border bg-muted/30" : ""}`}
                  >
                    <span className="text-[10px] leading-none text-muted-foreground">
                      {Number(d.date.slice(8, 10))}
                    </span>
                    <span className="self-end text-xs font-semibold leading-none">{pp(d.gap)}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent className="space-y-0.5 text-xs">
                  <p className="font-medium">
                    {ddmm(d.date)} · D-{d.lead} · {d.ritmo ? RITMO_TXT[d.ritmo] : "sem referência"}
                  </p>
                  <p>
                    Vendido {pct(d.atual)} · esperado {pct(d.esperada)} · {d.vagos} carros livres
                  </p>
                  {d.tarifa != null ? <p>Tarifa {dinheiro(d.tarifa, moeda)}</p> : null}
                  {d.mesa ? <p>Na mesa: ~{dinheiro(d.mesa, moeda)}</p> : null}
                  {d.decisao ? (
                    <p>Fila: {etiquetaAcao(agruparBlocos([d.decisao])[0]!, moeda).texto}</p>
                  ) : null}
                </TooltipContent>
              </Tooltip>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <Legenda cor={COR_RAPIDO(0.55)} texto="vendendo rápido" />
            <Legenda cor="var(--muted)" texto="no ritmo" />
            <Legenda cor={COR_DEVAGAR(0.55)} texto="devagar" />
            <span>cor mais forte = desvio maior</span>
          </div>
        </section>

        <section aria-label="O que fazer">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">O que fazer</h3>
            <span className="text-[11px] text-muted-foreground">
              mesma decisão da fila das Prioridades
            </span>
          </div>
          {carregando ? (
            <div className="space-y-1.5" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-md bg-muted/40" />
              ))}
            </div>
          ) : !blocos.length ? (
            <p className="rounded-md bg-muted/30 p-3 text-xs text-muted-foreground">
              A fila não tem decisão para estas datas (sem tarifa ou sem referência de ocupação).
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
              {blocos.map((b) => {
                const et = etiquetaAcao(b, moeda);
                const Icone = ICONE[et.icone];
                const m = motivo(b.itens[0]!);
                return (
                  <li key={b.key}>
                    <button
                      type="button"
                      disabled={!onAbrirPrioridades}
                      onClick={() => onAbrirPrioridades?.(category, { from: b.de, to: b.ate })}
                      className="group flex w-full items-start gap-3 px-3 py-2.5 text-left text-xs transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none disabled:cursor-default"
                    >
                      <span
                        aria-hidden
                        className="mt-1 size-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            b.ritmo === "rapido"
                              ? COR_RAPIDO(1)
                              : b.ritmo === "devagar"
                                ? COR_DEVAGAR(1)
                                : "var(--muted-foreground)",
                        }}
                      />
                      <span className="min-w-0 flex-1 space-y-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-semibold tabular-nums">
                            {b.de === b.ate ? ddmm(b.de) : `${ddmm(b.de)} – ${ddmm(b.ate)}`}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-medium ${et.cor}`}
                          >
                            <Icone className="size-3" />
                            {et.texto}
                          </span>
                        </span>
                        {m ? <span className="block text-muted-foreground">{m}</span> : null}
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        {b.mesa > 0 ? (
                          <>
                            <span className="block font-semibold">~{dinheiro(b.mesa, moeda)}</span>
                            <span className="block text-[10px] text-muted-foreground">na mesa</span>
                          </>
                        ) : (
                          <span className="block text-muted-foreground">
                            {b.dias} {b.dias === 1 ? "data" : "datas"}
                          </span>
                        )}
                      </span>
                      {onAbrirPrioridades ? (
                        <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
