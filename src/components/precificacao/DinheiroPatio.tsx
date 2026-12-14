import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Ajuda } from "@/components/precificacao/Ajuda";
import { rateKey } from "@/lib/categoria";
import { useOurRates } from "@/lib/competitive-data";
import { fatoresPago } from "@/lib/decisao-pipeline";
import {
  PATIO_PADRAO,
  analisarPatio,
  padroesPatio,
  totalPatio,
  type DataPatio,
  type PadraoPatio,
} from "@/lib/dinheiro-patio";
import type { PacePayload } from "@/lib/occupancy-pace";
import { dataBR, usd } from "@/lib/pricing-format";

const faixa = (min: number, max: number) =>
  Math.round(min) === Math.round(max) ? usd(min) : `${usd(min)} a ${usd(max).replace("US$ ", "")}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const PAGINA = 15;

export type AlertaPatio = PadraoPatio & {
  /** Tarifa média do site para as próximas datas do mês, a diária paga a que ela equivale e quanto esta passa da normal. */
  tarifa: number | null;
  paga: number | null;
  acima: number | null;
  de: string | null;
  ate: string | null;
};

/** Datas que fecharam com carro parado e diária acima do normal do mês, e os meses em que isso já se repetiu. */
export function usePatio(payload: PacePayload) {
  const datas = useMemo(() => analisarPatio(payload), [payload]);
  const rates = useOurRates();
  const hoje = payload.hoje;
  // A diária normal é PAGA; a tarifa do site fica acima dela (descontos, canais). Mesma conversão da fila.
  const fatores = useMemo(() => {
    const m = new Map(
      (rates.data ?? []).map((r) => [rateKey(r.pickupDate, r.category), r.dailyRate]),
    );
    return fatoresPago(payload, hoje, (d, c) => m.get(rateKey(d, c)) ?? null);
  }, [rates.data, payload, hoje]);
  const alertas = useMemo<AlertaPatio[]>(
    () =>
      padroesPatio(datas).map((p) => {
        // Só a próxima ocorrência do mês: a tarifa publicada pode passar de um ano.
        const futuras = (rates.data ?? [])
          .filter(
            (r) =>
              r.category === p.category &&
              r.pickupDate >= hoje &&
              Number(r.pickupDate.slice(5, 7)) === p.mes,
          )
          .sort((x, y) => x.pickupDate.localeCompare(y.pickupDate));
        const xs = futuras.filter(
          (r) => r.pickupDate.slice(0, 4) === futuras[0]!.pickupDate.slice(0, 4),
        );
        const tarifa = xs.length ? xs.reduce((a, r) => a + r.dailyRate, 0) / xs.length : null;
        const paga =
          tarifa != null ? tarifa * (fatores.porCat.get(p.category) ?? fatores.geral ?? 1) : null;
        return {
          ...p,
          tarifa,
          paga,
          acima: paga != null ? paga / p.diariaNormal - 1 : null,
          de: xs[0]?.pickupDate ?? null,
          ate: xs.at(-1)?.pickupDate ?? null,
        };
      }),
    [datas, rates.data, hoje, fatores],
  );
  return { datas, total: useMemo(() => totalPatio(datas), [datas]), alertas };
}

/** Um mês que já ficou com carro parado: a tarifa de hoje contra a normal e as datas em que aconteceu. */
export function DetalhePatio({ a, datas }: { a: AlertaPatio; datas: DataPatio[] }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-3">
        <Tile rotulo="Diária normal do mês" valor={usd(a.diariaNormal)} />
        <Tile
          rotulo="Nossa tarifa hoje"
          valor={
            a.tarifa != null
              ? `${usd(a.tarifa)} ≈ ${usd(a.paga)} pagos (${a.acima! >= 0 ? "+" : ""}${Math.round(a.acima! * 100)}%)`
              : "sem tarifa"
          }
          alto={a.acima != null && a.acima >= PATIO_PADRAO.precoAcima}
        />
        <Tile rotulo="Perda estimada desde 2024" valor={faixa(a.perda.min, a.perda.max)} />
      </div>
      <DatasPatio
        lista={datas.filter(
          (d) => d.category === a.category && Number(d.date.slice(5, 7)) === a.mes,
        )}
      />
    </div>
  );
}

export function DatasPatio({ lista }: { lista: DataPatio[] }) {
  const [limite, setLimite] = useState(PAGINA);
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1 font-normal">Data</th>
              <th className="font-normal">Categoria</th>
              <th className="font-normal">Ocupação final × normal</th>
              <th className="font-normal">Diária paga × normal</th>
              <th className="font-normal">Carros parados</th>
              <th className="font-normal">Perda estimada</th>
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, limite).map((d: DataPatio) => (
              <tr key={`${d.date}|${d.category}`} className="border-t border-border">
                <td className="py-1.5">{dataBR(d.date)}</td>
                <td>{d.category}</td>
                <td className="tabular-nums">
                  {pct(d.occ)} × {pct(d.occNormal)}
                </td>
                <td className="tabular-nums">
                  {usd(d.diaria)} × {usd(d.diariaNormal)}
                </td>
                <td className="tabular-nums">{d.vagos.toFixed(1)}</td>
                <td className="font-medium tabular-nums">{faixa(d.perda.min, d.perda.max)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lista.length > limite ? (
        <Button size="sm" variant="outline" onClick={() => setLimite((n) => n + PAGINA)}>
          Mostrar mais ({lista.length - limite} restantes)
        </Button>
      ) : null}
    </div>
  );
}

function Tile({ rotulo, valor, alto }: { rotulo: string; valor: string; alto?: boolean }) {
  return (
    <div className="rounded-md bg-muted/40 px-3 py-2">
      <div className="text-xs text-muted-foreground">{rotulo}</div>
      <div className={`text-sm font-semibold tabular-nums ${alto ? "text-destructive" : ""}`}>
        {valor}
      </div>
    </div>
  );
}

export function AjudaPatio() {
  return (
    <Ajuda titulo="Carro parado: como é calculado">
      <p>
        Normal do mês = mediana das outras datas da mesma categoria e do mesmo mês (todos os anos
        desde 2024, sem Carnaval, Semana Santa e Corpus Christi): ocupação final e diária média
        paga.
      </p>
      <p>
        Entra a data que fechou {PATIO_PADRAO.ppVazio} p.p. ou mais abaixo da ocupação normal com
        diária {Math.round(PATIO_PADRAO.precoAcima * 100)}% ou mais acima da normal.
      </p>
      <p>
        Perda = (diárias vendidas + carros parados recuperados) × diária normal − o que as diárias
        vendidas renderam. Conservador: metade dos carros parados vendidos; otimista: todos. Só
        entra quando baixar para o normal teria rendido mais.
      </p>
      <p>
        A tarifa de hoje é do site, e o cliente paga em média menos (descontos, canais). Por isso
        ela é convertida em diária paga antes de comparar com a normal, como na fila.
      </p>
      <p>
        Não prova que o preço causou o pátio vazio (pode ter sido demanda fraca): é um sinal para
        revisar a tarifa desses meses.
      </p>
    </Ajuda>
  );
}
