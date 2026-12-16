import { useState } from "react";
import { ArrowRight, ArrowRightLeft, Link2, Minus, Plus, Trash2, Undo2 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/dashboard/Segmented";
import { Titulo } from "@/components/dashboard/painel";
import { axis, tooltipStyle, usdAxis } from "@/components/dashboard/chart-theme";
import { cn } from "@/lib/utils";
import {
  ANO_PLANO,
  CENARIOS,
  carrosParaMeta,
  custoManter,
  distribuir,
  projetar,
  proximoCarro,
  retorno,
  type Cenario,
  type Custos,
} from "@/lib/planejamento-frota";
import {
  COR_CENARIO,
  MESES,
  MESES_LONGOS,
  NOMES,
  SIM_PADRAO,
  num,
  premissasDe,
  sinal,
  usd,
  usdCurto,
  usdSinal,
  type Calculo,
  type Simulacao,
} from "./comum";
import { LegendaClicavel, Recolher } from "./pecas";
import { useSeries, type Serie } from "./series";

export type Salvo = { id: string; nome: string; dados: Simulacao; criado_em: string };

const AJUDA = {
  montar:
    "Ponha ou tire carros em cada categoria e escolha o mês em que entram (ou saem). O efeito é sempre contra a frota de hoje, no cenário escolhido: pior = o mês mais fraco entre 2024 e 2026, último = 2026, melhor = o mais forte.\nA lógica completa está na aba Documentação.",
  meses:
    "Linhas: faturamento de cada cenário com a simulação; tracejada: a frota de hoje no cenário escolhido. Barras: o que já está reservado para 2027.",
  salvos:
    "Guarda carros, meses de entrada e premissas. Os valores são refeitos com os dados de hoje.",
};

const PRECOS = [-10, -5, 0, 5, 10];
const REACOES = [
  { value: "-0.2", label: "Pouco" },
  { value: "-0.4", label: "Médio" },
  { value: "-0.8", label: "Muito" },
] as const;

type Linha = {
  cat: string;
  frota: number;
  n: number;
  entrada: number;
  /** Faturamento do ano com a simulação, por cenário. */
  com: Record<Cenario, number>;
  /** Frota de hoje, sem mudança de diária. */
  hoje: Record<Cenario, number>;
  mesesCom: Record<Cenario, number[]>;
  mesesHoje: Record<Cenario, number[]>;
  /** Faturamento que os carros a mais (ou a menos) trazem, por cenário. */
  carros: Record<Cenario, number>;
  /** Efeito só da mudança de diária na frota de hoje. */
  preco: Record<Cenario, number>;
  /** Custo dos carros no ano (compra: custo + depreciação; venda: negativo = o que deixa de gastar). */
  custo: number;
  investimento: number;
  /** Caixa estimado da venda dos carros tirados: preço do novo × revenda (%). */
  caixa: number;
  proximo: number;
  lucroProximo: number;
};

export function Simulador({
  calc,
  sim,
  setSim,
  precos,
  custos,
  preenchido,
  irCustos,
  salvos,
  salvosErro,
  salvar,
  salvando,
  abrir,
  apagar,
}: {
  calc: Calculo;
  sim: Simulacao;
  setSim: (f: (s: Simulacao) => Simulacao) => void;
  precos: Map<string, number>;
  custos: (cat: string) => Custos;
  preenchido: boolean;
  irCustos: () => void;
  salvos: Salvo[];
  salvosErro: boolean;
  salvar: (nome: string) => void;
  salvando: boolean;
  abrir: (id: string) => void;
  apagar: (id: string) => void;
}) {
  const [cen, setCen] = useState<Cenario>("pior");
  const set = <K extends keyof Simulacao>(k: K, v: Simulacao[K]) =>
    setSim((s) => ({ ...s, [k]: v }));
  const setCat = (k: "extra" | "entrada", cat: string, v: number) =>
    setSim((s) => ({ ...s, [k]: { ...s[k], [cat]: v } }));

  const calcular = (s: Simulacao, c: Cenario): Linha[] => {
    const pr = premissasDe(s);
    return calc.cats.map((cat) => {
      const frota = calc.frota.get(cat)!;
      const ref = calc.refs.get(cat)!;
      const n = s.extra[cat] ?? 0;
      const entrada = s.entrada[cat] ?? 1;
      const hoje = projetar(calc.h, cat, ref, frota);
      const soPreco = projetar(calc.h, cat, ref, frota, { extra: 0, entrada: 1 }, pr);
      const com = projetar(calc.h, cat, ref, frota, { extra: n, entrada }, pr);
      const cu = custos(cat);
      const meses = 13 - entrada;
      const deprec = (cu.preco * (1 - cu.revendaPct / 100)) / Math.max(1, cu.anosUso);
      const porCen = (f: (x: Cenario) => number) =>
        Object.fromEntries(CENARIOS.map((x) => [x, f(x)])) as Record<Cenario, number>;
      const proximo = proximoCarro(calc.h, cat, ref, frota, Math.max(0, n), pr, c);
      return {
        cat,
        frota,
        n,
        entrada,
        com: com.ano,
        hoje: hoje.ano,
        mesesCom: com.meses,
        mesesHoje: hoje.meses,
        carros: porCen((x) => com.ano[x] - soPreco.ano[x]),
        preco: porCen((x) => soPreco.ano[x] - hoje.ano[x]),
        custo:
          n > 0
            ? n * (cu.custoMes * meses + (deprec * meses) / 12)
            : n < 0
              ? (n * custoManter(cu) * meses) / 12
              : 0,
        investimento: n > 0 ? n * cu.preco : 0,
        caixa: n < 0 ? (-n * cu.preco * cu.revendaPct) / 100 : 0,
        proximo,
        lucroProximo: retorno(proximo, cu).lucroAno,
      };
    });
  };
  const linhas = calcular(sim, cen);
  const soma = (f: (l: Linha) => number, ls = linhas) => ls.reduce((s, l) => s + f(l), 0);
  const total = (c: Cenario, ls = linhas) => soma((l) => l.com[c], ls);
  const hoje = (c: Cenario) => soma((l) => l.hoje[c]);
  const lucro = (c: Cenario, ls = linhas) => soma((l) => l.carros[c] + l.preco[c] - l.custo, ls);
  const investimento = soma((l) => l.investimento);
  const caixa = soma((l) => l.caixa);
  const compras = soma((l) => Math.max(0, l.n));
  const vendas = soma((l) => Math.max(0, -l.n));
  const mudou = compras + vendas > 0 || sim.precoPct !== 0;
  const frotaHoje = soma((l) => l.frota);

  return (
    <div className="space-y-16">
      <section aria-label="Monte a frota">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <Titulo ajuda={AJUDA.montar}>Monte a frota de {ANO_PLANO}</Titulo>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <span className="text-sm text-muted-foreground">Ver o efeito no</span>
            <Segmented
              label="Cenário"
              value={cen}
              onChange={setCen}
              options={CENARIOS.map((c) => ({ value: c, label: NOMES[c] }))}
            />
          </div>
        </div>

        <div className="grid items-start gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0 space-y-10">
            <Lista
              linhas={linhas}
              cen={cen}
              preenchido={preenchido}
              setCat={setCat}
              frotaHoje={frotaHoje}
              zerar={
                mudou ? () => setSim((s) => ({ ...s, extra: {}, entrada: {}, precoPct: 0 })) : null
              }
            />
            <Premissas sim={sim} set={set} />
            <Ajudante
              calc={calc}
              sim={sim}
              setSim={setSim}
              precos={precos}
              custos={custos}
              cen={cen}
              totalAtual={total(cen)}
            />
          </div>

          <Resultado
            cen={cen}
            total={total}
            hoje={hoje}
            lucro={lucro}
            investimento={investimento}
            caixa={caixa}
            compras={compras}
            vendas={vendas}
            precoPct={sim.precoPct}
            preenchido={preenchido}
            irCustos={irCustos}
            salvar={salvar}
            salvando={salvando}
          />
        </div>
      </section>

      {/* Celular e tablet: o resultado fica longe da lista; esta faixa mostra o efeito de cada toque. */}
      <div
        aria-live="polite"
        className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-white/20 bg-[var(--brand-dark)] px-4 py-2.5 text-white lg:hidden"
      >
        <span className="text-xs">
          {ANO_PLANO} · {NOMES[cen].toLowerCase()}
        </span>
        <span className="text-right tabular-nums">
          <strong className="text-base">{usdCurto(total(cen))}</strong>
          {mudou ? <span className="ml-2 text-sm">{usdSinal(total(cen) - hoje(cen))}</span> : null}
        </span>
      </div>

      <MesAMes calc={calc} linhas={linhas} cen={cen} />

      <Salvos
        atual={sim}
        salvos={salvos}
        salvosErro={salvosErro}
        cen={cen}
        preenchido={preenchido}
        linhasDe={(s) => calcular(s, cen)}
        total={total}
        lucro={lucro}
        hojeTotal={hoje(cen)}
        abrir={abrir}
        apagar={apagar}
      />
    </div>
  );
}

const nomeMudanca = (extra: Record<string, number>) =>
  Object.entries(extra)
    .filter(([, v]) => v)
    .map(([k, v]) => `${sinal(v)}${Math.abs(v)} ${k.replace(" Seats", "")}`)
    .join(", ");

/* A lista de categorias -------------------------------------------------------------------------- */

function Lista({
  linhas,
  cen,
  preenchido,
  setCat,
  frotaHoje,
  zerar,
}: {
  linhas: Linha[];
  cen: Cenario;
  preenchido: boolean;
  setCat: (k: "extra" | "entrada", cat: string, v: number) => void;
  frotaHoje: number;
  zerar: (() => void) | null;
}) {
  const somaN = linhas.reduce((s, l) => s + l.n, 0);
  return (
    <>
      {/* Celular: um bloco por categoria (a tabela larga escondia mês e efeito). */}
      <ul className="divide-y divide-border border-y border-border sm:hidden">
        {linhas.map((l) => (
          <li key={l.cat} className={cn("space-y-3 py-3", l.n !== 0 && "bg-secondary/40")}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{l.cat}</p>
                <p className="text-xs text-muted-foreground">
                  {l.n ? `${l.frota} → ${l.frota + l.n} carros` : `${l.frota} carros hoje`}
                </p>
              </div>
              <Passo
                rotulo={l.cat}
                valor={l.n}
                min={-l.frota}
                mudar={(v) => setCat("extra", l.cat, v)}
              />
            </div>
            {l.n ? (
              <div className="flex flex-wrap items-end justify-between gap-3">
                <BarraMes
                  rotulo={`Mês em que os carros de ${l.cat} ${l.n > 0 ? "entram" : "saem"}`}
                  valor={l.entrada}
                  compra={l.n > 0}
                  mudar={(v) => setCat("entrada", l.cat, v)}
                />
                <p className="text-right text-sm tabular-nums">
                  <span className="block font-semibold text-foreground">
                    {usdSinal(l.carros[cen])}
                  </span>
                  {preenchido ? (
                    <span
                      className={cn(
                        "text-xs",
                        l.carros[cen] - l.custo >= 0 ? "text-success" : "text-destructive",
                      )}
                    >
                      lucro {usdSinal(l.carros[cen] - l.custo)}
                    </span>
                  ) : null}
                </p>
              </div>
            ) : null}
          </li>
        ))}
        <li className="flex items-center justify-between py-3 text-sm">
          <span className="font-semibold text-foreground">
            Frota: {frotaHoje} → {frotaHoje + somaN}
          </span>
          {zerar ? (
            <button
              type="button"
              onClick={zerar}
              className="inline-flex min-h-11 items-center gap-1.5 font-medium text-link hover:underline"
            >
              <Undo2 aria-hidden className="size-4" /> Voltar à de hoje
            </button>
          ) : null}
        </li>
      </ul>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[760px] text-sm tabular-nums">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Categoria</th>
              <th className="px-3 py-2 font-medium">Carros</th>
              <th className="px-3 py-2 font-medium">
                Entra (ou sai) em
                <span className="block font-normal">clique no mês</span>
              </th>
              <th className="px-3 py-2 text-right font-medium">
                Efeito no ano
                <span className="block font-normal">{NOMES[cen].toLowerCase()}</span>
              </th>
              <th className="py-2 pl-3 text-right font-medium">
                Se puser mais 1<span className="block font-normal">{NOMES[cen].toLowerCase()}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {linhas.map((l) => {
              const efeito = l.carros[cen];
              const lucroL = efeito - l.custo;
              return (
                <tr key={l.cat} className={cn(l.n !== 0 && "bg-secondary/40")}>
                  <td className="py-3 pr-3">
                    <span className="font-semibold text-foreground">{l.cat}</span>
                    <span className="block text-xs text-muted-foreground">
                      {l.n ? (
                        <>
                          {l.frota} → <strong className="text-foreground">{l.frota + l.n}</strong>{" "}
                          carros
                        </>
                      ) : (
                        `${l.frota} carros hoje`
                      )}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <Passo
                      rotulo={l.cat}
                      valor={l.n}
                      min={-l.frota}
                      mudar={(v) => setCat("extra", l.cat, v)}
                    />
                  </td>
                  <td className="px-3 py-3">
                    {l.n ? (
                      <BarraMes
                        rotulo={`Mês em que os carros de ${l.cat} ${l.n > 0 ? "entram" : "saem"}`}
                        valor={l.entrada}
                        compra={l.n > 0}
                        mudar={(v) => setCat("entrada", l.cat, v)}
                      />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {l.n ? (
                      <>
                        <span className="block font-semibold text-foreground">
                          {usdSinal(efeito)}
                        </span>
                        {preenchido ? (
                          <span
                            className={cn(
                              "block text-xs font-medium",
                              lucroL >= 0 ? "text-success" : "text-destructive",
                            )}
                          >
                            lucro {usdSinal(lucroL)}
                          </span>
                        ) : (
                          <span className="block text-xs text-muted-foreground">faturamento</span>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="py-3 pl-3 text-right">
                    <span className="block text-foreground/90">{usdSinal(l.proximo)}</span>
                    {preenchido ? (
                      <span
                        className={cn(
                          "block text-xs",
                          l.lucroProximo >= 0 ? "text-success" : "text-muted-foreground",
                        )}
                      >
                        lucro {usdSinal(l.lucroProximo)}
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border text-foreground">
              <td className="py-3 pr-3 font-semibold">
                Frota
                <span className="block text-xs font-normal text-muted-foreground">
                  {frotaHoje} → {frotaHoje + somaN} carros
                </span>
              </td>
              <td className="px-3 py-3" colSpan={4}>
                {zerar ? (
                  <button
                    type="button"
                    onClick={zerar}
                    className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-link hover:underline"
                  >
                    <Undo2 aria-hidden className="size-4" /> Voltar para a frota de hoje
                  </button>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    Use + e − para pôr ou tirar carros.
                  </span>
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}

/** Jan–Dez como barra: o mês clicado é quando os carros entram (ou saem); pintado = meses com o carro na frota. */
function BarraMes({
  rotulo,
  valor,
  compra,
  mudar,
}: {
  rotulo: string;
  valor: number;
  compra: boolean;
  mudar: (v: number) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={rotulo}
      className="flex gap-px"
      onKeyDown={(e) => {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        const v = Math.min(12, Math.max(1, valor + d));
        mudar(v);
        (e.currentTarget.children[v - 1] as HTMLElement | undefined)?.focus();
      }}
    >
      {MESES.map((m, i) => {
        const mes = i + 1;
        const naFrota = compra ? mes >= valor : mes < valor;
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mes === valor}
            aria-label={MESES_LONGOS[i]}
            tabIndex={mes === valor ? 0 : -1}
            title={MESES_LONGOS[i]}
            onClick={() => mudar(mes)}
            className={cn(
              "flex h-9 w-[19px] items-end justify-center rounded-[3px] pb-0.5 text-[10px] leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              naFrota
                ? "bg-[var(--brand-vivid)]/25 text-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted-foreground/20",
              mes === valor && "bg-[var(--brand-vivid)] font-bold text-[var(--background)]",
            )}
          >
            {m[0]}
          </button>
        );
      })}
    </div>
  );
}

function Passo({
  rotulo,
  valor,
  min,
  mudar,
}: {
  rotulo: string;
  valor: number;
  min: number;
  mudar: (v: number) => void;
}) {
  return (
    <div className="inline-flex items-center rounded-lg border border-input">
      <button
        type="button"
        aria-label={`Tirar 1 carro de ${rotulo}`}
        disabled={valor <= min}
        onClick={() => mudar(valor - 1)}
        className="grid size-9 place-items-center rounded-l-lg text-foreground hover:bg-secondary disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={`Carros a mais ou a menos em ${rotulo}`}
        className={cn(
          "h-9 w-12 border-x border-input bg-transparent text-center text-sm font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          valor > 0 ? "text-success" : valor < 0 ? "text-destructive" : "text-muted-foreground",
        )}
        value={valor > 0 ? `+${valor}` : valor}
        onChange={(e) => mudar(Math.max(min, Math.trunc(num(e.target.value.replace("+", "")))))}
      />
      <button
        type="button"
        aria-label={`Pôr 1 carro em ${rotulo}`}
        onClick={() => mudar(valor + 1)}
        className="grid size-9 place-items-center rounded-r-lg text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
}

/* O resultado (placa) ---------------------------------------------------------------------------- */

function Resultado({
  cen,
  total,
  hoje,
  lucro,
  investimento,
  caixa,
  compras,
  vendas,
  precoPct,
  preenchido,
  irCustos,
  salvar,
  salvando,
}: {
  cen: Cenario;
  total: (c: Cenario) => number;
  hoje: (c: Cenario) => number;
  lucro: (c: Cenario) => number;
  investimento: number;
  caixa: number;
  compras: number;
  vendas: number;
  precoPct: number;
  preenchido: boolean;
  irCustos: () => void;
  salvar: (nome: string) => void;
  salvando: boolean;
}) {
  const [nome, setNome] = useState("");
  const delta = total(cen) - hoje(cen);
  const l = lucro(cen);
  const mudancas = [
    compras ? `+${compras} comprado${compras > 1 ? "s" : ""}` : "",
    vendas ? `−${vendas} vendido${vendas > 1 ? "s" : ""}` : "",
    precoPct ? `diária ${sinal(precoPct)}${Math.abs(precoPct)}%` : "",
  ].filter(Boolean);
  return (
    <aside aria-label="Resultado da simulação" className="placa lg:sticky lg:top-4">
      <div className="space-y-5 px-2 py-2 sm:px-3">
        <div>
          <p className="text-sm font-medium">
            Faturamento de {ANO_PLANO} · {NOMES[cen].toLowerCase()}
          </p>
          <p className="mt-1 text-4xl font-bold tabular-nums">{usdCurto(total(cen))}</p>
          <p className="mt-1 text-sm">
            {mudancas.length ? (
              <>
                <strong className="tabular-nums">{usdSinal(delta)}</strong> contra a frota de hoje
              </>
            ) : (
              "Com a frota de hoje. Ponha ou tire carros ao lado."
            )}
          </p>
        </div>

        {mudancas.length ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-t border-white/25 pt-4">
            <div className="col-span-2">
              <dt className="text-xs">O que mudou</dt>
              <dd className="text-sm font-semibold">{mudancas.join(" · ")}</dd>
            </div>
            <div>
              <dt className="text-xs">
                {caixa && investimento ? "Precisa de caixa" : "Investimento"}
              </dt>
              <dd className="text-xl font-bold tabular-nums">
                {investimento ? usdCurto(Math.max(0, investimento - caixa)) : "—"}
              </dd>
              {caixa ? (
                <dd className="text-xs">
                  {investimento ? `${usdCurto(investimento)} em compras − ` : "Entra "}
                  {usdCurto(caixa)} da venda (estimada)
                </dd>
              ) : null}
            </div>
            <div>
              <dt className="text-xs">Lucro a mais no ano</dt>
              <dd className="text-xl font-bold tabular-nums">{preenchido ? usdSinal(l) : "—"}</dd>
            </div>
            {preenchido && investimento > 0 ? (
              <div className="col-span-2">
                <dt className="text-xs">Retorno sobre o investimento (compras)</dt>
                <dd className="text-sm font-semibold tabular-nums">
                  {`${Math.round((l / investimento) * 100)}% ao ano`}
                </dd>
              </div>
            ) : null}
            {!preenchido ? (
              <div className="col-span-2">
                <button
                  type="button"
                  onClick={irCustos}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-white px-3 text-sm font-semibold text-[var(--brand-dark)] hover:bg-white/90"
                >
                  Preencher custos para ver o lucro <ArrowRight aria-hidden className="size-4" />
                </button>
              </div>
            ) : null}
          </dl>
        ) : null}

        <div className="border-t border-white/25 pt-4">
          <p className="mb-2 text-xs">Nos três cenários</p>
          <ul className="space-y-1.5 text-sm tabular-nums">
            {CENARIOS.map((c) => (
              <li
                key={c}
                className={cn("flex justify-between gap-3", c === cen ? "font-bold" : "opacity-80")}
              >
                <span>{NOMES[c]}</span>
                <span>
                  {usdCurto(total(c))}
                  {mudancas.length ? ` (${usdSinal(total(c) - hoje(c))})` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {mudancas.length ? (
          <form
            className="flex gap-2 border-t border-white/25 pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (nome.trim()) {
                salvar(nome.trim());
                setNome("");
              }
            }}
          >
            <input
              aria-label="Nome do cenário"
              placeholder="Dar um nome e salvar"
              className="h-10 min-w-0 flex-1 rounded-lg border border-white/40 bg-white/10 px-3 text-sm text-white placeholder:text-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
            <button
              type="submit"
              disabled={!nome.trim() || salvando}
              className="h-10 rounded-lg bg-white px-4 text-sm font-semibold text-[var(--brand-dark)] hover:bg-white/90 disabled:opacity-50"
            >
              {salvando ? "Salvando…" : "Salvar"}
            </button>
          </form>
        ) : null}
      </div>
    </aside>
  );
}

/* Premissas em linguagem simples ------------------------------------------------------------------ */

function Premissas({
  sim,
  set,
}: {
  sim: Simulacao;
  set: <K extends keyof Simulacao>(k: K, v: Simulacao[K]) => void;
}) {
  const precos = PRECOS.includes(sim.precoPct)
    ? PRECOS
    : [...PRECOS, sim.precoPct].sort((a, b) => a - b);
  const reacoes = REACOES.some((r) => +r.value === sim.elasticidade)
    ? REACOES
    : [...REACOES, { value: String(sim.elasticidade), label: `${sim.elasticidade}` }];
  return (
    <div className="grid gap-6 rounded-xl border border-border p-4 md:grid-cols-3">
      <div>
        <p className="mb-2 text-sm font-medium text-foreground">Carro a mais aluga</p>
        <Segmented
          label="Carro a mais aluga"
          value={sim.linear ? "media" : "esgotados"}
          onChange={(v) => set("linear", v === "media")}
          options={[
            { value: "esgotados", label: "Só quando faltou carro" },
            { value: "media", label: "Como a média" },
          ]}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          “Só quando faltou carro” é o realista e o que a aba Decisão usa.
        </p>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-foreground">Diária em {ANO_PLANO}</p>
        <Segmented
          label={`Diária em ${ANO_PLANO}`}
          value={String(sim.precoPct)}
          onChange={(v) => set("precoPct", +v)}
          options={precos.map((p) => ({
            value: String(p),
            label: p === 0 ? "Igual" : `${sinal(p)}${Math.abs(p)}%`,
          }))}
        />
        <p className="mt-2 text-xs text-muted-foreground">Contra a diária média de hoje.</p>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-foreground">
          Se a diária sobe, o cliente reage
        </p>
        <Segmented
          label="Reação do cliente ao preço"
          value={String(sim.elasticidade)}
          onChange={(v) => set("elasticidade", +v)}
          options={reacoes.map((r) => ({ value: r.value, label: r.label }))}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          “Médio”: subir 10% vende ~4% menos (a Mini Van medida ficou perto disso).
        </p>
      </div>
    </div>
  );
}

/* Me ajude a montar ------------------------------------------------------------------------------- */

type Modo = "carros" | "orcamento" | "meta" | "trocar";

function Ajudante({
  calc,
  sim,
  setSim,
  precos,
  custos,
  cen,
  totalAtual,
}: {
  calc: Calculo;
  sim: Simulacao;
  setSim: (f: (s: Simulacao) => Simulacao) => void;
  precos: Map<string, number>;
  custos: (cat: string) => Custos;
  cen: Cenario;
  totalAtual: number;
}) {
  const [modo, setModo] = useState<Modo>("carros");
  const [valor, setValor] = useState("5");
  const [feito, setFeito] = useState<{ msg: string; antes: Record<string, number> } | null>(null);
  const [de, setDe] = useState(calc.cats[0]!);
  const [para, setPara] = useState(calc.cats[1] ?? calc.cats[0]!);
  const ctx = { ...calc, precos };
  const pr = premissasDe(sim);
  const v = num(valor);
  const montar = () => {
    let novo: Record<string, number> | null = null;
    if (modo === "trocar") {
      const n = Math.min(Math.max(0, Math.trunc(v)), calc.frota.get(de)! + (sim.extra[de] ?? 0));
      novo = { ...sim.extra, [de]: (sim.extra[de] ?? 0) - n, [para]: (sim.extra[para] ?? 0) + n };
    } else if (modo === "carros")
      novo = distribuir(ctx, pr, cen, { n: Math.max(0, Math.trunc(v)) }, sim.extra);
    else if (modo === "orcamento") novo = distribuir(ctx, pr, cen, { orcamento: v }, sim.extra);
    else {
      const r = carrosParaMeta(ctx, pr, cen, v, sim.extra, totalAtual);
      if (!r) {
        setFeito({
          msg: "Só com carro não chega: a procura de 2024–2026 não enche mais carros. Precisa de mais venda ou de diária maior.",
          antes: sim.extra,
        });
        return;
      }
      novo = { ...sim.extra };
      for (const [k, n] of Object.entries(r.porCat)) novo[k] = (novo[k] ?? 0) + n;
    }
    const diff = Object.fromEntries(
      Object.entries(novo).map(([k, n]) => [k, n - (sim.extra[k] ?? 0)]),
    );
    const antes = sim.extra;
    setSim((s) => ({ ...s, extra: novo! }));
    setFeito({
      msg: nomeMudanca(diff)
        ? `Pus ${nomeMudanca(diff)}.`
        : modo === "meta"
          ? "Já chega na meta com a simulação atual."
          : "Nenhum carro a mais rende alguma coisa nesse cenário.",
      antes,
    });
  };
  const rotulo = {
    trocar: "Quantos",
    carros: "Quantos carros",
    orcamento: "Orçamento (US$)",
    meta: `Faturar em ${ANO_PLANO} (US$)`,
  }[modo];
  return (
    <div className="rounded-xl border border-border p-4">
      <h3 className="text-lg font-semibold text-foreground">Me ajude a montar</h3>
      <p className="mb-4 text-sm text-muted-foreground">
        {modo === "trocar"
          ? "Vendo carros de uma categoria e compro o mesmo número de outra; o caixa estimado da venda abate o investimento."
          : `Ponho um carro por vez onde o próximo rende mais no ${NOMES[cen].toLowerCase()}, somando ao que já está na tabela.`}
      </p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          montar();
        }}
      >
        <Segmented
          label="Como montar"
          value={modo}
          onChange={(m) => {
            setModo(m);
            setValor(m === "carros" ? "5" : m === "trocar" ? "2" : "");
          }}
          options={[
            { value: "carros", label: "Tenho N carros" },
            { value: "orcamento", label: "Tenho um orçamento" },
            { value: "meta", label: "Quero faturar" },
            { value: "trocar", label: "Trocar" },
          ]}
        />
        {modo === "trocar" ? (
          <>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Vender
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
                value={de}
                onChange={(e) => setDe(e.target.value)}
              >
                {calc.cats.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <ArrowRightLeft aria-hidden className="mb-2.5 size-4 text-muted-foreground" />
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Comprar
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
                value={para}
                onChange={(e) => setPara(e.target.value)}
              >
                {calc.cats.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </>
        ) : null}
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {rotulo}
          <Input
            type="number"
            inputMode="numeric"
            className="h-9 w-40 tabular-nums"
            placeholder={modo === "orcamento" ? "200000" : modo === "meta" ? "2500000" : ""}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
          />
        </label>
        <Button
          type="submit"
          variant="outline"
          className="h-9"
          disabled={v <= 0 || (modo === "trocar" && de === para)}
        >
          {modo === "trocar" ? "Trocar" : "Montar"}
        </Button>
      </form>
      {modo === "trocar" && de !== para && v > 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Cada {de} vendido rende ~{usdCurto((custos(de).preco * custos(de).revendaPct) / 100)}{" "}
          (preço do novo × {custos(de).revendaPct}% de revenda, dos Custos da frota); cada {para}{" "}
          custa {usdCurto(custos(para).preco)}.
        </p>
      ) : null}
      {feito ? (
        <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground">
          {feito.msg}
          <button
            type="button"
            onClick={() => {
              setSim((s) => ({ ...s, extra: feito.antes }));
              setFeito(null);
            }}
            className="inline-flex min-h-9 items-center gap-1 font-medium text-link hover:underline"
          >
            <Undo2 aria-hidden className="size-4" /> Desfazer
          </button>
        </p>
      ) : null}
    </div>
  );
}

/* Mês a mês ---------------------------------------------------------------------------------------- */

function MesAMes({ calc, linhas, cen }: { calc: Calculo; linhas: Linha[]; cen: Cenario }) {
  const series: Serie[] = [
    ...CENARIOS.map((c) => ({ chave: c, rotulo: NOMES[c], cor: COR_CENARIO[c] })),
    {
      chave: "hoje",
      rotulo: `Frota de hoje (${NOMES[cen].toLowerCase()})`,
      cor: "var(--muted-foreground)",
    },
    {
      chave: "real",
      rotulo: "Já reservado",
      cor: "color-mix(in oklch, var(--muted-foreground) 45%, transparent)",
    },
  ];
  const { oculta, alternar } = useSeries(series);
  const mes = (f: (l: Linha) => number[], i: number) => linhas.reduce((s, l) => s + f(l)[i]!, 0);
  const dados = MESES.map((m, i) => ({
    m,
    pior: mes((l) => l.mesesCom.pior, i),
    ultimo: mes((l) => l.mesesCom.ultimo, i),
    melhor: mes((l) => l.mesesCom.melhor, i),
    hoje: mes((l) => l.mesesHoje[cen], i),
    real: calc.real[i],
  }));
  return (
    <section aria-label={`${ANO_PLANO} mês a mês`}>
      <Titulo ajuda={AJUDA.meses}>{ANO_PLANO} mês a mês</Titulo>
      <LegendaClicavel series={series} oculta={oculta} alternar={alternar} />
      <div className="mt-3 h-80">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={dados} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="m" {...axis} tickLine={false} axisLine={false} />
            <YAxis {...axis} tickLine={false} axisLine={false} width={56} tickFormatter={usdAxis} />
            <Tooltip
              contentStyle={tooltipStyle}
              itemStyle={{ color: "var(--popover-foreground)" }}
              formatter={(v: number, n: string) => [usd(v), n]}
            />
            <Bar
              dataKey="real"
              name="Já reservado"
              hide={oculta("real")}
              fill="var(--muted-foreground)"
              fillOpacity={0.3}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
            <Line
              dataKey="hoje"
              name={`Frota de hoje (${NOMES[cen].toLowerCase()})`}
              hide={oculta("hoje")}
              stroke="var(--muted-foreground)"
              strokeDasharray="5 4"
              strokeWidth={1.5}
              dot={false}
              isAnimationActive={false}
            />
            {CENARIOS.map((c) => (
              <Line
                key={c}
                dataKey={c}
                name={NOMES[c]}
                hide={oculta(c)}
                stroke={COR_CENARIO[c]}
                strokeWidth={c === cen ? 3 : 2}
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--background)" }}
                isAnimationActive={false}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Recolher rotulo="Ver em tabela">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm tabular-nums">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="py-2 pr-3 text-left font-medium">US$ mil</th>
                {MESES.map((m) => (
                  <th key={m} className="px-2 py-2 text-right font-medium">
                    {m}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {CENARIOS.map((c) => (
                <tr key={c}>
                  <td className="py-2 pr-3 text-muted-foreground">{NOMES[c]}</td>
                  {dados.map((d, i) => (
                    <td key={i} className="px-2 py-2 text-right">
                      {Math.round(d[c] / 1000).toLocaleString("pt-BR")}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <td className="py-2 pr-3 text-muted-foreground">Já reservado</td>
                {dados.map((d, i) => (
                  <td key={i} className="px-2 py-2 text-right">
                    {Math.round((d.real ?? 0) / 1000).toLocaleString("pt-BR")}
                    <span className="block text-xs text-muted-foreground">
                      {d.pior ? `${Math.round(((d.real ?? 0) / d.pior) * 100)}% do pior` : "—"}
                    </span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Recolher>
    </section>
  );
}

/* Cenários salvos ---------------------------------------------------------------------------------- */

function Salvos({
  atual,
  salvos,
  salvosErro,
  cen,
  preenchido,
  linhasDe,
  total,
  lucro,
  hojeTotal,
  abrir,
  apagar,
}: {
  atual: Simulacao;
  salvos: Salvo[];
  salvosErro: boolean;
  cen: Cenario;
  preenchido: boolean;
  linhasDe: (s: Simulacao) => Linha[];
  total: (c: Cenario, ls?: Linha[]) => number;
  lucro: (c: Cenario, ls?: Linha[]) => number;
  hojeTotal: number;
  abrir: (id: string) => void;
  apagar: (id: string) => void;
}) {
  const opcoes = [
    { id: "_hoje", nome: "Frota de hoje", dados: SIM_PADRAO, criado_em: "" },
    { id: "_atual", nome: "Na tela agora", dados: atual, criado_em: "" },
    ...salvos,
  ];
  const [a, setA] = useState("_atual");
  const [b, setB] = useState<string | null>(null);
  const idB = b ?? salvos[0]?.id ?? "_hoje";
  const achar = (id: string) => opcoes.find((o) => o.id === id) ?? opcoes[1]!;
  return (
    <section aria-label="Cenários salvos">
      <Titulo ajuda={AJUDA.salvos}>Cenários salvos</Titulo>
      {salvosErro ? (
        <p className="text-sm text-destructive">
          Não deu para ler os cenários salvos. Recarregue a página.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm tabular-nums">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Cenário</th>
                <th className="px-3 py-2 text-right font-medium">
                  Faturamento · {NOMES[cen].toLowerCase()}
                </th>
                <th className="px-3 py-2 text-right font-medium">Lucro a mais</th>
                <th className="py-2">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[
                { id: "_atual", nome: "Na tela agora", dados: atual, criado_em: "" },
                ...salvos,
              ].map((s) => {
                const ls = linhasDe({ ...SIM_PADRAO, ...s.dados });
                const t = total(cen, ls);
                const eAtual = s.id === "_atual";
                return (
                  <tr key={s.id} className={cn(eAtual && "bg-secondary/40")}>
                    <td className="py-3 pr-3">
                      <span className="font-medium text-foreground">{s.nome}</span>
                      <span className="block text-xs text-muted-foreground">
                        {nomeMudanca(s.dados.extra ?? {}) || "Frota de hoje"}
                        {s.dados.precoPct
                          ? ` · diária ${sinal(s.dados.precoPct)}${Math.abs(s.dados.precoPct)}%`
                          : ""}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <span className="text-foreground">{usdCurto(t)}</span>
                      {Math.round(t - hojeTotal) ? (
                        <span className="block text-xs text-muted-foreground">
                          {usdSinal(t - hojeTotal)}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-right text-foreground">
                      {preenchido ? usdSinal(lucro(cen, ls)) : "—"}
                    </td>
                    <td className="whitespace-nowrap py-3 text-right">
                      {!eAtual && (
                        <>
                          <Button variant="ghost" size="sm" onClick={() => abrir(s.id)}>
                            Abrir
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Copiar link de ${s.nome}`}
                            onClick={() => {
                              const u = new URL(window.location.href);
                              u.searchParams.set("cenario", s.id);
                              u.searchParams.set("aba", "simulador");
                              void navigator.clipboard.writeText(u.toString());
                            }}
                          >
                            <Link2 className="size-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Apagar ${s.nome}`}
                            onClick={() => apagar(s.id)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {salvos.length === 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              Nenhum cenário salvo ainda. Monte uma simulação e salve com um nome no quadro verde.
            </p>
          )}
        </div>
      )}
      <Comparar
        opcoes={opcoes}
        a={achar(a)}
        b={achar(idB)}
        setA={setA}
        setB={setB}
        cen={cen}
        preenchido={preenchido}
        linhasDe={linhasDe}
        lucro={lucro}
      />
    </section>
  );
}

/** Dois cenários lado a lado: o que muda por categoria e mês a mês (B − A). */
function Comparar({
  opcoes,
  a,
  b,
  setA,
  setB,
  cen,
  preenchido,
  linhasDe,
  lucro,
}: {
  opcoes: Salvo[];
  a: Salvo;
  b: Salvo;
  setA: (id: string) => void;
  setB: (id: string) => void;
  cen: Cenario;
  preenchido: boolean;
  linhasDe: (s: Simulacao) => Linha[];
  lucro: (c: Cenario, ls?: Linha[]) => number;
}) {
  const la = linhasDe({ ...SIM_PADRAO, ...a.dados });
  const lb = linhasDe({ ...SIM_PADRAO, ...b.dados });
  const meses = MESES.map((m, i) => ({
    m,
    d:
      lb.reduce((s, l) => s + l.mesesCom[cen][i]!, 0) -
      la.reduce((s, l) => s + l.mesesCom[cen][i]!, 0),
  }));
  const dif = meses.reduce((s, x) => s + x.d, 0);
  const cats = la
    .map((l, i) => ({ l, m: lb[i]! }))
    .filter(
      ({ l, m }) =>
        l.n !== m.n || l.entrada !== m.entrada || Math.round(l.com[cen]) !== Math.round(m.com[cen]),
    );
  const escolher = (rot: string, v: Salvo, set: (id: string) => void) => (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      {rot}
      <select
        className="h-9 max-w-56 rounded-md border border-input bg-background px-2 text-sm text-foreground"
        value={v.id}
        onChange={(e) => set(e.target.value)}
      >
        {opcoes.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nome}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="mt-10 rounded-xl border border-border p-4">
      <h3 className="text-lg font-semibold text-foreground">Comparar dois cenários</h3>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {escolher("A", a, setA)}
        {escolher("B", b, setB)}
      </div>
      {a.id === b.id ? (
        <p className="mt-4 text-sm text-muted-foreground">Escolha dois cenários diferentes.</p>
      ) : (
        <>
          <p className="mt-4 text-base text-foreground">
            No {NOMES[cen].toLowerCase()}, <strong>{b.nome}</strong> fatura{" "}
            <strong className="tabular-nums">{usdSinal(dif)}</strong> contra{" "}
            <strong>{a.nome}</strong>
            {preenchido ? (
              <>
                {" "}
                e dá{" "}
                <strong className="tabular-nums">
                  {usdSinal(lucro(cen, lb) - lucro(cen, la))}
                </strong>{" "}
                de lucro
              </>
            ) : null}
            .
          </p>
          <div className="mt-4 grid gap-8 lg:grid-cols-2">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Categoria</th>
                    <th className="px-2 py-2 text-right font-medium">A</th>
                    <th className="px-2 py-2 text-right font-medium">B</th>
                    <th className="py-2 pl-2 text-right font-medium">B − A no ano</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {cats.map(({ l, m }) => {
                    const desc = (x: Linha) =>
                      x.n ? `${sinal(x.n)}${Math.abs(x.n)} em ${MESES[x.entrada - 1]}` : "—";
                    return (
                      <tr key={l.cat}>
                        <td className="py-2 pr-3 font-medium text-foreground">{l.cat}</td>
                        <td className="px-2 py-2 text-right">{desc(l)}</td>
                        <td className="px-2 py-2 text-right">{desc(m)}</td>
                        <td className="py-2 pl-2 text-right font-semibold text-foreground">
                          {usdSinal(m.com[cen] - l.com[cen])}
                        </td>
                      </tr>
                    );
                  })}
                  {!cats.length ? (
                    <tr>
                      <td colSpan={4} className="py-2 text-muted-foreground">
                        Os carros são os mesmos; a diferença vem da diária.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">B − A, mês a mês (faturamento)</p>
              <div className="mt-2 h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={meses} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="m" {...axis} tickLine={false} axisLine={false} />
                    <YAxis
                      {...axis}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                      tickFormatter={usdAxis}
                    />
                    <ReferenceLine y={0} stroke="var(--muted-foreground)" />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      itemStyle={{ color: "var(--popover-foreground)" }}
                      labelFormatter={(m: string) =>
                        MESES_LONGOS[MESES.indexOf(m as (typeof MESES)[number])] ?? m
                      }
                      formatter={(v: number) => [usdSinal(v), "B − A"]}
                    />
                    <Bar dataKey="d" radius={[4, 4, 4, 4]} isAnimationActive={false}>
                      {meses.map((x) => (
                        <Cell
                          key={x.m}
                          fill={x.d >= 0 ? "var(--brand-vivid)" : "var(--muted-foreground)"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
