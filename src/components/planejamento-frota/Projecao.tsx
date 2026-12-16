import { useMemo, useState } from "react";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/dashboard/Segmented";
import { cn } from "@/lib/utils";
import {
  ANO_PLANO,
  CENARIOS,
  chave,
  faturamentoComFrota,
  lerMes,
  type Cenario,
} from "@/lib/planejamento-frota";
import { COR_CENARIO, MESES, NOMES, usd, usdCurto, type Calculo } from "./comum";

type Base = "criacao" | "retirada-rack" | "retirada-total";
const BASES = [
  { value: "criacao", label: "Por criação · rack rate" },
  { value: "retirada-rack", label: "Por retirada · rack rate" },
  { value: "retirada-total", label: "Por retirada · total price" },
] as const;
const CENS = CENARIOS.map((c) => ({ value: c, label: NOMES[c] }));
const CONTA = [
  { value: "ajustado", label: "Ajustado pela ocupação" },
  { value: "linear", label: "Proporcional" },
] as const;

/** Faturamento de 2027 mês a mês por categoria com a frota que o usuário digitar (padrão: a de hoje). */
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
  const [base, setBase] = useState<Base>("retirada-rack");
  const [cen, setCen] = useState<Cenario>("ultimo");
  const [conta, setConta] = useState<"ajustado" | "linear">("ajustado");
  const [carros, setCarros] = useState<Record<string, number[]>>({});
  const calc = base === "criacao" ? criacao : base === "retirada-total" ? total : rack;

  const frotaDe = (cat: string) => carros[cat] ?? Array(12).fill(rack.frota.get(cat) ?? 0);
  const mudar = (cat: string, i: number | null, v: string) => {
    const n = Math.max(0, Math.round(Number(v) || 0));
    setCarros((s) => ({
      ...s,
      [cat]: i == null ? Array(12).fill(n) : frotaDe(cat).map((x, j) => (j === i ? n : x)),
    }));
  };

  const linhas = useMemo(
    () =>
      calc
        ? calc.cats.map((cat) => ({
            cat,
            fat: faturamentoComFrota(
              calc.h,
              cat,
              calc.refs.get(cat)!,
              calc.frota.get(cat) ?? 0,
              frotaDe(cat),
              conta === "linear",
            ),
          }))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calc, carros, conta],
  );

  if (!calc)
    return erro ? (
      <p className="rounded-xl border border-destructive/40 p-4 text-sm text-destructive">
        Não deu para carregar as reservas do HQ. Recarregue a página.
      </p>
    ) : (
      <Skeleton role="status" aria-label="Carregando reservas" className="h-96 rounded-xl" />
    );

  const somaAno = (c: Cenario) =>
    linhas.reduce((s, l) => s + l.fat[c].reduce((a, b) => a + b, 0), 0);
  const somaMes = (i: number) => linhas.reduce((s, l) => s + l.fat[cen][i]!, 0);

  return (
    <div className="space-y-6">
      <section aria-label="Total do ano" className="grid gap-3 sm:grid-cols-3">
        {CENARIOS.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={cen === c}
            onClick={() => setCen(c)}
            className={cn(
              "rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              cen === c
                ? "border-[var(--brand-vivid)] bg-secondary/60"
                : "border-border hover:bg-secondary/40",
            )}
          >
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                aria-hidden
                className="size-2.5 rounded-full"
                style={{ background: COR_CENARIO[c] }}
              />
              {NOMES[c]} · {ANO_PLANO}
            </span>
            <span className="mt-1 block text-2xl font-semibold tabular-nums text-foreground">
              {usdCurto(somaAno(c))}
            </span>
          </button>
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Base do faturamento" value={base} onChange={setBase} options={BASES} />
        <Segmented label="Cenário" value={cen} onChange={setCen} options={CENS} />
        <Segmented
          label="Conta dos carros a mais"
          value={conta}
          onChange={setConta}
          options={CONTA}
        />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setCarros({})}
          disabled={!Object.keys(carros).length}
        >
          <Undo2 className="mr-1 size-4" /> Voltar à frota de hoje
        </Button>
      </div>
      <p className="max-w-3xl text-sm text-foreground/70">
        Faturamento = carros no mês × faturamento por carro do mês de referência (diária média ×
        ocupação daquele mês). Cada mês vem do ano de 2024 a 2026 em que ele foi o pior, o melhor ou
        o mais recente. Digite os carros de cada mês para simular; "Ajustado pela ocupação" faz o
        carro a mais render só nos dias em que a categoria esgotou, "Proporcional" faz cada carro
        render a média.
      </p>

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[1100px] text-sm tabular-nums">
          <thead className="bg-secondary/50 text-xs text-muted-foreground">
            <tr>
              <th className="p-2 text-left font-medium">Categoria</th>
              <th className="p-2 text-left font-medium">Ano todo</th>
              {MESES.map((m) => (
                <th key={m} className="p-2 text-right font-medium">
                  {m}
                </th>
              ))}
              <th className="p-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ cat, fat }) => {
              const frota = frotaDe(cat);
              const ref = calc.refs.get(cat)![cen];
              return (
                <tr key={cat} className="border-t border-border align-top">
                  <th scope="row" className="p-2 text-left font-medium text-foreground">
                    {cat}
                    <span className="block text-xs font-normal text-muted-foreground">
                      hoje: {calc.frota.get(cat) ?? 0} carros
                    </span>
                  </th>
                  <td className="p-2">
                    <Input
                      type="number"
                      min={0}
                      aria-label={`Carros de ${cat} no ano todo`}
                      placeholder="todos"
                      className="h-8 w-16"
                      onChange={(e) => e.target.value !== "" && mudar(cat, null, e.target.value)}
                    />
                  </td>
                  {frota.map((n, i) => {
                    const { ano } = ref[i]!;
                    const m = ano == null ? null : lerMes(calc.h, cat, ano, i + 1);
                    const a =
                      ano == null ? undefined : calc.h.meses.get(cat)?.get(chave(ano, i + 1));
                    const diaria = a?.diarias ? a.receitaRodada / a.diarias : null;
                    return (
                      <td key={i} className="p-2 text-right">
                        <Input
                          type="number"
                          min={0}
                          value={n}
                          aria-label={`Carros de ${cat} em ${MESES[i]}`}
                          className="ml-auto h-8 w-16 text-right"
                          onChange={(e) => mudar(cat, i, e.target.value)}
                        />
                        <span
                          className="mt-1 block text-foreground"
                          title={
                            ano == null
                              ? "Sem histórico neste mês"
                              : `${ano} · diária média ${usd(diaria)} · ocupação ${Math.round((m?.ocupacao ?? 0) * 100)}% · ${usd(ref[i]!.pv)} por carro`
                          }
                        >
                          {ano == null ? "—" : usdCurto(fat[cen][i]!)}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {ano ?? ""}
                          {diaria != null && ` · ${usd(diaria)}/dia`}
                        </span>
                      </td>
                    );
                  })}
                  <td className="p-2 text-right font-semibold text-foreground">
                    {usdCurto(fat[cen].reduce((s, x) => s + x, 0))}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t-2 border-border font-semibold text-foreground">
            <tr>
              <th scope="row" colSpan={2} className="p-2 text-left">
                Total {NOMES[cen].toLowerCase()}
              </th>
              {MESES.map((m, i) => (
                <td key={m} className="p-2 text-right">
                  {usdCurto(somaMes(i))}
                </td>
              ))}
              <td className="p-2 text-right">{usdCurto(somaAno(cen))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Diária média e ocupação são as rodadas (rack) do mês de referência; passe o mouse no valor
        para ver a conta.
      </p>
    </div>
  );
}
