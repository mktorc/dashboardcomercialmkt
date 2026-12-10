import { useState } from "react";
import { Ajuda } from "@/components/precificacao/Ajuda";
import { Card } from "@/components/ui/card";
import { GRUPO_TXT, type CelulaMatriz, type Decisao } from "@/lib/decisao";
import { contarAcoes, decisoesDaCelula } from "@/lib/decisao-apoio";
import { MARKET_BUCKETS, MARKET_LABEL, OCC_BUCKETS } from "@/lib/prioridades";

type OccBucket = CelulaMatriz["occ"];
type MarketBucket = CelulaMatriz["market"];

const OCC_LABEL: Record<OccBucket, string> = {
  abaixo: "Abaixo do esperado",
  neutro: "Dentro do esperado",
  acima: "Acima do esperado",
};

const CELL_TONE: Record<OccBucket, Record<MarketBucket, string>> = {
  abaixo: {
    acima: "bg-red-500/20 border-red-500/50",
    alinhado: "bg-orange-400/15 border-orange-400/50",
    abaixo: "bg-orange-400/15 border-orange-400/50",
    "sem-dados": "bg-muted border-border",
  },
  neutro: {
    acima: "bg-card border-border",
    alinhado: "bg-card border-border",
    abaixo: "bg-card border-border",
    "sem-dados": "bg-card border-border",
  },
  acima: {
    acima: "bg-emerald-500/10 border-emerald-500/40",
    alinhado: "bg-emerald-500/10 border-emerald-500/40",
    abaixo: "bg-sky-500/20 border-sky-500/50",
    "sem-dados": "bg-muted border-border",
  },
};

function AjudaMatriz() {
  return (
    <Ajuda titulo="Ocupação × preço">
      <p>
        Cruza os dois sinais que a fila das Prioridades usou em cada data × categoria do período: a{" "}
        <b>ocupação</b> contra o esperado (linhas; ±5 p.p. ou ±1 carro) e a <b>nossa tarifa</b>{" "}
        contra a mediana do mercado (colunas; ±5%). Cada número é a quantidade de datas × categorias
        naquela combinação.
      </p>
      <p>
        Clique numa célula para ver o que a fila manda fazer nessas datas. A matriz não tira
        conclusão própria: a ação também pesa o nosso histórico de preço, a vizinhança e a demanda,
        por isso a mesma célula pode ter ações diferentes.
      </p>
      <p>
        Usa todos os concorrentes, como a fila (o filtro de concorrente desta aba não muda a
        matriz). Datas sem esperada de ocupação ficam de fora.
      </p>
    </Ajuda>
  );
}

/** Matriz ocupação × preço com os sinais da fila: clique numa célula para ver o que a fila manda nessas datas. */
export function MatrizOcupacaoPreco({
  mx,
  ds,
  onAbrirPrioridades,
}: {
  mx: { cells: CelulaMatriz[]; semBenchmark: number };
  /** As decisões contadas na matriz. */
  ds: Decisao[];
  onAbrirPrioridades?: (() => void) | undefined;
}) {
  const [pick, setPick] = useState<{ occ: OccBucket; market: MarketBucket } | null>(null);
  const cell = (o: OccBucket, m: MarketBucket) =>
    mx.cells.find((c) => c.occ === o && c.market === m)!;
  const cur = pick ?? mx.cells.filter((c) => c.count).sort((a, b) => b.count - a.count)[0] ?? null;
  const doCel = cur ? decisoesDaCelula(ds, cur) : [];
  const acoes = contarAcoes(doCel);
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold">Ocupação × preço</h2>
        <AjudaMatriz />
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[420px] grid-cols-[110px_repeat(4,1fr)] gap-1.5 text-xs">
          <div />
          {MARKET_BUCKETS.map((m) => (
            <div key={m} className="px-1 text-center text-muted-foreground">
              {MARKET_LABEL[m]}
            </div>
          ))}
          {OCC_BUCKETS.map((o) => (
            <div key={o} className="contents">
              <div className="flex items-center text-muted-foreground">{OCC_LABEL[o]}</div>
              {MARKET_BUCKETS.map((m) => {
                const c = cell(o, m);
                const active = cur?.occ === o && cur.market === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPick({ occ: o, market: m })}
                    className={`rounded border p-2 text-center ${CELL_TONE[o][m]} ${active ? "ring-2 ring-foreground" : ""} ${c.count ? "" : "opacity-50"}`}
                  >
                    <div className="text-xl font-semibold tabular-nums">{c.count}</div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {cur && doCel.length ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-border p-3 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {OCC_LABEL[cur.occ]} · {MARKET_LABEL[cur.market].toLowerCase()}: a fila manda{" "}
              {acoes.map((x) => `${GRUPO_TXT[x.g]} em ${x.n}`).join(", ")}{" "}
              <span className="font-normal text-muted-foreground">
                ({doCel.length} {doCel.length === 1 ? "data" : "datas"})
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              Quando a mesma célula tem ações diferentes, é o histórico de preço, a vizinhança ou a
              época que separa; o motivo de cada data está no detalhe das Prioridades.
            </p>
          </div>
          {onAbrirPrioridades ? (
            <button
              type="button"
              className="text-xs font-medium text-primary hover:underline"
              onClick={onAbrirPrioridades}
            >
              Ver nas Prioridades →
            </button>
          ) : null}
        </div>
      ) : cur ? (
        <p className="text-sm text-muted-foreground">Nenhuma data nesta combinação.</p>
      ) : (
        <p className="text-sm text-muted-foreground">Sem datas com benchmark neste recorte.</p>
      )}
      {mx.semBenchmark ? (
        <p className="text-xs text-muted-foreground">
          {mx.semBenchmark} data×categoria sem sinal de ocupação não entram na matriz.
        </p>
      ) : null}
    </Card>
  );
}
