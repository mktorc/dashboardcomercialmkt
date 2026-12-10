import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Ajuda } from "@/components/precificacao/Ajuda";
import { useOurRates } from "@/lib/competitive-data";
import {
  PATIO_PADRAO,
  analisarPatio,
  padroesPatio,
  totalPatio,
  type DataPatio,
} from "@/lib/dinheiro-patio";
import type { PacePayload } from "@/lib/occupancy-pace";
import { dataBR, usd } from "@/lib/pricing-format";
import type { Range } from "@/lib/pricing-range";

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const faixa = (min: number, max: number) =>
  Math.round(min) === Math.round(max) ? usd(min) : `${usd(min)} a ${usd(max).replace("US$ ", "")}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const PAGINA = 30;

/** Datas que fecharam com carro parado e diária acima do normal do mês (o outro lado da Dinheiro na mesa). */
export function DinheiroPatio({
  payload,
  onAbrirPrioridades,
}: {
  payload: PacePayload;
  onAbrirPrioridades?: ((category: string, range: Range) => void) | undefined;
}) {
  const datas = useMemo(() => analisarPatio(payload), [payload]);
  const total = useMemo(() => totalPatio(datas), [datas]);
  const padroes = useMemo(() => padroesPatio(datas), [datas]);
  const rates = useOurRates();
  const [limite, setLimite] = useState(PAGINA);

  // Próximos 6 meses: o padrão do passado vale para eles; a tarifa de hoje diz se o erro está se repetindo.
  const hoje = payload.hoje;
  const proximos = Array.from(
    { length: 6 },
    (_, i) => ((Number(hoje.slice(5, 7)) - 1 + i) % 12) + 1,
  );
  const alertas = padroes
    .filter((p) => proximos.includes(p.mes))
    .map((p) => {
      const futuras = (rates.data ?? []).filter(
        (r) =>
          r.category === p.category &&
          r.pickupDate >= hoje &&
          Number(r.pickupDate.slice(5, 7)) === p.mes,
      );
      const tarifa = futuras.length
        ? futuras.reduce((a, r) => a + r.dailyRate, 0) / futuras.length
        : null;
      const datasFut = futuras.map((r) => r.pickupDate).sort();
      return {
        ...p,
        tarifa,
        acima: tarifa != null ? tarifa / p.diariaNormal - 1 : null,
        de: datasFut[0] ?? null,
        ate: datasFut.at(-1) ?? null,
      };
    })
    .sort((a, b) => proximos.indexOf(a.mes) - proximos.indexOf(b.mes));

  return (
    <div className="space-y-4">
      <Card className="space-y-1 p-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-sm text-muted-foreground">
            Carro parado com preço alto desde 2024
          </span>
          <span className="text-2xl font-semibold tabular-nums">
            {total.datas ? faixa(total.min, total.max) : "—"}
          </span>
          <span className="text-sm text-muted-foreground">em {total.datas} datas</span>
          <AjudaPatio />
        </div>
        <p className="text-xs text-muted-foreground">
          Datas que fecharam vazias com a diária acima do normal do mês. Regras no “?”.
        </p>
      </Card>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Onde pode se repetir</h2>
        <p className="text-xs text-muted-foreground">
          Meses com esse erro em 2 anos ou mais. Vermelho: a tarifa de hoje está 5%+ acima do
          normal.
        </p>
        {alertas.length === 0 ? (
          <Card className="p-4 text-sm text-muted-foreground">
            Nenhum padrão repetido nos próximos 6 meses.
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {alertas.map((a) => {
              const repetindo = a.acima != null && a.acima >= PATIO_PADRAO.precoAcima;
              return (
                <Card
                  key={`${a.category}|${a.mes}`}
                  className={`space-y-2 border-2 p-4 text-sm ${repetindo ? "border-red-500/70" : "border-border"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold">
                      {a.category} · {MESES[a.mes - 1]}
                    </h3>
                    {onAbrirPrioridades && a.de && a.ate ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onAbrirPrioridades(a.category, { from: a.de!, to: a.ate! })}
                      >
                        Ver na Prioridades
                      </Button>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Ficou parado em {a.anos.join(", ")} · {a.datas} datas
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <Tile rotulo="Perda estimada" valor={faixa(a.perda.min, a.perda.max)} />
                    <Tile rotulo="Diária normal do mês" valor={usd(a.diariaNormal)} />
                    <Tile
                      rotulo="Tarifa de hoje"
                      valor={
                        a.tarifa != null
                          ? `${usd(a.tarifa)} (${a.acima! >= 0 ? "+" : ""}${Math.round(a.acima! * 100)}%)`
                          : rates.isLoading
                            ? "…"
                            : "sem tarifa"
                      }
                      alto={repetindo}
                    />
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Datas com mais carro parado</h2>
        {datas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma data encontrada.</p>
        ) : (
          <>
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
                  {datas.slice(0, limite).map((d: DataPatio) => (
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
                      <td className="font-medium tabular-nums">
                        {faixa(d.perda.min, d.perda.max)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {datas.length > limite ? (
              <Button size="sm" variant="outline" onClick={() => setLimite((n) => n + PAGINA)}>
                Mostrar mais ({datas.length - limite} restantes)
              </Button>
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}

function Tile({ rotulo, valor, alto }: { rotulo: string; valor: string; alto?: boolean }) {
  return (
    <div className="rounded-md bg-muted/40 px-3 py-2">
      <div className="text-[11px] text-muted-foreground">{rotulo}</div>
      <div
        className={`text-sm font-semibold tabular-nums ${alto ? "text-red-600 dark:text-red-400" : ""}`}
      >
        {valor}
      </div>
    </div>
  );
}

function AjudaPatio() {
  return (
    <Ajuda titulo="Como é calculado">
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
        Não prova que o preço causou o pátio vazio (pode ter sido demanda fraca): é um sinal para
        revisar a tarifa desses meses.
      </p>
    </Ajuda>
  );
}
