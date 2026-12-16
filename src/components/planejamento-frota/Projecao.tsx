import { useMemo, useState } from "react";
import { Download, Minus, Plus, Undo2 } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/dashboard/Segmented";
import { Titulo } from "@/components/dashboard/painel";
import { axis, tooltipStyle, usdAxis } from "@/components/dashboard/chart-theme";
import { cn } from "@/lib/utils";
import {
  ANO_PLANO,
  ANOS,
  CENARIOS,
  carrosParaMeta,
  chave,
  faturamentoComFrota,
  lerMes,
  reservaMedia,
  type Cenario,
  type ReservaCriada,
} from "@/lib/planejamento-frota";
import {
  COR_CENARIO,
  MESES,
  MESES_LONGOS,
  NOMES,
  SIM_PADRAO,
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

const LENTES = [
  {
    id: "comercial",
    titulo: "Faturamento comercial",
    sub: "Pela data em que a reserva foi criada · rack rate · base da meta do time",
  },
  {
    id: "caixa",
    titulo: "Faturamento de caixa",
    sub: "Pela data da retirada · total price · o dinheiro que entra",
  },
] as const;

const EXPLICA: Record<Cenario, string> = {
  pior: "cada mês igual ao pior dos últimos 3 anos",
  ultimo: "cada mês igual ao do ano mais recente",
  melhor: "cada mês igual ao melhor dos últimos 3 anos",
};
const AJUDA =
  "Para cada categoria e mês: carros × quanto um carro faturou naquele mês no ano de referência (diária média × dias alugados). " +
  "Pior e melhor são escolhidos mês a mês entre 2024, 2025 e 2026. Carro a mais rende só nos dias em que a categoria lotou, " +
  "a não ser que você escolha a conta “Otimista”.";

/** Faturamento de 2027 por categoria com a frota que o usuário escolher (padrão: a de hoje). */
export function Projecao({
  rack,
  criacao,
  total,
  reservas,
  erro,
}: {
  rack: Calculo;
  criacao: Calculo | null;
  total: Calculo | null;
  reservas: ReservaCriada[] | null;
  erro: boolean;
}) {
  // Comercial = data de criação × rack rate (meta do time); caixa = data de retirada × total price (dinheiro que entra).
  const [lente, setLente] = useState<"comercial" | "caixa">("comercial");
  const com = lente === "comercial";
  const data = com ? "criacao" : "retirada";
  const [cen, setCen] = useState<Cenario>("ultimo");
  const [linear, setLinear] = useState(false);
  const [carros, setCarros] = useState<Record<string, number[]>>({});
  const [metas, setMetas] = useState({ comercial: "", caixa: "" });
  const [sub, setSub] = useState<"analise" | "meta">("analise");
  const [precoPct, setPrecoPct] = useState(0);
  const meta = num(metas[lente].replace(/\D/g, ""));
  // Mesma elasticidade do Simulador: cada 10% mais caro vende 4% menos diárias.
  const pr = { linear, precoPct, elasticidade: SIM_PADRAO.elasticidade };
  const calc = com ? criacao : total;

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
        const com = faturamentoComFrota(...args, frotaDe(cat), linear, precoPct, pr.elasticidade);
        const base = faturamentoComFrota(
          ...args,
          Array(12).fill(hoje(cat)),
          linear,
          precoPct,
          pr.elasticidade,
        );
        const soma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
        return {
          cat,
          com,
          ano: (c: Cenario) => soma(com[c]),
          dif: (c: Cenario) => soma(com[c]) - soma(base[c]),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calc, carros, linear, precoPct],
  );
  const media = useMemo(
    () =>
      calc && reservas
        ? reservaMedia(reservas, data, !com, calc.cats, new Date().toISOString().slice(0, 10))
        : null,
    [calc, reservas, data, com],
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
  const metaMes = (i: number) => (meta && totalAno(cen) ? (meta * mes(cen, i)) / totalAno(cen) : 0);
  const dados = MESES.map((m, i) => ({
    m,
    reservado: Math.min(calc.real[i]!, mes(cen, i)),
    falta: Math.max(0, mes(cen, i) - calc.real[i]!),
    meta: meta ? metaMes(i) : undefined,
  }));
  const reservadoAno = calc.real.reduce((s, x) => s + x, 0);

  // Carros para a meta: a partir da frota simulada (se cada categoria tem o mesmo número o ano todo), senão da de hoje.
  const uniforme = linhas.every((l) => frotaDe(l.cat).every((x, _, f) => x === f[0]));
  const paraMeta =
    meta > totalAno(cen)
      ? carrosParaMeta(
          { h: calc.h, cats: calc.cats, refs: calc.refs, frota: calc.frota, precos: new Map() },
          pr,
          cen,
          meta,
          uniforme ? Object.fromEntries(calc.cats.map((c) => [c, frotaDe(c)[0]! - hoje(c)])) : {},
          uniforme ? totalAno(cen) : totalAno(cen) - difAno(cen),
        )
      : null;
  const aplicarMeta = () => {
    if (!paraMeta) return;
    setSub("analise");
    setCarros((s) => {
      const n = { ...s };
      for (const [c, k] of Object.entries(paraMeta.porCat))
        n[c] = Array(12).fill((uniforme ? frotaDe(c)[0]! : hoje(c)) + k);
      return n;
    });
  };

  const alvoMes = (i: number) => (meta ? metaMes(i) : mes(cen, i));
  const ticket = (i: number) => (media?.[i] ? media[i]!.ticket * (1 + precoPct / 100) : 0);
  const resMes = (i: number) => (ticket(i) ? alvoMes(i) / ticket(i) : 0);
  const diariasMes = (i: number) => resMes(i) * (media?.[i]?.dias ?? 0);
  const soma = (f: (i: number) => number) => MESES.reduce((s, _, i) => s + f(i), 0);
  const cobre = meta ? totalAno(cen) / meta : 0;

  const baixar = () => {
    const linhasCsv = [
      ["Categoria", "Mês", "Carros", ...CENARIOS.map((c) => `Faturamento ${NOMES[c]}`)],
      ...linhas.flatMap((l) =>
        MESES_LONGOS.map((m, i) => [
          l.cat,
          m,
          frotaDe(l.cat)[i],
          ...CENARIOS.map((c) => Math.round(l.com[c][i]!)),
        ]),
      ),
      ...MESES_LONGOS.map((m, i) => [
        "Total",
        m,
        "",
        ...CENARIOS.map((c) => Math.round(mes(c, i))),
      ]),
      ["Total", "Ano", "", ...CENARIOS.map((c) => Math.round(totalAno(c)))],
      [],
      [
        "Meta comercial",
        "Mês",
        "Faturamento alvo",
        "Reservas",
        "Diárias",
        "Diária média",
        "Já reservado",
      ],
      ...MESES_LONGOS.map((m, i) => {
        const alvo = meta ? metaMes(i) : mes(cen, i);
        const r = media?.[i];
        const tk = r ? r.ticket * (1 + precoPct / 100) : 0;
        return [
          NOMES[cen],
          m,
          Math.round(alvo),
          tk ? Math.round(alvo / tk) : "",
          tk ? Math.round((alvo / tk) * r!.dias) : "",
          tk ? Math.round(tk / r!.dias) : "",
          Math.round(calc.real[i]!),
        ];
      }),
    ];
    const csv = "\ufeff" + linhasCsv.map((l) => l.join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `projecao-faturamento-${lente}-${ANO_PLANO}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-10">
      {/* 1. A resposta */}
      <section aria-label={`Faturamento previsto em ${ANO_PLANO}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Titulo ajuda={AJUDA}>
            Quanto vamos {com ? "vender" : "receber"} em {ANO_PLANO}
          </Titulo>
          <Button variant="outline" size="sm" className="h-9" onClick={baixar}>
            <Download aria-hidden className="mr-1.5 size-4" /> Baixar planilha
          </Button>
        </div>
        <div
          role="radiogroup"
          aria-label="Qual faturamento"
          className="mb-8 grid gap-2 rounded-2xl bg-secondary/40 p-1.5 sm:grid-cols-2"
        >
          {LENTES.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={lente === l.id}
              onClick={() => setLente(l.id)}
              className={cn(
                "rounded-xl px-5 py-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                lente === l.id
                  ? "bg-background shadow-sm ring-1 ring-[var(--brand-vivid)]"
                  : "hover:bg-background/50",
              )}
            >
              <span
                className={cn(
                  "block text-base font-semibold",
                  lente === l.id ? "text-foreground" : "text-foreground/70",
                )}
              >
                {l.titulo}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{l.sub}</span>
            </button>
          ))}
        </div>

        <div className="grid divide-y divide-border overflow-hidden rounded-2xl border border-border md:grid-cols-3 md:divide-x md:divide-y-0">
          {CENARIOS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={cen === c}
              onClick={() => setCen(c)}
              className={cn(
                "relative p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                cen === c ? "bg-secondary/60" : "hover:bg-secondary/30",
              )}
            >
              {cen === c ? (
                <span
                  aria-hidden
                  className="absolute inset-x-0 top-0 h-1"
                  style={{ background: COR_CENARIO[c] }}
                />
              ) : null}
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
              {meta ? (
                <span className="block text-sm font-medium tabular-nums text-foreground/80">
                  {totalAno(c) >= meta
                    ? `passa a meta em ${usdCurto(totalAno(c) - meta)}`
                    : `faltam ${usdCurto(meta - totalAno(c))} para a meta`}
                </span>
              ) : null}
              <span className="mt-1 block text-xs text-muted-foreground">{EXPLICA[c]}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="flex justify-center">
        <Segmented
          label="Ver"
          value={sub}
          onChange={setSub}
          options={[
            { value: "analise", label: "Análise e simulação" },
            { value: "meta", label: com ? "Meta comercial" : "Meta de caixa" },
          ]}
        />
      </div>

      {sub === "analise" ? (
        <>
          <section aria-label="Mês a mês">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-medium text-foreground">
                Mês a mês · {NOMES[cen].toLowerCase()}
                {reservadoAno > 0 ? (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {usdCurto(reservadoAno)} já reservados para {ANO_PLANO} (
                    {Math.round((reservadoAno / Math.max(1, totalAno(cen))) * 100)}% do previsto)
                  </span>
                ) : null}
              </h3>
              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                {reservadoAno > 0 ? (
                  <Legenda cor="var(--foreground)" opaco>
                    {com ? "Já vendido" : "Já reservado"}
                  </Legenda>
                ) : null}
                <Legenda cor={COR_CENARIO[cen]}>{com ? "Falta vender" : "Falta reservar"}</Legenda>
                {meta ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className="h-0 w-4 border-t-2 border-dashed border-foreground"
                    />
                    Meta
                  </span>
                ) : null}
              </div>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={dados} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
                    formatter={(v: number, n: string) => [usd(v), n]}
                  />
                  <Bar
                    dataKey="reservado"
                    name={com ? "Já vendido" : "Já reservado"}
                    stackId="f"
                    fill="var(--foreground)"
                    fillOpacity={0.55}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="falta"
                    name={com ? "Falta vender" : "Falta reservar"}
                    stackId="f"
                    fill={COR_CENARIO[cen]}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  {meta ? (
                    <Line
                      dataKey="meta"
                      name="Meta"
                      stroke="var(--foreground)"
                      strokeDasharray="6 4"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ) : null}
                </ComposedChart>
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

          <section aria-label="Simule a frota">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Titulo nota="Comece pela frota de hoje e mude os carros de cada categoria. Os quadradinhos mostram de que ano veio cada mês (o pior/melhor ano muda de categoria para categoria).">
                Simule a frota
              </Titulo>
              <div className="mb-5 flex flex-wrap items-center gap-4 text-sm">
                {mudou || precoPct ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCarros({});
                      setPrecoPct(0);
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 font-medium text-link hover:underline"
                  >
                    <Undo2 aria-hidden className="size-4" /> Voltar ao de hoje
                  </button>
                ) : null}
              </div>
            </div>

            <div className="mb-6 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl bg-secondary/40 p-4">
                <p className="text-sm font-medium text-foreground">Carro novo: quanto ele aluga?</p>
                <div className="mt-2">
                  <Segmented
                    label="Quanto o carro novo aluga"
                    value={linear ? "media" : "lotou"}
                    onChange={(v) => setLinear(v === "media")}
                    options={[
                      { value: "lotou", label: "Pé no chão" },
                      { value: "media", label: "Otimista" },
                    ]}
                  />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {linear
                    ? "Otimista: cada carro novo aluga tanto quanto um carro da frota de hoje (supõe que sempre vai ter cliente para ele)."
                    : "Pé no chão: o carro novo só aluga nos dias em que a frota toda estava alugada e faltou carro. Nos outros dias ele ficaria parado. Tirar carro funciona igual: só perde nos dias em que ele faria falta."}
                </p>
              </div>
              <div className="rounded-xl bg-secondary/40 p-4">
                <p className="text-sm font-medium text-foreground">E se mudar o preço da diária?</p>
                <div className="mt-2 inline-flex items-center rounded-lg border border-input bg-background">
                  <button
                    type="button"
                    aria-label="Baixar a diária 5%"
                    onClick={() => setPrecoPct((p) => Math.max(-50, p - 5))}
                    className="grid size-10 place-items-center rounded-l-lg hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Minus aria-hidden className="size-4" />
                  </button>
                  <span
                    aria-live="polite"
                    className={cn(
                      "w-16 text-center font-semibold tabular-nums",
                      precoPct ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {precoPct > 0 ? "+" : ""}
                    {precoPct}%
                  </span>
                  <button
                    type="button"
                    aria-label="Subir a diária 5%"
                    onClick={() => setPrecoPct((p) => Math.min(50, p + 5))}
                    className="grid size-10 place-items-center rounded-r-lg hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Plus aria-hidden className="size-4" />
                  </button>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {precoPct
                    ? `Diária ${precoPct > 0 ? "+" : ""}${precoPct}%: cada diária vale ${precoPct > 0 ? "mais" : "menos"}, mas vende ${Math.abs(Math.round(precoPct * SIM_PADRAO.elasticidade * 10) / 10)}% ${precoPct > 0 ? "menos" : "mais"} diárias (cliente foge do preço alto).`
                    : "Suba ou baixe a diária de todas as categorias. Preço mais alto fatura mais por diária, mas vende um pouco menos: a cada 10% mais caro, 4% menos diárias."}
                </p>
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
                            ano == null
                              ? undefined
                              : calc.h.meses.get(l.cat)?.get(chave(ano, i + 1));
                          const ocup =
                            ano == null ? null : lerMes(calc.h, l.cat, ano, i + 1).ocupacao;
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
                        Embaixo de cada mês: diária média, % dos dias alugados e o ano de
                        referência.
                      </p>
                    </Recolher>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      ) : (
        <section aria-label={`Meta de ${ANO_PLANO}`} className="space-y-8">
          {/* A meta e quanto a previsão cobre */}
          <div className="rounded-2xl border border-border p-6">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <label className="block">
                <span className="block text-sm font-medium text-foreground">
                  {com ? "Meta de vendas de" : "Meta de caixa de"} {ANO_PLANO}
                </span>
                <span className="mb-2 block text-xs text-muted-foreground">
                  {com
                    ? "Reservas criadas no ano, pelo rack rate"
                    : "Retiradas do ano, pelo total price"}
                </span>
                <span className="inline-flex items-baseline gap-2 border-b-2 border-input pb-1 focus-within:border-[var(--brand-vivid)]">
                  <span className="text-xl text-muted-foreground">US$</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="digite a meta"
                    value={meta ? meta.toLocaleString("pt-BR") : ""}
                    onChange={(e) => setMetas((m) => ({ ...m, [lente]: e.target.value }))}
                    className="w-56 bg-transparent text-4xl font-bold tabular-nums text-foreground placeholder:text-2xl placeholder:font-normal placeholder:text-muted-foreground/60 focus-visible:outline-none"
                  />
                </span>
              </label>
              <p className="text-right text-sm text-muted-foreground">
                Previsão com a frota de hoje · {NOMES[cen].toLowerCase()}
                <span className="block text-2xl font-semibold tabular-nums text-foreground">
                  {usdCurto(totalAno(cen))}
                </span>
              </p>
            </div>
            {meta ? (
              <div className="mt-6">
                <div
                  role="img"
                  aria-label={`A previsão cobre ${Math.round(cobre * 100)}% da meta`}
                  className="relative h-3 overflow-hidden rounded-full bg-secondary"
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, cobre * 100)}%`,
                      background: COR_CENARIO[cen],
                    }}
                  />
                </div>
                <p className="mt-2 text-sm text-foreground">
                  {cobre >= 1 ? (
                    <>
                      A previsão <strong>passa a meta</strong> em {usdCurto(totalAno(cen) - meta)} (
                      {Math.round(cobre * 100)}%).
                    </>
                  ) : (
                    <>
                      A previsão cobre <strong>{Math.round(cobre * 100)}% da meta</strong>. Faltam{" "}
                      <strong>{usdCurto(meta - totalAno(cen))}</strong>.
                    </>
                  )}
                </p>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                Digite a meta para ver quanto falta, quantos carros comprar e o que
                {com ? " o time precisa vender" : " precisa entrar"} em cada mês.
              </p>
            )}
          </div>

          {/* As respostas */}
          {meta ? (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl bg-secondary/40 p-5">
                <p className="text-sm font-medium text-muted-foreground">
                  Carros a mais para bater
                </p>
                {meta <= totalAno(cen) ? (
                  <p className="mt-2 text-2xl font-bold text-foreground">Nenhum</p>
                ) : paraMeta ? (
                  <>
                    <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
                      +{paraMeta.carros} carro{paraMeta.carros > 1 ? "s" : ""}
                      <span className="ml-2 text-sm font-normal text-muted-foreground">
                        desde janeiro{uniforme ? "" : ", sobre a frota de hoje"}
                      </span>
                    </p>
                    <ul className="mt-3 flex flex-wrap gap-2">
                      {Object.entries(paraMeta.porCat)
                        .sort((a, b) => b[1] - a[1])
                        .map(([c, k]) => (
                          <li
                            key={c}
                            className="rounded-full bg-background px-3 py-1 text-sm font-medium tabular-nums text-foreground"
                          >
                            +{k} {c}
                          </li>
                        ))}
                    </ul>
                    <Button size="sm" className="mt-4 h-9" onClick={aplicarMeta}>
                      Ver na simulação
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="mt-2 text-lg font-semibold text-foreground">
                      Só comprando carro não chega
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Pelo histórico, a frota de hoje quase nunca lotou: carro novo ficaria parado.
                      Para chegar lá é preciso vender mais (preço, marketing) ou usar a conta
                      otimista na simulação.
                    </p>
                  </>
                )}
              </div>
              <div className="rounded-2xl bg-secondary/40 p-5">
                {com ? (
                  <>
                    <p className="text-sm font-medium text-muted-foreground">
                      O time precisa vender no ano
                    </p>
                    <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
                      {Math.round(soma(resMes)).toLocaleString("pt-BR")} reservas
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      cerca de {Math.round(soma(resMes) / 12).toLocaleString("pt-BR")} por mês ·{" "}
                      {Math.round(soma(diariasMes)).toLocaleString("pt-BR")} diárias no ano
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-medium text-muted-foreground">
                      Já reservado para {ANO_PLANO}
                    </p>
                    <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
                      {usdCurto(reservadoAno)}
                      <span className="ml-2 text-sm font-normal text-muted-foreground">
                        {Math.round((reservadoAno / meta) * 100)}% da meta
                      </span>
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Falta reservar {usdCurto(Math.max(0, meta - reservadoAno))} até o fim do ano.
                    </p>
                  </>
                )}
              </div>
            </div>
          ) : null}

          {/* Mês a mês */}
          <div>
            <h3 className="text-base font-semibold text-foreground">
              {com ? "O que vender em cada mês" : "O que precisa entrar em cada mês"}
            </h3>
            <p className="mb-4 text-xs text-muted-foreground">
              {meta
                ? "A meta dividida pelos meses no mesmo formato do cenário (meses fortes pedem mais)."
                : "Sem meta digitada: mostra a previsão."}
              {com
                ? " Reservas e diárias pelo valor e pela duração médios das reservas de cada mês no último ano."
                : ""}
            </p>
            {media ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-border text-xs text-muted-foreground">
                      <th className="py-2 pr-3 text-left font-medium">Mês</th>
                      <th className="px-3 py-2 text-right font-medium">
                        {meta ? "Meta do mês" : "Previsão"}
                      </th>
                      {com ? (
                        <>
                          <th className="px-3 py-2 text-right font-medium">Reservas</th>
                          <th className="px-3 py-2 text-right font-medium">Diárias</th>
                          <th className="py-2 pl-3 text-right font-medium">Diária média</th>
                        </>
                      ) : (
                        <>
                          <th className="w-1/3 px-3 py-2 text-left font-medium">Já reservado</th>
                          <th className="py-2 pl-3 text-right font-medium">Falta reservar</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {MESES_LONGOS.map((m, i) => {
                      const alvo = alvoMes(i);
                      const r = media[i];
                      const fe = alvo ? Math.min(1, calc.real[i]! / alvo) : 0;
                      return (
                        <tr key={m}>
                          <td className="py-2.5 pr-3 capitalize text-foreground">{m}</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-foreground">
                            {usd(alvo)}
                          </td>
                          {com ? (
                            <>
                              <td className="px-3 py-2.5 text-right">
                                {r ? Math.round(resMes(i)).toLocaleString("pt-BR") : "—"}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                {r ? Math.round(diariasMes(i)).toLocaleString("pt-BR") : "—"}
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                {r ? usd((r.ticket * (1 + precoPct / 100)) / r.dias) : "—"}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-3 py-2.5">
                                <span className="flex items-center gap-2">
                                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                                    <span
                                      className="block h-full rounded-full bg-foreground/55"
                                      style={{ width: `${fe * 100}%` }}
                                    />
                                  </span>
                                  <span className="w-20 text-right text-xs text-muted-foreground">
                                    {usdCurto(calc.real[i]!)}
                                  </span>
                                </span>
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                {usd(Math.max(0, alvo - calc.real[i]!))}
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border font-semibold text-foreground">
                      <td className="py-2.5 pr-3">Ano</td>
                      <td className="px-3 py-2.5 text-right">{usd(soma(alvoMes))}</td>
                      {com ? (
                        <>
                          <td className="px-3 py-2.5 text-right">
                            {Math.round(soma(resMes)).toLocaleString("pt-BR")}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {Math.round(soma(diariasMes)).toLocaleString("pt-BR")}
                          </td>
                          <td />
                        </>
                      ) : (
                        <>
                          <td className="px-3 py-2.5 text-right text-xs text-muted-foreground">
                            {usdCurto(reservadoAno)}
                          </td>
                          <td className="py-2.5 pl-3 text-right">
                            {usd(soma((i) => Math.max(0, alvoMes(i) - calc.real[i]!)))}
                          </td>
                        </>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <Skeleton
                role="status"
                aria-label="Carregando reservas"
                className="h-40 rounded-xl"
              />
            )}
          </div>
        </section>
      )}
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

function Legenda({ cor, opaco, children }: { cor: string; opaco?: boolean; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className="size-2.5 rounded-sm"
        style={{ background: cor, opacity: opaco ? 0.55 : 1 }}
      />
      {children}
    </span>
  );
}
