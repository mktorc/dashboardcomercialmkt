import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, X } from "lucide-react";
import { Segmented } from "@/components/dashboard/Segmented";
import { cn } from "@/lib/utils";
import {
  ANOS,
  ANO_PLANO,
  CENARIOS,
  LUCRO_MIN_COMPRA,
  MESES_MIN_HISTORICO,
  contaCenario,
  custoManter,
  decaimento,
  decidir,
  melhorMes,
  proximoCarro,
  type Cenario,
  type Custos,
} from "@/lib/planejamento-frota";
import {
  MESES,
  MESES_LONGOS,
  NOMES,
  PADRAO_CUSTO,
  SIM_PADRAO,
  VEREDITO,
  corDias,
  listaMeses,
  premissasDe,
  tom,
  usd,
  usdCurto,
  usdSinal,
  type Calculo,
} from "./comum";

type Antecedencia = Map<string, { mediana: number | null; n: number; porMes: (number | null)[] }>;

const ULTIMO = ANOS[ANOS.length - 1]!;
const COR_ANO: Record<number, string> = {
  2024: tom(35),
  2025: tom(65),
  2026: "var(--brand-vivid)",
};
const CUSTO_EXEMPLO = 300;
const exato = (v: number) => `${v < 0 ? "−" : "+"}${usd(Math.abs(v))}`;
const CENS = CENARIOS.map((c) => ({ value: c, label: NOMES[c] }));

/**
 * A lógica como uma conta que o usuário percorre: escolhe categoria, cenário e custo, e cada passo mostra a regra com os números
 * de hoje. Repete as regras de src/lib/planejamento-frota.ts: mudou a lógica lá, mudar o texto aqui.
 */
