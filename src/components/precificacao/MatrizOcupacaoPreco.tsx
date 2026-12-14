import { Ajuda } from "@/components/precificacao/Ajuda";
import type { CelulaMatriz } from "@/lib/decisao";
import { MARKET_BUCKETS, OCC_BUCKETS } from "@/lib/prioridades";

type OccBucket = CelulaMatriz["occ"];
type MarketBucket = CelulaMatriz["market"];
export type CelulaSel = Pick<CelulaMatriz, "occ" | "market">;

const OCC_LABEL: Record<OccBucket, string> = {
  abaixo: "Vazio",
  neutro: "No ritmo",
  acima: "Cheio",
};
const MERC_LABEL: Record<MarketBucket, string> = {
  acima: "Caro",
  alinhado: "Na média",
  abaixo: "Barato",
  "sem-dados": "Sem cotação",
};
export const celulaTxt = (c: CelulaSel) =>
  `${OCC_LABEL[c.occ]} e ${MERC_LABEL[c.market].toLowerCase()}`;

const CELL_TONE: Record<OccBucket, Record<MarketBucket, string>> = {
  abaixo: {
    acima: "bg-destructive/20 border-destructive/50",
    alinhado: "bg-warning/15 border-warning/50",
    abaixo: "bg-warning/15 border-warning/50",
    "sem-dados": "bg-muted border-border",
  },
  neutro: {
    acima: "bg-card border-border",
    alinhado: "bg-card border-border",
    abaixo: "bg-card border-border",
    "sem-dados": "bg-card border-border",
  },
  acima: {
    acima: "bg-success/10 border-success/40",
    alinhado: "bg-success/10 border-success/40",
    abaixo: "bg-info/20 border-info/50",
    "sem-dados": "bg-muted border-border",
  },
};

/** Matriz ocupação × preço com os sinais da fila, usada como filtro da tabela de categorias. */
export function MatrizOcupacaoPreco({
  cells,
  sel,
  onSel,
}: {
  cells: CelulaMatriz[];
  sel: CelulaSel | null;
  onSel: (c: CelulaSel | null) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        Datas por situação: clique para filtrar
        <Ajuda titulo="Ocupação × preço">
          <p>
            Cada número é a quantidade de datas × categorias na combinação, com os sinais que a fila
            usou: <b>ocupação</b> contra a esperada (±5 p.p. ou ±1 carro) e <b>nossa tarifa</b>{" "}
            contra a mediana do mercado (±5%).
          </p>
          <p>
            A mesma situação pode ter ações diferentes: a fila também pesa o histórico, a vizinhança
            e a época. Usa todos os concorrentes e deixa de fora as datas sem ocupação esperada.
          </p>
        </Ajuda>
      </div>
      <div className="grid grid-cols-[4.5rem_repeat(4,minmax(0,1fr))] gap-1 text-xs">
        <div />
        {MARKET_BUCKETS.map((m) => (
          <div key={m} className="truncate text-center text-muted-foreground" title={MERC_LABEL[m]}>
            {MERC_LABEL[m]}
          </div>
        ))}
        {OCC_BUCKETS.map((o) => (
          <div key={o} className="contents">
            <div className="flex items-center text-muted-foreground">{OCC_LABEL[o]}</div>
            {MARKET_BUCKETS.map((m) => {
              const n = cells.find((c) => c.occ === o && c.market === m)?.count ?? 0;
              const ativo = sel?.occ === o && sel.market === m;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={!n}
                  aria-pressed={ativo}
                  aria-label={`${celulaTxt({ occ: o, market: m })}: ${n} datas`}
                  onClick={() => onSel(ativo ? null : { occ: o, market: m })}
                  className={`h-8 rounded border text-sm font-semibold tabular-nums enabled:hover:ring-1 enabled:hover:ring-foreground/50 ${CELL_TONE[o][m]} ${ativo ? "ring-2 ring-foreground" : ""} ${n ? "" : "opacity-40"}`}
                >
                  {n}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
