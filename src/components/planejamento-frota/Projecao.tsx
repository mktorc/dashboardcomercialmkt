import { useMemo, useState } from "react";
import { Minus, Plus, Undo2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/dashboard/Segmented";
import { Titulo } from "@/components/dashboard/painel";
import { axis, tooltipStyle, usdAxis } from "@/components/dashboard/chart-theme";
import { cn } from "@/lib/utils";
import {
  ANO_PLANO,
  ANOS,
  CENARIOS,
  chave,
  faturamentoComFrota,
  lerMes,
  type Cenario,
} from "@/lib/planejamento-frota";
import {
  COR_CENARIO,
  MESES,
  MESES_LONGOS,
  NOMES,
  num,
  usd,
  usdCurto,
  usdSinal,
  tom,
  type Calculo,
} from "./comum";
import { Recolher } from "./pecas";

const COR_ANO: Record<number, string> = {
  2024: tom(38),
  2025: tom(68),
  2026: "var(--brand-vivid)",
};

const EXPLICA: Record<Cenario, string> = {
  pior: "cada mês igual ao pior dos últimos 3 anos",
  ultimo: "cada mês igual ao do ano mais recente",
  melhor: "cada mês igual ao melhor dos últimos 3 anos",
};
const AJUDA =
  "Para cada categoria e mês: carros × quanto um carro faturou naquele mês no ano de referência (diária média × dias alugados). " +
  "Pior e melhor são escolhidos mês a mês entre 2024, 2025 e 2026. Carro a mais rende só nos dias em que a categoria lotou, " +
  "a não ser que você escolha “Igual à média da frota”.";

/** Faturamento de 2027 por categoria com a frota que o usuário escolher (padrão: a de hoje). */
export function Projecao({
  rack,
  criacao,
  total,
  erro,
}: {
  rack: Calculo;
  criacao: Calculo | null;
  total: Calculo | null;
  erro: boolean;
}) {
  const [data, setData] = useState<"retirada" | "criacao">("retirada");
  const [valor, setValor] = useState<"total" | "rack">("total");
  const [cen, setCen] = useState<Cenario>("ultimo");
  const [linear, setLinear] = useState(false);
  const [carros, setCarros] = useState<Record<string, number[]>>({});
  const calc = data === "criacao" ? criacao : valor === "total" ? total : rack;

  const hoje = (cat: string) => rack.frota.get(cat) ?? 0;
  const frotaDe = (cat: string): number[] => carros[cat] ?? Array(12).fill(hoje(cat));
  const mudar = (cat: string, v: number, i?: number) =>
    setCarros((s) => ({
      ...s,
      [cat]: frotaDe(cat).map((x, j) => (i == null || j === i ? Math.max(0, Math.round(v)) : x)),
    }));

  const linhas = useMemo(
    () =>
      (calc?.cats ?? []).map((cat) => {
        const args = [calc!.h, cat, calc!.refs.get(cat)!, calc!.frota.get(cat) ?? 0] as const;
        const com = faturamentoComFrota(...args, frotaDe(cat), linear);
        const base = faturamentoComFrota(...args, Array(12).fill(hoje(cat)), linear);
        const soma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
        return {
          cat,
          com,
          ano: (c: Cenario) => soma(com[c]),
          dif: (c: Cenario) => soma(com[c]) - soma(base[c]),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calc, carros, linear],
  );

  if (!calc)
    return erro ? (
      <p className="rounded-xl border border-destructive/40 p-4 text-sm text-destructive">
        Não deu para carregar as reservas do HQ. Recarregue a página.
      </p>
    ) : (
      <Skeleton role="status" aria-label="Carregando reservas" className="h-96 rounded-xl" />
    );

  const totalAno = (c: Cenario) => linhas.reduce((s, l) => s + l.ano(c), 0);
  const difAno = (c: Cenario) => linhas.reduce((s, l) => s + l.dif(c), 0);
  const mes = (c: Cenario, i: number) => linhas.reduce((s, l) => s + l.com[c][i]!, 0);
  const mudou = Object.keys(carros).length > 0;
  const dados = MESES.map((m, i) => ({ m, v: mes(cen, i) }));

  return (
    <div className="space-y-14">
      {/* 1. A resposta */}
      <section aria-label={`Faturamento previsto em ${ANO_PLANO}`}>
        <Titulo ajuda={AJUDA}>Quanto vamos faturar em {ANO_PLANO}</Titulo>
        <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Contar pela data de</span>
            <Segmented
              label="Data"
              value={data}
              onChange={setData}
              options={[
                { value: "retirada", label: "Retirada" },
                { value: "criacao", label: "Criação da reserva" },
              ]}
            />
          </span>
          {data === "retirada" ? (
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Valor</span>
              <Segmented
                label="Valor"
                value={valor}
                onChange={setValor}
                options={[
                  { value: "total", label: "Total price" },
                  { value: "rack", label: "Rack rate" },
                ]}
              />
            </span>
          ) : (
            <span className="text-muted-foreground">Valor: rack rate</span>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          {CENARIOS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={cen === c}
              onClick={() => setCen(c)}
              className={cn(
                "rounded-2xl border p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                cen === c
                  ? "border-[var(--brand-vivid)] bg-secondary/60"
                  : "border-border hover:bg-secondary/30",
              )}
            >
              <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                <span
                  aria-hidden
                  className="size-2.5 rounded-full"
                  style={{ background: COR_CENARIO[c] }}
                />
                {NOMES[c]}
              </span>
              <span className="mt-2 block text-3xl font-bold tabular-nums text-foreground">
                {usdCurto(totalAno(c))}
              </span>
              {mudou ? (
                <span className="block text-sm font-medium tabular-nums text-foreground/80">
                  {usdSinal(difAno(c))} com a frota simulada
                </span>
              ) : null}
              <span className="mt-1 block text-xs text-muted-foreground">{EXPLICA[c]}</span>
            </button>
          ))}
        </div>

        <h3 className="mb-2 mt-8 text-sm font-medium text-foreground">
          Mês a mês · {NOMES[cen].toLowerCase()}
        </h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dados} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="m" {...axis} tickLine={false} axisLine={false} />
              <YAxis
                {...axis}
                tickLine={false}
                axisLine={false}
                width={56}
                tickFormatter={usdAxis}
              />
              <Tooltip
                cursor={{ fill: "var(--secondary)", opacity: 0.4 }}
                contentStyle={tooltipStyle}
                itemStyle={{ color: "var(--popover-foreground)" }}
                formatter={(v: number) => [usd(v), "Faturamento"]}
              />
              <Bar
                dataKey="v"
                fill={COR_CENARIO[cen]}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Recolher rotulo="Ver os 3 cenários em tabela">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] max-w-2xl text-sm tabular-nums">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="py-2 pr-3 text-left font-medium">Mês</th>
                  {CENARIOS.map((c) => (
                    <th key={c} className="px-3 py-2 text-right font-medium">
                      {NOMES[c]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {MESES_LONGOS.map((m, i) => (
                  <tr key={m}>
                    <td className="py-1.5 pr-3 capitalize text-foreground">{m}</td>
                    {CENARIOS.map((c) => (
                      <td key={c} className="px-3 py-1.5 text-right">
                        {usd(mes(c, i))}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="font-semibold text-foreground">
                  <td className="py-2 pr-3">Ano</td>
                  {CENARIOS.map((c) => (
                    <td key={c} className="px-3 py-2 text-right">
                      {usd(totalAno(c))}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </Recolher>
      </section>

      {/* 2. A simulação */}
      <section aria-label="Simule a frota">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Titulo nota="Comece pela frota de hoje e mude os carros de cada categoria. Os quadradinhos mostram de que ano veio cada mês (o pior/melhor ano muda de categoria para categoria).">
            Simule a frota
          </Titulo>
          <div className="mb-5 flex flex-wrap items-center gap-4 text-sm">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Carro a mais fatura</span>
              <Segmented
                label="Quanto fatura o carro a mais"
                value={linear ? "media" : "lotou"}
                onChange={(v) => setLinear(v === "media")}
                options={[
                  { value: "lotou", label: "Só nos dias em que lotou" },
                  { value: "media", label: "Igual à média da frota" },
                ]}
              />
            </span>
            {mudou ? (
              <button
                type="button"
                onClick={() => setCarros({})}
                className="inline-flex min-h-11 items-center gap-1.5 font-medium text-link hover:underline"
              >
                <Undo2 aria-hidden className="size-4" /> Voltar à frota de hoje
              </button>
            ) : null}
          </div>
        </div>

        <ul className="divide-y divide-border border-y border-border">
          {linhas.map((l) => {
            const f = frotaDe(l.cat);
            const igual = f.every((x) => x === f[0]);
            const ref = calc.refs.get(l.cat)![cen];
            return (
              <li key={l.cat} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                  <div className="min-w-[10rem] flex-1">
                    <p className="font-semibold text-foreground">{l.cat}</p>
                    <p className="text-xs text-muted-foreground">{hoje(l.cat)} carros hoje</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {igual ? (
                      <Passo rotulo={l.cat} valor={f[0]!} mudar={(v) => mudar(l.cat, v)} />
                    ) : (
                      <span className="text-sm text-muted-foreground">varia por mês</span>
                    )}
                  </div>
                  <p className="w-40 text-right tabular-nums">
                    <span className="block text-lg font-semibold text-foreground">
                      {usdCurto(l.ano(cen))}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {l.dif(cen) ? `${usdSinal(l.dif(cen))} vs. hoje` : "no ano"}
                    </span>
                  </p>
                </div>
                <ol
                  aria-label={`Ano de referência de cada mês em ${l.cat}`}
                  className="mt-3 grid max-w-xl grid-cols-12 gap-1"
                >
                  {ref.map(({ ano }, i) => (
                    <li
                      key={i}
                      title={
                        ano ? `${MESES_LONGOS[i]}: ${ano}` : `${MESES_LONGOS[i]}: sem histórico`
                      }
                      className="rounded-md py-1 text-center text-[11px] leading-tight tabular-nums"
                      style={{
                        background: ano ? COR_ANO[ano] : "var(--secondary)",
                        color: ano && ano >= 2025 ? "var(--background)" : "var(--foreground)",
                      }}
                    >
                      <span className="block opacity-80">{MESES[i]![0]}</span>
                      <span className="block font-semibold">{ano ? `’${ano % 100}` : "—"}</span>
                    </li>
                  ))}
                </ol>
                <Recolher rotulo="Mudar mês a mês" className="mt-1">
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 xl:grid-cols-12">
                    {MESES.map((m, i) => {
                      const ano = ref[i]!.ano;
                      const a =
                        ano == null ? undefined : calc.h.meses.get(l.cat)?.get(chave(ano, i + 1));
                      const ocup = ano == null ? null : lerMes(calc.h, l.cat, ano, i + 1).ocupacao;
                      return (
                        <label key={m} className="rounded-lg bg-secondary/40 p-2 text-xs">
                          <span className="block font-medium text-foreground">{m}</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={f[i]}
                            aria-label={`Carros de ${l.cat} em ${MESES_LONGOS[i]}`}
                            onChange={(e) => mudar(l.cat, num(e.target.value), i)}
                            className="mt-1 h-8 w-full rounded-md border border-input bg-background text-center text-sm font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                          <span className="mt-1 block text-center font-medium tabular-nums text-foreground">
                            {ano == null ? "sem histórico" : usdCurto(l.com[cen][i]!)}
                          </span>
                          {a?.diarias ? (
                            <span className="block text-center text-muted-foreground">
                              {usd(a.receitaRodada / a.diarias)}/dia ·{" "}
                              {Math.round((ocup ?? 0) * 100)}% · {ano}
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Embaixo de cada mês: diária média, % dos dias alugados e o ano de referência.
                  </p>
                </Recolher>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function Passo({
  rotulo,
  valor,
  mudar,
}: {
  rotulo: string;
  valor: number;
  mudar: (v: number) => void;
}) {
  const btn =
    "grid size-10 place-items-center text-foreground hover:bg-secondary disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className="inline-flex items-center rounded-lg border border-input">
      <button
        type="button"
        aria-label={`Tirar 1 carro de ${rotulo}`}
        disabled={valor <= 0}
        onClick={() => mudar(valor - 1)}
        className={cn(btn, "rounded-l-lg")}
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={`Carros de ${rotulo} no ano todo`}
        value={valor}
        onChange={(e) => mudar(num(e.target.value))}
        className="h-10 w-14 border-x border-input bg-transparent text-center text-base font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <button
        type="button"
        aria-label={`Pôr 1 carro em ${rotulo}`}
        onClick={() => mudar(valor + 1)}
        className={cn(btn, "rounded-r-lg")}
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
}