export function Documentacao({
  calc,
  antecedencia,
  custos,
}: {
  calc: Calculo;
  antecedencia: Antecedencia | null;
  custos: (cat: string) => Custos;
}) {
  const pr = premissasDe(SIM_PADRAO);
  const cats = calc.cats.filter((c) => (calc.frota.get(c) ?? 0) > 0);
  // Começa na categoria que mais esgotou no pior ano: é a que tem mais conta para mostrar.
  const [cat, setCat] = useState(
    () =>
      [...cats].sort(
        (a, b) =>
          contaCenario(calc.h, b, calc.refs.get(b)!, "pior").dias -
          contaCenario(calc.h, a, calc.refs.get(a)!, "pior").dias,
      )[0] ?? "",
  );
  const [cen, setCen] = useState<Cenario>("pior");
  const [custoMes, setCustoMes] = useState<number | null>(null);
  const [passo, setPasso] = useState(0);
  if (!cat) return <p className="text-muted-foreground">Sem categorias com frota.</p>;

  const ref = calc.refs.get(cat)!;
  const frota = calc.frota.get(cat)!;
  const salvo = custos(cat).custoMes;
  const cm = custoMes ?? (salvo > 0 ? salvo : CUSTO_EXEMPLO);
  const cu: Custos = { ...custos(cat), custoMes: cm };
  const conta = contaCenario(calc.h, cat, ref, cen);
  const d = decidir({ ...calc, cats: [cat] }, () => cu, pr, null)[0]!;
  const dep = (cu.preco * (1 - cu.revendaPct / 100)) / Math.max(1, cu.anosUso);
  const custoAno = cm * 12 + dep;
  const proximos = [0, 1, 2, 3, 4, 5].map((k) => proximoCarro(calc.h, cat, ref, frota, k, pr, cen));
  const lucro = proximos[0]! - custoAno;
  const cenNome = NOMES[cen].toLowerCase();

  const passoFrota = () => {
    const max = Math.max(1, ...conta.meses.map((m) => m?.pv ?? 0));
    return (
      <>
        <Texto>
          Quanto um carro de {cat} faturou em cada mês. No {cenNome}, cada mês vem do ano em que{" "}
          {cen === "ultimo"
            ? `foi ${ULTIMO}`
            : `um carro ${cen === "melhor" ? "mais" : "menos"} faturou`}
          .
        </Texto>
        <Formula>faturamento do mês ÷ carros na frota no mês</Formula>
        <Meses
          valores={conta.meses.map((m) => m?.pv ?? null)}
          render={(v, i) => {
            const m = conta.meses[i];
            return (
              <span
                className="w-full rounded-t-[3px]"
                style={{
                  height: `${((v ?? 0) / max) * 100}%`,
                  background: m ? COR_ANO[m.ano] : undefined,
                }}
                title={m ? `${MESES_LONGOS[i]} de ${m.ano}: ${usd(v)}` : undefined}
              >
                <span className="sr-only">
                  {MESES_LONGOS[i]}: {m ? `${usd(v)} em ${m.ano}` : "sem dado"}
                </span>
              </span>
            );
          }}
          rodape={(i) => {
            const a = conta.meses[i]?.ano;
            return a ? `’${String(a).slice(2)}` : "·";
          }}
        />
        <Legenda itens={ANOS.map((a) => ({ cor: COR_ANO[a]!, rotulo: String(a) }))} />
        <Resultado>
          Somando os doze meses: <strong>{usd(conta.frota)}</strong> por carro no ano.
        </Resultado>
      </>
    );
  };

  const passoEsgotado = () => {
    return (
      <>
        <Texto>
          Dia esgotado é quando a ocupação chegou a 90% da frota. Só nesses dias um carro a mais
          teria cliente; nos outros, já havia carro parado. Os 90% vêm das propostas do Comercial: a
          partir daí a perda por &ldquo;Indisponibilidade de Calendário&rdquo; vai a 21–29%, três a
          quatro vezes o normal (7% com a frota até a metade). A partir de 70% já fica apertado: a
          conversão cai de ~20% para ~14%.
        </Texto>
        <Formula>
          carros alugados ≥ 90% da frota. Com {frota} carros: {Math.ceil(frota * 0.9)} ou mais
          alugados.
        </Formula>
        <Meses
          valores={conta.meses.map((m) => m?.esg ?? null)}
          altura="h-11"
          render={(v, i) => (
            <span
              className={cn(
                "grid h-full w-full place-items-center rounded-md text-xs font-medium tabular-nums",
                (v ?? 0) / 31 > 0.6 ? "text-[var(--background)]" : "text-foreground",
              )}
              style={{ background: v == null ? "transparent" : corDias(v) }}
            >
              {v ?? "·"}
              <span className="sr-only"> dias esgotados em {MESES_LONGOS[i]}</span>
            </span>
          )}
        />
        <Resultado>
          <strong>{conta.dias} dias esgotados</strong> no {cenNome}.
        </Resultado>
      </>
    );
  };

  const passoMais = () => {
    const max = Math.max(1, ...conta.meses.map((m) => m?.pv ?? 0));
    return (
      <>
        <Texto>
          O carro novo não fatura como a média: só aluga nos dias esgotados, e nunca mais do que um
          carro da frota fez no mês.
        </Texto>
        <Formula>dias esgotados × diária média do mês</Formula>
        <Meses
          valores={conta.meses.map((m) => m?.ganho ?? null)}
          render={(v, i) => {
            const m = conta.meses[i];
            return (
              <span
                className="relative h-full w-full"
                title={m ? `${m.esg} dias × ${usd(m.dm)} = ${usd(v)}` : undefined}
              >
                <span
                  className="absolute inset-x-0 bottom-0 rounded-t-[3px] bg-foreground/15"
                  style={{ height: `${((m?.pv ?? 0) / max) * 100}%` }}
                />
                <span
                  className="absolute inset-x-0 bottom-0 rounded-t-[3px] bg-[var(--brand-vivid)]"
                  style={{ height: `${((v ?? 0) / max) * 100}%` }}
                />
                <span className="sr-only">
                  {MESES_LONGOS[i]}: {m ? `${m.esg} dias × ${usd(m.dm)} = ${usd(v)}` : "sem dado"}
                </span>
              </span>
            );
          }}
        />
        <Legenda
          itens={[
            { cor: "var(--brand-vivid)", rotulo: "carro a mais" },
            {
              cor: "color-mix(in oklch, var(--foreground) 15%, transparent)",
              rotulo: "um carro da frota",
            },
          ]}
        />
        <Resultado>
          O 1º carro a mais faturaria <strong>{usd(proximos[0]!)}</strong> no ano. Cada um seguinte
          pega menos dias, porque o anterior já atendeu parte deles:
        </Resultado>
        <ol className="mt-3 grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-6">
          {proximos.map((v, i) => (
            <li key={i}>
              <span className="block text-xs text-muted-foreground">
                {i + 1}º carro · {Math.round(decaimento(i + 1) * 100)}%
              </span>
              <span className="font-semibold tabular-nums text-foreground">{usdCurto(v)}</span>
            </li>
          ))}
        </ol>
      </>
    );
  };

  const passoCusto = () => (
    <>
      <Texto>
        O custo de um carro novo no ano: o custo fixo de cada mês mais o quanto ele perde de valor.
      </Texto>
      <dl className="mt-5 divide-y divide-border text-sm">
        <Linha rotulo="Custo por mês × 12" conta={`${usd(cm)} × 12`} valor={usd(cm * 12)} />
        <Linha
          rotulo="Depreciação"
          conta={`${usd(cu.preco)} × (1 − ${cu.revendaPct}% de revenda) ÷ ${cu.anosUso} anos`}
          valor={usd(dep)}
        />
        <Linha rotulo="Custo no ano" valor={usd(custoAno)} forte />
      </dl>
      <Nota>
        {salvo > 0
          ? "O custo por mês é o preenchido na aba Decisão; mude acima para testar."
          : `O custo por mês desta categoria ainda não foi preenchido, então aqui vale US$ ${CUSTO_EXEMPLO} de exemplo. Sem ele, a aba Decisão não dá veredito: só mostra até quanto vale pagar.`}{" "}
        O preço do novo é a média do que a frota atual custou.
      </Nota>
    </>
  );

  const passoLucro = () => (
    <>
      <Texto>
        Faturamento do carro a mais menos o que ele custa. Abaixo de {usd(LUCRO_MIN_COMPRA)} por ano
        é empate, não decisão.
      </Texto>
      <table className="mt-5 w-full text-sm tabular-nums">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="pb-2 font-medium">Cenário</th>
            <th className="pb-2 text-right font-medium">Fatura</th>
            <th className="pb-2 text-right font-medium">Custa</th>
            <th className="pb-2 text-right font-medium">Lucro</th>
          </tr>
        </thead>
        <tbody>
          {CENARIOS.map((c) => {
            const l = d.lucroCompra[c];
            return (
              <tr key={c} className={cn("border-t border-border", c === cen && "font-semibold")}>
                <td className="py-2.5">{NOMES[c]}</td>
                <td className="py-2.5 text-right">{usd(l + custoAno)}</td>
                <td className="py-2.5 text-right">{usd(custoAno)}</td>
                <td className="py-2.5 text-right">
                  <span className="inline-flex items-center gap-1.5">
                    {usdSinal(l)}
                    {l >= LUCRO_MIN_COMPRA ? (
                      <Check className="h-3.5 w-3.5 text-success" aria-label="dá lucro" />
                    ) : (
                      <X className="h-3.5 w-3.5 text-muted-foreground" aria-label="não dá lucro" />
                    )}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Nota>
        O pior ano decide “Comprar”; o último, “Comprar com risco”. O melhor ano só entra para
        vender.
      </Nota>
    </>
  );

  const passoDecisao = () => {
    const regras: { v: keyof typeof VEREDITO; vale: boolean; texto: string }[] = [
      {
        v: "novo",
        vale: d.mesesHistorico < MESES_MIN_HISTORICO,
        texto: `Menos de ${MESES_MIN_HISTORICO} meses de histórico (tem ${d.mesesHistorico}).`,
      },
      {
        v: "comprar",
        vale: d.lucroCompra.pior >= LUCRO_MIN_COMPRA,
        texto: `Lucro no pior ano de pelo menos ${usdCurto(LUCRO_MIN_COMPRA)} (dá ${exato(d.lucroCompra.pior)}).`,
      },
      {
        v: "comprar-risco",
        vale: d.lucroCompra.ultimo >= LUCRO_MIN_COMPRA,
        texto: `Lucro no último ano de pelo menos ${usdCurto(LUCRO_MIN_COMPRA)} (dá ${exato(d.lucroCompra.ultimo)}).`,
      },
      {
        v: "vender",
        vale: frota > 1 && d.perdaVenda.melhor < d.custoManter,
        texto: `Mesmo no melhor ano, tirar 1 carro perde menos do que custa mantê-lo (perde ${usdCurto(d.perdaVenda.melhor)}, custa ${usdCurto(d.custoManter)}).`,
      },
      {
        v: "preco",
        vale: d.cheios.length > 0,
        texto: d.cheios.length
          ? `Passou de 90% de ocupação em ${listaMeses(d.cheios)} de ${ULTIMO}: subir a diária nos picos.`
          : `Algum mês de ${ULTIMO} acima de 90% de ocupação (nenhum passou).`,
      },
      { v: "manter", vale: true, texto: "Nenhuma das anteriores." },
    ];
    const decide = regras.findIndex((r) => r.vale);
    return (
      <>
        <Texto>As regras são lidas de cima para baixo. A primeira que vale decide.</Texto>
        <ol className="mt-5 space-y-1">
          {regras.map((r, i) => {
            const V = VEREDITO[r.v];
            const Icone = V.icone;
            return (
              <li
                key={r.v}
                className={cn(
                  "grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 rounded-lg px-3 py-2.5",
                  i === decide && V.fundo,
                  i > decide && "opacity-50",
                )}
              >
                {i < decide ? (
                  <X className="mt-0.5 h-4 w-4 text-muted-foreground" aria-label="não vale" />
                ) : (
                  <Icone className={cn("mt-0.5 h-4 w-4", V.cor)} aria-hidden />
                )}
                <div>
                  <span className={cn("font-medium", i === decide ? V.cor : "text-foreground")}>
                    {V.rotulo}
                    {i === decide ? <span className="sr-only"> (é a que decide)</span> : null}
                  </span>
                  <span className="block text-sm text-foreground/85">{r.texto}</span>
                </div>
              </li>
            );
          })}
        </ol>
      </>
    );
  };

  const passoPlano = () => {
    const n = Math.sign(d.carros);
    const c: Cenario = d.veredito === "comprar-risco" ? "ultimo" : "pior";
    const mes = n
      ? melhorMes(calc.h, cat, ref, frota, n, pr, c, n > 0 ? cm + dep / 12 : custoManter(cu) / 12)
          .mes
      : null;
    const a = antecedencia?.get(cat);
    const dias = mes ? (a?.porMes[mes - 1] ?? a?.mediana ?? null) : null;
    return (
      <>
        <Texto>
          {n > 0
            ? `Compra um carro por vez enquanto o próximo der pelo menos ${usdCurto(LUCRO_MIN_COMPRA)} de lucro e couber no orçamento da aba Decisão.`
            : n < 0
              ? "Vende um carro por vez enquanto o próximo ainda perder menos do que custa manter, até um terço da categoria."
              : "Sem compra nem venda, não há plano para esta categoria."}
        </Texto>
        {mes ? (
          <dl className="mt-5 divide-y divide-border text-sm">
            <Linha
              rotulo={n > 0 ? "Carros a comprar" : "Carros a vender"}
              valor={String(Math.abs(d.carros))}
              forte
            />
            <Linha
              rotulo={n > 0 ? "Melhor mês para o 1º chegar" : "Melhor mês para o 1º sair"}
              conta="o que deixa mais dinheiro no ano"
              valor={MESES_LONGOS[mes - 1]!}
            />
            {n > 0 && dias != null ? (
              <Linha
                rotulo="Pôr à venda no HQ"
                conta="metade das reservas chega com essa antecedência"
                valor={`${Math.round(dias)} dias antes`}
              />
            ) : null}
          </dl>
        ) : null}
        <Nota>
          Comprar em janeiro paga doze meses de custo; entrar logo antes do pico pode render mais. A
          aba Decisão testa os doze meses para cada carro do plano.
        </Nota>
      </>
    );
  };

  const nCarros = Math.abs(d.carros);
  const PASSOS = [
    { titulo: "Um carro da frota", valor: `${usdCurto(conta.frota)}/ano`, corpo: passoFrota },
    { titulo: "Dias esgotados", valor: `${conta.dias} dias`, corpo: passoEsgotado },
    { titulo: "O carro a mais", valor: `${usdCurto(proximos[0]!)}/ano`, corpo: passoMais },
    { titulo: "Quanto ele custa", valor: `${usdCurto(custoAno)}/ano`, corpo: passoCusto },
    { titulo: "Lucro", valor: usdSinal(lucro), corpo: passoLucro },
    { titulo: "A decisão", valor: VEREDITO[d.veredito].rotulo, corpo: passoDecisao },
    {
      titulo: "Quantos e quando",
      valor: d.carros
        ? `${d.carros > 0 ? "+" : "−"}${nCarros} carro${nCarros > 1 ? "s" : ""}`
        : "nenhum",
      corpo: passoPlano,
    },
  ];
  const atual = PASSOS[passo]!;

  return (
    <div className="pb-24">
      <header className="max-w-2xl">
        <h2 className="text-2xl font-bold text-foreground sm:text-3xl">Como a decisão é feita</h2>
        <p className="mt-2 text-base text-foreground/80">
          Escolha uma categoria e siga a conta, passo a passo, com os números de hoje.
        </p>
      </header>

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:gap-6">
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          Categoria
          <select
            value={cat}
            onChange={(e) => {
              setCat(e.target.value);
              setCustoMes(null);
            }}
            className="h-9 rounded-lg border border-border bg-secondary/50 px-3 text-sm text-foreground"
          >
            {cats.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          Cenário
          <Segmented label="Cenário" value={cen} onChange={setCen} options={CENS} />
        </div>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          <span>
            Custo por mês{" "}
            <strong className="font-semibold tabular-nums text-foreground">{usd(cm)}</strong>
            {custoMes == null ? (salvo > 0 ? " (salvo)" : " (exemplo)") : null}
          </span>
          <input
            type="range"
            min={0}
            max={800}
            step={10}
            value={cm}
            onChange={(e) => setCustoMes(Number(e.target.value))}
            className="h-9 w-full accent-[var(--brand-vivid)] sm:w-56"
          />
        </label>
      </div>

      <div className="mt-8 grid gap-x-12 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <ol aria-label="Passos da conta" className="space-y-1">
          {PASSOS.map((p, i) => (
            <li key={p.titulo}>
              <button
                type="button"
                aria-current={i === passo ? "step" : undefined}
                onClick={() => setPasso(i)}
                className={cn(
                  "grid min-h-12 w-full grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-3 py-2 text-left transition-colors",
                  i === passo ? "bg-secondary" : "hover:bg-secondary/50",
                )}
              >
                <span
                  className={cn(
                    "grid h-7 w-7 place-items-center rounded-full text-xs font-semibold tabular-nums",
                    i === passo
                      ? "bg-[var(--brand-vivid)] text-[var(--background)]"
                      : "bg-secondary text-muted-foreground",
                  )}
                >
                  {i + 1}
                </span>
                <span
                  className={cn(
                    "text-sm",
                    i === passo ? "font-semibold text-foreground" : "text-foreground/85",
                  )}
                >
                  {p.titulo}
                </span>
                <span className="text-sm tabular-nums text-foreground/85">{p.valor}</span>
              </button>
              {i === passo ? <div className="px-3 pb-6 pt-3 lg:hidden">{p.corpo()}</div> : null}
            </li>
          ))}
        </ol>

        <section aria-label={atual.titulo} className="hidden min-w-0 max-w-3xl lg:block">
          <p className="text-sm tabular-nums text-muted-foreground">
            Passo {passo + 1} de {PASSOS.length}
          </p>
          <h3 className="mt-1 text-2xl font-bold text-foreground">{atual.titulo}</h3>
          <div className="mt-3">{atual.corpo()}</div>
          <div className="mt-8 flex gap-3">
            {passo > 0 ? (
              <button
                type="button"
                onClick={() => setPasso(passo - 1)}
                className="inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden /> {PASSOS[passo - 1]!.titulo}
              </button>
            ) : null}
            {passo < PASSOS.length - 1 ? (
              <button
                type="button"
                onClick={() => setPasso(passo + 1)}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-secondary px-4 text-sm font-medium text-foreground hover:bg-secondary/70"
              >
                {PASSOS[passo + 1]!.titulo} <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </div>
        </section>
      </div>

      <section aria-label="Mais detalhes" className="mt-16 max-w-3xl">
        <h2 className="text-lg font-semibold text-foreground">Mais detalhes</h2>
        <div className="mt-3 divide-y divide-border border-y border-border">
          <Detalhe titulo="De onde vêm os números">
            <p>
              Do ritmo de ocupação da Precificação: por dia e categoria, a frota, os carros alugados
              e o valor das diárias. Entram {ANOS[0]} a {ULTIMO}; a frota de hoje é a do último dia
              publicado. Mês com menos de meio carro na frota fica de fora.
            </p>
            <p className="mt-2">
              A decisão conta o faturamento no mês em que o carro roda (por retirada). A Análise
              também mostra por criação, o mês em que a reserva foi feita, só para comparar.
            </p>
          </Detalhe>
          <Detalhe titulo="Pior, último e melhor ano">
            <p>
              {ANO_PLANO} ainda não aconteceu, então a tela monta três versões dele. Pior ano: cada
              mês no ano em que um carro faturou menos. Último: {ULTIMO} como foi. Melhor: cada mês
              no ano em que faturou mais. O pior é pessimista de propósito, porque cada mês pega o
              seu pior. Categoria com um ano só de dados tem os três iguais.
            </p>
          </Detalhe>
          <Detalhe titulo="Vender: o carro a menos">
            <p>
              Tirar um carro só perde faturamento nos dias em que ele estaria alugado: os dias em
              que os alugados passaram da frota menos 1. O custo comparado é o de manter um usado:
              custo por mês × 12 + preço do novo × {PADRAO_CUSTO.desvalUsadoPct}% de desvalorização
              por ano.
            </p>
          </Detalhe>
          <Detalhe titulo="O Simulador">
            <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">
              <li>Põe ou tira carros e escolhe o mês de entrada; mostra o efeito no ano.</li>
              <li>
                “Só quando faltou carro” usa a conta do passo 3; “como a média” supõe que o carro
                fature como um da frota (o teto).
              </li>
              <li>
                Diária 10% mais cara com a reação média (−0,4): vende uns 4% menos e fatura uns 5,6%
                mais.
              </li>
              <li>Na troca, vender rende preço do novo × revenda %, que abate as compras.</li>
              <li>Cenários salvos guardam as escolhas; a conta é refeita com os dados de hoje.</li>
            </ul>
          </Detalhe>
          <Detalhe titulo="O que é suposição">
            <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">
              <li>
                A queda de 20% por carro a mais: não há registro de cliente que ficou sem carro.
              </li>
              <li>
                O limite de 90% para dia esgotado: vale para todas as categorias até cada uma ter
                perdas por indisponibilidade suficientes para um número próprio.
              </li>
              <li>Os custos, enquanto não vierem do financeiro.</li>
              <li>O caixa da venda pela revenda %, sem olhar idade nem quilometragem.</li>
              <li>O aviso “a decisão mudou” fica guardado em cada navegador.</li>
            </ul>
          </Detalhe>
        </div>
      </section>
    </div>
  );
}

/** Doze colunas, uma por mês, com o rótulo embaixo. */
function Meses({
  valores,
  render,
  rodape,
  altura = "h-28",
}: {
  valores: (number | null)[];
  render: (v: number | null, i: number) => ReactNode;
  rodape?: (i: number) => string;
  altura?: string;
}) {
  return (
    <div className="mt-5 grid grid-cols-12 gap-1 sm:gap-1.5">
      {valores.map((v, i) => (
        <div key={i} className="flex flex-col items-center gap-1">
          <div className={cn("flex w-full items-end", altura)}>{render(v, i)}</div>
          <span className="text-xs text-muted-foreground">{MESES[i]![0]}</span>
          {rodape ? (
            <span className="text-xs tabular-nums text-muted-foreground">{rodape(i)}</span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function Legenda({ itens }: { itens: { cor: string; rotulo: string }[] }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {itens.map((i) => (
        <li key={i.rotulo} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.cor }} aria-hidden />
          {i.rotulo}
        </li>
      ))}
    </ul>
  );
}

function Texto({ children }: { children: ReactNode }) {
  return <p className="max-w-prose text-base text-foreground/90">{children}</p>;
}

function Formula({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 w-fit max-w-full rounded-lg bg-secondary/60 px-4 py-2.5 text-sm text-foreground">
      {children}
    </p>
  );
}

function Resultado({ children }: { children: ReactNode }) {
  return <p className="mt-5 max-w-prose text-base text-foreground">{children}</p>;
}

function Nota({ children }: { children: ReactNode }) {
  return <p className="mt-5 max-w-prose text-sm text-muted-foreground">{children}</p>;
}

function Linha({
  rotulo,
  conta,
  valor,
  forte,
}: {
  rotulo: string;
  conta?: string;
  valor: string;
  forte?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className={forte ? "font-semibold text-foreground" : "text-foreground"}>
        {rotulo}
        {conta ? <span className="block text-xs text-muted-foreground">{conta}</span> : null}
      </dt>
      <dd className={cn("tabular-nums text-foreground", forte && "font-semibold")}>{valor}</dd>
    </div>
  );
}

function Detalhe({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 text-base font-medium text-foreground [&::-webkit-details-marker]:hidden">
        {titulo}
        <ChevronDown
          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="max-w-prose pb-4 text-sm leading-relaxed text-foreground/85">{children}</div>
    </details>
  );
}
