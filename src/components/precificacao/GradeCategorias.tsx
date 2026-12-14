import { useMemo } from "react";
import { Ajuda } from "@/components/precificacao/Ajuda";
import { LEVEL, dataBR } from "@/lib/pricing-format";
import { addDays, dayPace, gapLevel, type GapBands, type PaceModel } from "@/lib/occupancy-pace";

const DIAS = ["D", "S", "T", "Q", "Q", "S", "S"];

/**
 * Todas as categorias lado a lado: uma linha por categoria, uma coluna por data de retirada, cor e número = gap contra a esperada.
 * Mostra de relance qual categoria puxa a ocupação para baixo (a visão "Todas as categorias" soma tudo e esconde isso).
 */
export function GradeCategorias({
  model,
  categorias,
  from,
  to,
  base,
  bands,
  onPick,
}: {
  model: PaceModel;
  categorias: string[];
  from: string;
  to: string;
  base: string;
  bands: GapBands;
  onPick: (category: string, date: string) => void;
}) {
  const datas = useMemo(() => {
    const out: string[] = [];
    for (let d = from; d <= to && out.length < 120; d = addDays(d, 1)) out.push(d);
    return out;
  }, [from, to]);
  const linhas = useMemo(
    () =>
      categorias.map((c) => {
        const cel = datas.map((d) => {
          const r = model.byKey.get(`${d}|${c}`);
          if (!r) return null;
          const p = dayPace(model, [r], d, base);
          return p.gap == null ? null : { gap: p.gap, carros: (p.gap / 100) * p.capacity };
        });
        const gaps = cel.filter((x): x is { gap: number; carros: number } => x != null);
        return {
          c,
          cel,
          media: gaps.length ? gaps.reduce((a, x) => a + x.gap, 0) / gaps.length : null,
          carros: gaps.length ? gaps.reduce((a, x) => a + x.carros, 0) / gaps.length : null,
        };
      }),
    [categorias, datas, model, base],
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="text-sm text-muted-foreground">
          Pontos acima ou abaixo do esperado, por dia de retirada
        </h2>
        <Ajuda titulo="Grade por categoria">
          <p>
            Cada célula é uma data de retirada de uma categoria: o número é o gap (ocupação atual
            menos a esperada, em p.p.) na data-base escolhida. Cores como no calendário.
          </p>
          <p>
            A coluna “Média” resume o período e os carros por dia que faltam (ou sobram). Clique
            numa célula para abrir a data já filtrada naquela categoria.
          </p>
        </Ajuda>
      </div>
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-0.5 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-card" />
              <th className="px-1 text-left font-normal text-muted-foreground">Média</th>
              {datas.map((d) => (
                <th key={d} className="w-7 font-normal text-muted-foreground">
                  <div>{DIAS[new Date(`${d}T12:00:00Z`).getUTCDay()]}</div>
                  <div className={d.slice(8) === "01" ? "font-semibold text-foreground" : ""}>
                    {d.slice(8) === "01" ? dataBR(d).slice(0, 5) : d.slice(8)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas
              .filter((l) => l.cel.some((x) => x != null))
              .map((l) => (
                <tr key={l.c}>
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-card pr-2 text-xs">
                    {l.c}
                  </td>
                  <td
                    className={`whitespace-nowrap rounded px-1.5 text-xs font-medium tabular-nums ${l.media != null ? LEVEL[gapLevel(l.media, bands)].text : "text-muted-foreground"}`}
                  >
                    {l.media == null
                      ? "—"
                      : `${l.media > 0 ? "+" : ""}${l.media.toFixed(0)} p.p.${l.carros != null && Math.round(l.carros) !== 0 ? ` · ${l.carros > 0 ? "+" : "−"}${Math.abs(Math.round(l.carros))} carros/dia` : ""}`}
                  </td>
                  {l.cel.map((x, i) =>
                    x == null ? (
                      <td key={datas[i]} className="h-7 w-7 rounded bg-muted/30" />
                    ) : (
                      <td key={datas[i]} className="p-0">
                        <button
                          type="button"
                          onClick={() => onPick(l.c, datas[i]!)}
                          title={`${l.c} · ${dataBR(datas[i]!)} · gap ${x.gap > 0 ? "+" : ""}${x.gap.toFixed(0)} p.p.`}
                          className={`h-7 w-7 rounded border tabular-nums hover:ring-2 hover:ring-foreground/40 ${LEVEL[gapLevel(x.gap, bands)].card}`}
                        >
                          {Math.abs(x.gap) < 0.5 ? "0" : Math.round(x.gap)}
                        </button>
                      </td>
                    ),
                  )}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {datas.length >= 120 ? (
        <p className="text-xs text-muted-foreground">
          Mostrando as primeiras 120 datas do período.
        </p>
      ) : null}
    </div>
  );
}
