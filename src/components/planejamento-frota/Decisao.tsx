import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Minus, TrendingUp, TriangleAlert } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Titulo } from "@/components/dashboard/painel";
import { cn } from "@/lib/utils";
import {
  ANO_PLANO,
  MESES_MIN_HISTORICO,
  LUCRO_MIN_COMPRA,
  decidir,
  melhorMes,
  projetar,
  type Custos,
  type Decisao as Linha,
  type Veredito,
} from "@/lib/planejamento-frota";
import {
  MESES,
  MESES_LONGOS,
  PADRAO_CUSTO,
  SIM_PADRAO,
  listaMeses,
  num,
  premissasDe,
  usd,
  usdCurto,
  usdSinal,
  VEREDITO,
  ORDEM,
  custosDe,
  tom,
  type Calculo,
  type PremissasFrota,
} from "./comum";
import { Campo, Recolher } from "./pecas";

type Antecedencia = Map<string, { mediana: number | null; n: number; porMes: (number | null)[] }>;
type Passo = { cat: string; carros: number; mes: number; lucro: number; antes: number | null };
const CHAVE_VISTO = "planejamento-frota:decisao-vista";

const AJUDA = {
  lista:
    "Para cada categoria, olhando o próximo carro (e não a média da frota):\n• Comprar: dá pelo menos US$ 1.000/ano de lucro mesmo no pior ano.\n• Comprar com risco: só dá esse lucro se 2027 repetir 2026.\n• Vender: mesmo no melhor ano, tirar 1 carro perde menos faturamento do que ele custa para manter.\n• Resolver com preço: lotou em 2026, mas carro a mais não se paga; nos picos, subir a diária ou alugar carro.\n• Pouco histórico: menos de 6 meses de dados.\n“Vale até” = custo mensal máximo para o próximo carro ainda dar lucro.\nA lógica completa está na aba Documentação.",
  custos:
    "Preço: quanto custa um carro novo da categoria (começa na média do que a frota atual custou).\nCusto/mês: seguro, manutenção, financiamento, rastreador — tudo o que um carro custa por mês.\nRevenda e anos de uso: por quanto vende e depois de quanto tempo (depreciação de carro novo).\nUsado desvaloriza: quanto um carro que já está na frota perde por ano, em % do preço de um novo (custo de manter, usado para decidir venda).",
};

