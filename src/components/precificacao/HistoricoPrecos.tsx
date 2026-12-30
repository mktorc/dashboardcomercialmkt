import { nomesHq, unirCategoria } from "@/lib/categoria";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { supabase as typedClient } from "@/integrations/supabase/client";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Ajuda } from "@/components/precificacao/Ajuda";
import { COLETAS_VALIDAS } from "@/lib/competitive-data";
import { fetchAll } from "@/lib/fetch-all";
import {
  nomeConcorrente,
  overrideCategory,
  type Equivalence,
  type Snapshot,
} from "@/lib/competitiveness";
import { NOS, serieHistorico, type LeituraNossa } from "@/lib/historico-precos";
import { addMonths, monthEnd, monthStart } from "@/lib/pricing-range";

// competitor_price_snapshots e our_rate_snapshots ainda não estão nos tipos gerados.
const supabase = typedClient as unknown as SupabaseClient;

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesTxt = (iso: string) => `${MESES[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
const diaTxt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const usd = (v: number) => `US$ ${Math.round(v)}`;

type Bruta = {
  source_category: string | null;
  normalized_category: string | null;
  collected_at: string;
  pickup_at: string;
  return_at: string;
  daily_price: number | null;
  total_price: number | null;
  currency: string;
  available: boolean | null;
  equivalence: Equivalence;
  equivalence_notes: string | null;
  competitors: { name: string } | null;
};

/** Cotações de uma categoria com retirada num mês (todas as coletas) e a nossa tarifa no mesmo recorte. */
function useHistorico(categoria: string, mes: string) {
  return useQuery({
    queryKey: ["historico-precos", categoria, mes],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const ate = monthEnd(mes);
      const c = await fetchAll((a, b) =>
        supabase
          .from("competitor_price_snapshots")
          .select(
            "source_category,normalized_category,collected_at,pickup_at,return_at,daily_price,total_price,currency,available,equivalence,equivalence_notes,competitors(name)",
          )
          .in("normalized_category", nomesHq(categoria))
          .gte("pickup_at", mes)
          .lte("pickup_at", `${ate}T23:59:59`)
          .order("id")
          .range(a, b),
      );
      if (c.error) throw c.error;
      const rows: Snapshot[] = (c.data as unknown as Bruta[])
        .filter((r) => COLETAS_VALIDAS.test(r.competitors?.name ?? ""))
        .map((r) => {
          const nome = nomeConcorrente(r.competitors?.name ?? "—");
          return {
            competitor: nome,
            category: unirCategoria(
              overrideCategory(nome, r.source_category, r.normalized_category),
            ),
            sourceCategory: r.source_category,
            location: "",
            collectedAt: r.collected_at,
            pickupAt: r.pickup_at,
            returnAt: r.return_at,
            totalPrice: r.total_price == null ? null : Number(r.total_price),
            dailyPrice: r.daily_price == null ? null : Number(r.daily_price),
            currency: r.currency,
            available: r.available,
            equivalence: r.equivalence,
            notes: r.equivalence_notes,
          };
        });
      const n = await fetchAll((a, b) =>
        supabase
          .from("our_rate_snapshots")
          .select("pickup_date,collected_at,daily_rate,source")
          .in("category", nomesHq(categoria))
          .gte("pickup_date", mes)
          .lte("pickup_date", ate)
          .order("id")
          .range(a, b),
      );
      if (n.error) throw n.error;
      const nossas: LeituraNossa[] = (
        n.data as {
          pickup_date: string;
          collected_at: string;
          daily_rate: number;
          source: string;
        }[]
      ).map((x) => ({
        pickupDate: x.pickup_date,
        collectedAt: x.collected_at,
        rate: Number(x.daily_rate),
        source: x.source,
      }));
      return { rows, nossas };
    },
  });
}

/** Linha do tempo do preço de cada concorrente (e o nosso) para retiradas de um mês: quem subiu, quem baixou. */
export function HistoricoPrecos({
  categorias,
  categoriaInicial,
  mesInicial,
  moeda,
  colorOf,
}: {
  categorias: string[];
  categoriaInicial: string | null;
  mesInicial: string;
  moeda: string;
  colorOf: (competitor: string) => string;
}) {
  const [cat, setCat] = useState(categoriaInicial ?? categorias[0] ?? "");
  const [mes, setMes] = useState(monthStart(mesInicial));
  const meses = useMemo(
    () => Array.from({ length: 6 }, (_, i) => addMonths(monthStart(mesInicial), i)),
    [mesInicial],
  );
  const q = useHistorico(cat, mes);
  const serie = useMemo(
    () => (q.data ? serieHistorico(q.data.rows, q.data.nossas, { categoria: cat, moeda }) : null),
    [q.data, cat, moeda],
  );
  const nomes = serie
    ? [...serie.series.keys()].sort((a, b) => (a === NOS ? -1 : b === NOS ? 1 : a.localeCompare(b)))
    : [];
  const dados = serie
    ? serie.dias.map((d) => {
        const p: Record<string, number | string> = { dia: d };
        for (const n of nomes) {
          const v = serie.series.get(n)!.get(d);
          if (v != null) p[n] = Math.round(v);
        }
        return p;
      })
    : [];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">Histórico de preços</h3>
          <Ajuda titulo="Como ler o histórico">
            <p>
              Cada ponto é um dia de coleta: a diária de cada locadora para retiradas no mês
              escolhido (o modelo mais barato da categoria, como no mercado). Cada dia de coleta
              cota datas de retirada diferentes, então o ponto é a mediana delas e a linha oscila
              com o dia da semana: olhe a tendência, não um ponto solto.
            </p>
            <p>
              “Nós” é a nossa tarifa no mesmo recorte (cotação do nosso site). A coleta começou em
              09/11/2026.
            </p>
          </Ajuda>
        </div>
        <div className="flex flex-wrap gap-2">
          {categorias.length > 1 ? (
            <Select value={cat} onValueChange={setCat}>
              <SelectTrigger className="w-48" aria-label="Categoria do histórico">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {categorias.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Select value={mes} onValueChange={setMes}>
            <SelectTrigger className="w-48" aria-label="Mês de retirada">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {meses.map((m) => (
                <SelectItem key={m} value={m}>
                  retiradas em {mesTxt(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {q.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : q.error ? (
        <p className="text-sm text-destructive">Não foi possível carregar o histórico.</p>
      ) : !dados.length ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma cotação de {cat} com retirada em {mesTxt(mes)}.
        </p>
      ) : (
        <>
          <div className="h-64 w-full">
            <ResponsiveContainer>
              <LineChart data={dados} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="dia" tickFormatter={diaTxt} tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: number) => `$${v}`}
                  domain={["auto", "auto"]}
                />
                <ChartTooltip
                  contentStyle={{ fontSize: 12 }}
                  labelFormatter={(d: string) => `Coleta de ${diaTxt(d)}`}
                  formatter={(v: number, n: string) => [usd(v), n]}
                />
                {nomes.map((n) => (
                  <Line
                    key={n}
                    isAnimationActive={false}
                    type="monotone"
                    dataKey={n}
                    connectNulls
                    stroke={n === NOS ? "var(--foreground)" : colorOf(n)}
                    strokeWidth={n === NOS ? 3 : 1.5}
                    dot={{ r: n === NOS ? 3 : 2 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {nomes.map((n) => (
              <span key={n} className="flex items-center gap-1">
                <span
                  className="inline-block h-0.5 w-4"
                  style={{ background: n === NOS ? "var(--foreground)" : colorOf(n) }}
                />
                {n}
              </span>
            ))}
          </div>
          {serie && serie.variacao.length ? (
            <div className="space-y-1 text-sm">
              <p className="text-xs text-muted-foreground">
                Quem mexeu no preço (mediana da primeira semana de coleta contra a da última):
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {serie.variacao.map((v) => (
                  <span key={v.nome} className="tabular-nums">
                    <b>{v.nome}</b>{" "}
                    <span
                      className={
                        Math.abs(v.pct) < 3
                          ? "text-muted-foreground"
                          : v.pct > 0
                            ? "text-destructive"
                            : "text-success"
                      }
                    >
                      {v.pct > 0 ? "+" : ""}
                      {v.pct.toFixed(0)}%
                    </span>{" "}
                    <span className="text-xs text-muted-foreground">
                      ({usd(v.antes)} → {usd(v.depois)})
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Menos de 2 semanas de coleta neste recorte: ainda não dá para dizer quem mexeu no
              preço.
            </p>
          )}
        </>
      )}
    </section>
  );
}
