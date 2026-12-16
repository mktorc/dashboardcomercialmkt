import { useState } from "react";

export type Serie = { chave: string; rotulo: string; cor: string };

/** Legenda que liga e desliga as séries do gráfico (sempre fica pelo menos uma). */
export function useSeries(series: Serie[]) {
  const [ocultas, setOcultas] = useState<string[]>([]);
  const alternar = (k: string) =>
    setOcultas((o) =>
      o.includes(k) ? o.filter((x) => x !== k) : o.length + 1 < series.length ? [...o, k] : o,
    );
  return { oculta: (k: string) => ocultas.includes(k), ocultas, alternar };
}