export function Decisao({
  calc,
  premissas,
  precoMedio,
  salvar,
  salvando,
  salvoEm,
  testar,
  antecedencia,
}: {
  calc: Calculo;
  premissas: PremissasFrota;
  precoMedio: Map<string, number>;
  salvar: (p: PremissasFrota) => void;
  salvando: boolean;
  salvoEm: string | null;
  testar: (extra: Record<string, number>, entrada: Record<string, number>) => void;
  antecedencia: Antecedencia | null;
}) {
  const [rascunho, setRascunho] = useState(premissas);
  useEffect(() => setRascunho(premissas), [premissas]);
  const mudou = JSON.stringify(rascunho) !== JSON.stringify(premissas);

  // A decisão usa o que está salvo: o rascunho só vale depois de salvar.
  const custos = custosDe(premissas, precoMedio);
  const preenchido = calc.cats.every((c) => (premissas.custos[c]?.custoMes ?? 0) > 0);
  const pr = premissasDe(SIM_PADRAO);
  const linhas = useMemo(
    () => decidir(calc, custos, pr, premissas.orcamento),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calc, premissas, precoMedio],
  );

  const plano = Object.fromEntries(linhas.filter((l) => l.carros).map((l) => [l.cat, l.carros]));
  // Cada compra/venda do plano entra no mês que deixa mais dinheiro no pior ano (o mesmo cenário do lucro da placa).
  const passos = linhas
    .filter((l) => preenchido && l.carros)
    .map((l): Passo => {
      const cu = custos(l.cat);
      const dep = (cu.preco * (1 - cu.revendaPct / 100)) / Math.max(1, cu.anosUso);
      const m = melhorMes(
        calc.h,
        l.cat,
        calc.refs.get(l.cat)!,
        calc.frota.get(l.cat)!,
        l.carros,
        pr,
        "pior",
        l.carros > 0 ? cu.custoMes + dep / 12 : l.custoManter / 12,
      );
      const a = antecedencia?.get(l.cat);
      return {
        cat: l.cat,
        carros: l.carros,
        mes: m.mes,
        lucro: m.valor,
        antes: a?.porMes[m.mes - 1] ?? a?.mediana ?? null,
      };
    });
  const entrada = Object.fromEntries(passos.map((p) => [p.cat, p.mes]));
  const fat = (extra: Record<string, number>) =>
    calc.cats.reduce(
      (s, c) =>
        s +
        projetar(
          calc.h,
          c,
          calc.refs.get(c)!,
          calc.frota.get(c)!,
          { extra: extra[c] ?? 0, entrada: entrada[c] ?? 1 },
          pr,
        ).ano.pior,
      0,
    );
  const investimento = linhas.reduce((s, l) => s + Math.max(0, l.carros) * custos(l.cat).preco, 0);
  const lucroPlano = passos.reduce((s, p) => s + p.lucro, 0);
  const maxVirada = Math.max(1, ...linhas.map((l) => l.viradaPior ?? l.viradaUltimo ?? 0));

  // O que mudou desde a última vez que esta tela foi aberta neste navegador.
  const atual = Object.fromEntries(
    linhas.map((l) => [
      l.cat,
      preenchido || l.veredito === "novo" ? `${l.veredito}:${l.carros}` : "sem-custo",
    ]),
  );
  const [visto, setVisto] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(CHAVE_VISTO) ?? "null") as Record<
        string,
        string
      > | null;
      if (v) setVisto(v);
      else localStorage.setItem(CHAVE_VISTO, JSON.stringify(atual));
    } catch {
      /* sem localStorage: sem aviso */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const mudancas = visto ? calc.cats.filter((c) => visto[c] != null && visto[c] !== atual[c]) : [];
  const entendi = () => {
    localStorage.setItem(CHAVE_VISTO, JSON.stringify(atual));
    setVisto(null);
  };

  return (
    <div className="space-y-14">
      {mudancas.length ? (
        <div
          role="status"
          className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-warning" />
          <div className="min-w-0 flex-1 text-sm text-foreground">
            <p className="font-semibold">A decisão mudou desde a sua última visita</p>
            <ul className="mt-1 space-y-0.5">
              {mudancas.map((c) => (
                <li key={c}>
                  <strong>{c}</strong>: {rotuloVisto(visto![c]!)} → {rotuloVisto(atual[c]!)}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-muted-foreground">
              Muda quando entra um mês novo de histórico, novas reservas ou outros custos. Lembrado
              só neste navegador.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={entendi}>
            Entendi
          </Button>
        </div>
      ) : null}
      <Placa
        preenchido={preenchido}
        linhas={linhas}
        investimento={investimento}
        orcamento={premissas.orcamento}
        lucro={lucroPlano}
        de={fat({})}
        para={fat(plano)}
        testar={() => testar(plano, entrada)}
        passos={passos}
      />

      <section aria-label="Categoria por categoria">
        <Titulo ajuda={AJUDA.lista}>Categoria por categoria</Titulo>
        <ul className="divide-y divide-border border-y border-border">
          {[...linhas]
            .sort((a, b) =>
              preenchido
                ? ORDEM.indexOf(a.veredito) - ORDEM.indexOf(b.veredito)
                : // Sem custos: da categoria que aguenta o carro mais caro para a que aguenta menos.
                  (b.viradaPior ?? b.viradaUltimo ?? -1) - (a.viradaPior ?? a.viradaUltimo ?? -1),
            )
            .map((l) => (
              <LinhaCategoria
                key={l.cat}
                l={l}
                frota={calc.frota.get(l.cat)!}
                preenchido={preenchido}
                passo={passos.find((p) => p.cat === l.cat) ?? null}
                maxVirada={maxVirada}
                alerta={calc.alertas.find((a) => a.cat === l.cat) ?? null}
              />
            ))}
        </ul>
      </section>

      <section aria-label="Custos da frota">
        <Titulo ajuda={AJUDA.custos}>Custos da frota</Titulo>
        {!preenchido && (
          <p className="mb-5 max-w-[75ch] rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground">
            Preencha o <strong>custo por mês</strong> de cada categoria e salve. Sem ele a tela não
            recomenda nada: dependendo do custo, a mesma categoria passa de “comprar” para “vender”.
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            salvar(rascunho);
          }}
        >
          <div className="max-w-5xl overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Categoria</th>
                  <th className="px-2 py-2 text-right font-medium">Preço do novo (US$)</th>
                  <th className="px-2 py-2 text-right font-medium">Custo/mês (US$)</th>
                  <th className="px-2 py-2 text-right font-medium">Revenda (%)</th>
                  <th className="px-2 py-2 text-right font-medium">Anos de uso</th>
                  <th className="py-2 pl-2 text-right font-medium">Usado desvaloriza (%/ano)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {calc.cats.map((cat) => {
                  const c = rascunho.custos[cat] ?? {};
                  const muda = (k: keyof typeof c, v: string) =>
                    setRascunho((r) => ({
                      ...r,
                      custos: {
                        ...r.custos,
                        [cat]: { ...r.custos[cat], [k]: v === "" ? null : num(v) },
                      },
                    }));
                  const campo = (
                    k: "preco" | "custoMes" | "revendaPct" | "anosUso" | "desvalUsadoPct",
                    ph: number | undefined,
                    rotulo: string,
                  ) => (
                    <Input
                      type="number"
                      inputMode="numeric"
                      aria-label={`${rotulo} — ${cat}`}
                      className={cn(
                        "ml-auto h-9 w-28 text-right tabular-nums",
                        k === "custoMes" && !(c.custoMes ?? 0) && "border-warning/60",
                      )}
                      placeholder={ph != null ? String(Math.round(ph)) : "preencher"}
                      value={c[k] ?? ""}
                      onChange={(e) => muda(k, e.target.value)}
                    />
                  );
                  return (
                    <tr key={cat}>
                      <td className="py-2 pr-3 font-medium text-foreground">{cat}</td>
                      <td className="px-2 py-2">{campo("preco", precoMedio.get(cat), "Preço")}</td>
                      <td className="px-2 py-2">{campo("custoMes", undefined, "Custo por mês")}</td>
                      <td className="px-2 py-2">
                        {campo("revendaPct", PADRAO_CUSTO.revendaPct, "Revenda")}
                      </td>
                      <td className="px-2 py-2">
                        {campo("anosUso", PADRAO_CUSTO.anosUso, "Anos de uso")}
                      </td>
                      <td className="py-2 pl-2">
                        {campo(
                          "desvalUsadoPct",
                          PADRAO_CUSTO.desvalUsadoPct,
                          "Desvalorização do usado",
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-6 flex flex-wrap items-end gap-4">
            <Campo rotulo="Orçamento para comprar carros em 2027 (US$)">
              <Input
                type="number"
                inputMode="numeric"
                className="w-56 tabular-nums"
                placeholder="sem limite"
                value={rascunho.orcamento ?? ""}
                onChange={(e) =>
                  setRascunho((r) => ({
                    ...r,
                    orcamento: e.target.value === "" ? null : num(e.target.value),
                  }))
                }
              />
            </Campo>
            <Button type="submit" disabled={!mudou || salvando}>
              {salvando ? "Salvando…" : "Salvar custos"}
            </Button>
            {mudou ? (
              <button
                type="button"
                className="min-h-9 text-sm font-medium text-link hover:underline"
                onClick={() => setRascunho(premissas)}
              >
                Desfazer
              </button>
            ) : salvoEm ? (
              <p className="text-sm text-muted-foreground">Salvo em {salvoEm}.</p>
            ) : null}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Campos vazios usam o valor em cinza. A recomendação muda só depois de salvar.
          </p>
        </form>
      </section>
    </div>
  );
}

/** A abertura: o plano numa frase (ou o pedido de preencher os custos). */
function Placa({
  preenchido,
  linhas,
  investimento,
  orcamento,
  lucro,
  de,
  para,
  testar,
  passos,
}: {
  preenchido: boolean;
  linhas: Linha[];
  investimento: number;
  orcamento: number | null;
  lucro: number;
  de: number;
  para: number;
  testar: () => void;
  passos: Passo[];
}) {
  if (!preenchido)
    return (
      <section aria-label="Recomendação" className="placa">
        <div className="px-3 py-3 sm:px-6 sm:py-5">
          <h2 className="max-w-[28ch] text-3xl font-bold leading-tight sm:text-5xl">
            Falta o custo dos carros para recomendar a frota de {ANO_PLANO}.
          </h2>
          <p className="mt-3 max-w-[70ch] text-base sm:text-lg">
            Comprar ou vender depende de quanto cada carro custa por mês. Enquanto isso, a lista
            abaixo mostra até quanto um carro a mais pode custar em cada categoria e ainda dar
            lucro.
          </p>
          <a
            href="#custos"
            onClick={(e) => {
              e.preventDefault();
              document
                .querySelector('[aria-label="Custos da frota"]')
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-[var(--brand-dark)] hover:bg-white/90"
          >
            Preencher custos <ArrowRight aria-hidden className="size-4" />
          </a>
        </div>
      </section>
    );
  const compras = linhas.filter((l) => l.carros > 0);
  const vendas = linhas.filter((l) => l.carros < 0);
  const soma = (ls: Linha[]) => ls.reduce((s, l) => s + Math.abs(l.carros), 0);
  const qtd = (n: number) => `${n} ${n === 1 ? "carro" : "carros"}`;
  const lista = (ls: Linha[]) =>
    ls
      .map((l) => `${Math.abs(l.carros)} ${l.cat}`)
      .join(", ")
      .replace(/, ([^,]*)$/, " e $1");
  const frase =
    compras.length || vendas.length
      ? [
          compras.length ? `comprar ${qtd(soma(compras))}` : "",
          vendas.length ? `vender ${qtd(soma(vendas))}` : "",
        ]
          .filter(Boolean)
          .join(" e ")
      : "manter a frota como está";
  const seguras = compras.filter((l) => l.veredito === "comprar");
  const arriscadas = compras.filter((l) => l.veredito === "comprar-risco");
  const detalhe = [
    seguras.length ? `Comprar ${lista(seguras)}.` : "",
    arriscadas.length ? `Com risco, só se 2027 repetir 2026: ${lista(arriscadas)}.` : "",
    vendas.length ? `Vender ${lista(vendas)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section aria-label="Recomendação" className="placa">
      <div className="px-3 py-3 sm:px-6 sm:py-5">
        <h2 className="max-w-[26ch] text-3xl font-bold leading-tight sm:text-5xl">
          Para {ANO_PLANO}: {frase}.
        </h2>
        {compras.length || vendas.length ? (
          <>
            <p className="mt-3 max-w-[70ch] text-base font-medium sm:text-lg">{detalhe}</p>
            <dl className="mt-6 grid gap-x-10 gap-y-4 border-t border-white/25 pt-4 sm:grid-cols-3">
              <div>
                <dt className="text-sm">Lucro a mais no pior ano</dt>
                <dd className="text-2xl font-bold tabular-nums sm:text-3xl">
                  {usdSinal(lucro)}/ano
                </dd>
              </div>
              {compras.length ? (
                <div>
                  <dt className="text-sm">
                    Investimento{orcamento ? ` (de ${usdCurto(orcamento)} disponíveis)` : ""}
                  </dt>
                  <dd className="text-2xl font-bold tabular-nums sm:text-3xl">
                    {usdCurto(investimento)}
                  </dd>
                </div>
              ) : null}
              {compras.length && investimento > 0 ? (
                <div>
                  <dt className="text-sm">Retorno sobre o investimento</dt>
                  <dd className="text-2xl font-bold tabular-nums sm:text-3xl">
                    {((lucro / investimento) * 100).toLocaleString("pt-BR", {
                      maximumFractionDigits: 1,
                    })}
                    % ao ano
                  </dd>
                </div>
              ) : null}
            </dl>
            <LinhaDoTempo passos={passos} />
            <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
              <p className="text-sm">
                Faturamento de {ANO_PLANO} no pior ano:{" "}
                <span className="font-semibold tabular-nums">{usdCurto(de)}</span> →{" "}
                <span className="text-lg font-bold tabular-nums">{usdCurto(para)}</span>
              </p>
              <button
                type="button"
                onClick={testar}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-[var(--brand-dark)] hover:bg-white/90"
              >
                Abrir o plano no simulador <ArrowRight aria-hidden className="size-4" />
              </button>
            </div>
          </>
        ) : (
          <p className="mt-3 max-w-[70ch] text-base sm:text-lg">
            Com os custos informados, nenhum carro a mais dá lucro no pior ano e nenhuma venda
            compensa no melhor.
          </p>
        )}
      </div>
    </section>
  );
}

function LinhaCategoria({
  l,
  frota,
  preenchido,
  passo,
  maxVirada,
  alerta,
}: {
  l: Linha;
  frota: number;
  preenchido: boolean;
  passo: Passo | null;
  maxVirada: number;
  alerta: { mes: string; ocupacao: number } | null;
}) {
  // Sem custos, o único veredito que vale é "Pouco histórico"; o resto mostra só até quanto o carro pode custar.
  const v = preenchido || l.veredito === "novo" ? VEREDITO[l.veredito] : null;
  const viradaMax = l.viradaPior ?? l.viradaUltimo;
  const Icone = v?.icone ?? (viradaMax != null ? TrendingUp : Minus);
  const meses = l.cheios.length ? listaMeses(l.cheios) : null;
  // Sem custos o número vai em destaque à direita; o texto fica só com o complemento.
  const complemento =
    l.viradaPior != null
      ? l.viradaUltimo != null && l.viradaUltimo > l.viradaPior + 20
        ? `Custo máximo para o próximo carro dar lucro no pior ano. Repetindo 2026, até ${usd(l.viradaUltimo)}/mês.`
        : "Custo máximo para o próximo carro dar lucro no pior ano."
      : l.viradaUltimo != null
        ? "Só dá lucro se 2027 repetir 2026; no pior ano, não se paga a nenhum custo."
        : "Um carro a mais não se paga nem custando zero por mês.";
  const virada =
    l.viradaPior != null
      ? `Vale comprar se o carro custar até ${usd(l.viradaPior)}/mês (pior ano)${l.viradaUltimo != null && l.viradaUltimo > l.viradaPior + 20 ? ` ou ${usd(l.viradaUltimo)} repetindo 2026` : ""}.`
      : l.viradaUltimo != null
        ? `Só se paga repetindo 2026, e custando até ${usd(l.viradaUltimo)}/mês.`
        : "Um carro a mais não se paga nem custando zero por mês.";
  const motivo: Record<Veredito, string> = {
    comprar: `O próximo carro dá ${usdSinal(l.lucroCompra.pior)}/ano mesmo no pior ano (${usdSinal(l.lucroCompra.melhor)} no melhor).`,
    "comprar-risco": `Dá ${usdSinal(l.lucroCompra.ultimo)}/ano se 2027 repetir 2026, mas ${usdSinal(l.lucroCompra.pior)} no pior ano.`,
    vender: `Mesmo no melhor ano, tirar 1 carro perde só ${usdCurto(l.perdaVenda.melhor)} de faturamento e economiza ${usdCurto(l.custoManter)} por ano.`,
    preco: `Lotou em ${meses ?? "picos"} de 2026, mas carro a mais dá ${usdSinal(l.lucroCompra.pior)}/ano no pior ano. Nos picos, subir a diária ou alugar carro.`,
    manter: `Carro a mais dá ${usdSinal(l.lucroCompra.pior)}/ano no pior ano, e vender um tira ${usdCurto(l.perdaVenda.melhor)} no melhor — mais que os ${usdCurto(l.custoManter)} que ele custa.`,
    novo: `Só ${l.mesesHistorico} ${l.mesesHistorico === 1 ? "mês" : "meses"} de histórico. Reavaliar com ${MESES_MIN_HISTORICO}.`,
  };
  return (
    // Celular: nome, número em destaque, detalhes. Tela larga: o número vai para a direita.
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-2 py-5 sm:grid-cols-[auto_minmax(0,1fr)_13rem] sm:gap-y-0">
      <span
        aria-hidden
        className={cn(
          "row-span-3 flex size-10 items-center justify-center rounded-full sm:row-span-2",
          v?.fundo ?? "bg-muted",
          v?.cor ?? "text-muted-foreground",
        )}
      >
        <Icone className="size-5" />
      </span>
      <p className="col-start-2 text-lg font-semibold leading-snug text-foreground">
        {l.cat}
        {v ? <span className={cn("ml-2 text-base font-semibold", v.cor)}>{v.rotulo}</span> : null}
      </p>
      <div className="col-start-2 row-start-3 min-w-0 sm:row-start-2">
        <p className="mt-1 max-w-[80ch] text-base text-muted-foreground">
          {v ? `${motivo[l.veredito]} ` : ""}
          {l.veredito === "novo" ? "" : v ? virada : complemento}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {frota} carros hoje
          {l.ocupMedia != null
            ? ` · ocupação média de 2026: ${Math.round(l.ocupMedia * 100)}%`
            : ""}
          {alerta
            ? ` · ${MESES_LONGOS[+alerta.mes.slice(5) - 1]} de ${alerta.mes.slice(0, 4)} já ${Math.round(alerta.ocupacao * 100)}% reservado`
            : ""}
        </p>
        {l.veredito !== "novo" ? (
          <Recolher rotulo="Por que essa decisão?" className="mt-1">
            <PorQue l={l} preenchido={preenchido} passo={passo} />
          </Recolher>
        ) : null}
      </div>
      {preenchido && l.carros !== 0 ? (
        <p className="col-start-2 row-start-2 text-left sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:text-right">
          <span className="block text-2xl font-bold tabular-nums text-foreground">
            {l.carros > 0 ? "+" : "−"}
            {Math.abs(l.carros)}
          </span>
          <span className="text-sm text-muted-foreground">
            {Math.abs(l.carros) === 1 ? "carro" : "carros"} no plano
            {passo ? `, ${l.carros > 0 ? "entra" : "sai"} em ${MESES_LONGOS[passo.mes - 1]}` : ""}
          </span>
        </p>
      ) : !preenchido && l.veredito !== "novo" ? (
        <div className="col-start-2 row-start-2 sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:text-right">
          <p className="text-xs text-muted-foreground">Comprar vale até</p>
          <p className="text-2xl font-bold tabular-nums text-foreground">
            {viradaMax != null ? (
              <>
                {usd(viradaMax)}
                <span className="text-sm font-medium text-muted-foreground">/mês</span>
              </>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </p>
          <span aria-hidden className="mt-1.5 block h-1.5 rounded-full bg-secondary">
            <span
              className="block h-full rounded-full"
              style={{
                width: `${((viradaMax ?? 0) / maxVirada) * 100}%`,
                background: l.viradaPior != null ? "var(--brand-vivid)" : tom(45),
              }}
            />
          </span>
        </div>
      ) : null}
    </li>
  );
}

const rotuloVisto = (v: string) => {
  if (v === "sem-custo") return "sem custos";
  const [ver, n] = v.split(":");
  const c = Number(n);
  return `${VEREDITO[ver as Veredito]?.rotulo ?? ver}${c ? ` ${c > 0 ? "+" : "−"}${Math.abs(c)}` : ""}`;
};

const dataAntes = (mes: number, dias: number) =>
  new Date(Date.UTC(ANO_PLANO, mes - 1, 1) - dias * 86_400_000).toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

/** O plano no calendário de 2027: a partir de quando cada carro está (ou deixa de estar) na frota. */
function LinhaDoTempo({ passos }: { passos: Passo[] }) {
  if (!passos.length) return null;
  return (
    <div className="mt-6 border-t border-white/25 pt-4">
      <p className="text-sm font-semibold">Quando, em {ANO_PLANO}</p>
      <div className="mt-3 space-y-3">
        {passos.map((p) => {
          const compra = p.carros > 0;
          const qtd = `${Math.abs(p.carros)} ${Math.abs(p.carros) === 1 ? "carro" : "carros"}`;
          return (
            <div key={p.cat} className="grid gap-x-4 gap-y-1 sm:grid-cols-[11rem_1fr]">
              <p className="text-sm font-medium">
                {compra ? "+" : "−"}
                {Math.abs(p.carros)} {p.cat}
              </p>
              <div>
                <ol
                  aria-label={`${compra ? "Comprar" : "Vender"} ${qtd} de ${p.cat}: ${compra ? "na frota a partir de" : "fora da frota a partir de"} ${MESES_LONGOS[p.mes - 1]}`}
                  className="grid grid-cols-12 gap-0.5"
                >
                  {MESES.map((m, i) => {
                    const naFrota = compra ? i + 1 >= p.mes : i + 1 < p.mes;
                    return (
                      <li key={m} className="text-center">
                        <span
                          aria-hidden
                          className={cn(
                            "block h-2.5 rounded-sm",
                            naFrota ? "bg-white" : "bg-white/15",
                            i + 1 === p.mes &&
                              "ring-2 ring-white ring-offset-1 ring-offset-[var(--brand-dark)]",
                          )}
                        />
                        <span
                          aria-hidden
                          className={cn(
                            "mt-1 block text-[11px]",
                            i + 1 === p.mes ? "font-bold" : "opacity-70",
                          )}
                        >
                          {m[0]}
                        </span>
                      </li>
                    );
                  })}
                </ol>
                <p className="mt-1 text-sm">
                  {compra
                    ? `Entra em ${MESES_LONGOS[p.mes - 1]}`
                    : `Sai em ${MESES_LONGOS[p.mes - 1]}`}
                  {p.antes != null
                    ? compra
                      ? ` · pôr à venda no HQ até ${dataAntes(p.mes, p.antes)} (as reservas chegam ~${Math.round(p.antes)} dias antes)`
                      : ` · parar de vender esses carros no HQ a partir de ${dataAntes(p.mes, p.antes)}`
                    : ""}
                  {" · "}
                  {usdSinal(p.lucro)} no ano
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Os três números que decidem o veredito, e o caminho para a conta inteira na Análise. */
function PorQue({ l, preenchido, passo }: { l: Linha; preenchido: boolean; passo: Passo | null }) {
  const itens = preenchido
    ? [
        {
          rotulo: "Comprar 1 carro, no pior ano",
          valor: `${usdSinal(l.lucroCompra.pior)}/ano`,
          regra: `≥ ${usd(LUCRO_MIN_COMPRA)} → comprar`,
          ok: l.lucroCompra.pior >= LUCRO_MIN_COMPRA,
        },
        {
          rotulo: "Comprar 1 carro, se 2027 repetir 2026",
          valor: `${usdSinal(l.lucroCompra.ultimo)}/ano`,
          regra: `≥ ${usd(LUCRO_MIN_COMPRA)} → comprar com risco`,
          ok: l.lucroCompra.ultimo >= LUCRO_MIN_COMPRA,
        },
        {
          rotulo: "Vender 1 carro, no melhor ano",
          valor: `perde ${usdCurto(l.perdaVenda.melhor)}, economiza ${usdCurto(l.custoManter)}`,
          regra: "perde menos do que economiza → vender",
          ok: l.perdaVenda.melhor < l.custoManter,
        },
      ]
    : [];
  return (
    <div className="max-w-[80ch]">
      {itens.length ? (
        <dl className="grid gap-3 sm:grid-cols-3">
          {itens.map((it) => (
            <div key={it.rotulo} className="rounded-lg border border-border px-3 py-2">
              <dt className="text-xs text-muted-foreground">{it.rotulo}</dt>
              <dd className="text-base font-semibold tabular-nums text-foreground">{it.valor}</dd>
              <dd className="text-xs text-muted-foreground">
                {it.ok ? "✓ " : "✗ "}
                {it.regra}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          Sem o custo por mês, a tela mostra só até quanto o carro pode custar.
        </p>
      )}
      <p className="mt-2 text-sm text-muted-foreground">
        {itens.length ? "A regra vai de cima para baixo: o primeiro ✓ decide." : ""}
        {passo
          ? ` No plano, ${passo.carros > 0 ? "entra" : "sai"} em ${MESES_LONGOS[passo.mes - 1]}: o mês que deixa mais dinheiro no pior ano.`
          : ""}{" "}
        <Link
          to="/planejamento-frota"
          search={{ aba: "analise", cat: l.cat }}
          className="font-medium text-link hover:underline"
        >
          Ver a conta do carro a mais na Análise →
        </Link>
      </p>
    </div>
  );
}
