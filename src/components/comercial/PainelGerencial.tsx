import { useState, type ReactNode } from "react";
import {
  Calculator,
  Check,
  ChevronDown,
  Gauge,
  Inbox,
  Minus,
  MessageCircleReply,
  Percent,
  TrendingDown,
  TriangleAlert,
  Car,
  Megaphone,
  Tags,
} from "lucide-react";
import { InfoPopover } from "@/components/dashboard/KpiCard";
import { DeltaBadge, Titulo } from "@/components/dashboard/painel";
import { brl, pct } from "@/lib/analytics";
import { vereditoSemana, type Semana } from "@/lib/semanas-comercial";
import type { AvisoComercial, TipoAviso } from "@/lib/avisos-comercial";
import { cn } from "@/lib/utils";

export type LinhaAnoPassado = {
  nome: string;
  atual: number | undefined;
  anterior: number | undefined;
  fmt: (v: number) => string;
  /** Taxas comparam em pontos percentuais; valores, em variação %. */
  modo?: "percent" | "pp";
  /** Cair é bom (desconto). */
  invert?: boolean;
  /** Últimos 12 meses, aberto ao clicar no indicador. */
  grafico?: ReactNode;
};

/** O que só o gestor vê: o período contra o mesmo período do ano passado, num placar só. */
export function ContraAnoPassado({ linhas }: { linhas: LinhaAnoPassado[] }) {
  const [aberta, setAberta] = useState<string | null>(linhas[0]?.nome ?? null);
  const grafico = linhas.find((l) => l.nome === aberta)?.grafico;
  const mesAMes = linhas.some((l) => l.grafico);
  return (
    <section>
      <Titulo
        ajuda={
          "Mesmos dias do ano anterior: o recorte de 1º a 15/12 compara com 1º a 15/12 do ano passado.\nOcupação compara os meses inteiros."
        }
        {...(mesAMes ? { nota: "Clique em um indicador para ver os últimos 12 meses." } : {})}
      >
        Contra o ano passado
      </Titulo>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full text-base">
          <thead className="text-sm text-muted-foreground">
            <tr className="border-b border-border">
              <th className="py-2 pl-4 text-left font-medium">Indicador</th>
              <th className="px-3 py-2 text-right font-medium">Este período</th>
              <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Ano passado</th>
              <th className="py-2 pl-3 pr-4 text-right font-medium">Variação</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => {
              const ativa = aberta === l.nome;
              return (
                <tr
                  key={l.nome}
                  onClick={l.grafico ? () => setAberta(ativa ? null : l.nome) : undefined}
                  className={cn(
                    "border-b border-border/60",
                    l.grafico && "cursor-pointer transition-colors hover:bg-card",
                    ativa && "bg-card",
                  )}
                >
                  <td className="py-4 pl-4 pr-2 font-semibold text-foreground">
                    {l.grafico ? (
                      <button
                        type="button"
                        aria-expanded={ativa}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAberta(ativa ? null : l.nome);
                        }}
                        className="inline-flex items-center gap-1.5 text-left"
                      >
                        {l.nome}
                        <ChevronDown
                          aria-hidden
                          className={cn(
                            "size-4 text-muted-foreground transition-transform duration-150",
                            ativa && "rotate-180",
                          )}
                        />
                      </button>
                    ) : (
                      l.nome
                    )}
                  </td>
                  <td className="px-3 py-4 text-right text-lg font-semibold tabular-nums text-foreground">
                    {l.atual === undefined ? "—" : l.fmt(l.atual)}
                  </td>
                  <td className="hidden px-3 py-4 text-right tabular-nums text-muted-foreground sm:table-cell">
                    {l.anterior === undefined ? "—" : l.fmt(l.anterior)}
                  </td>
                  <td className="py-4 pl-3 pr-4 text-right">
                    <DeltaBadge
                      current={l.atual}
                      previous={l.anterior}
                      mode={l.modo ?? "percent"}
                      invert={l.invert ?? false}
                    />
                    {l.anterior === undefined ? null : (
                      <span className="block text-sm tabular-nums text-muted-foreground sm:hidden">
                        {l.fmt(l.anterior)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {grafico ? <div className="mt-8">{grafico}</div> : null}
    </section>
  );
}

const ICONE: Record<TipoAviso, typeof Gauge> = {
  conversao: TrendingDown,
  equipe: TrendingDown,
  ritmo: Gauge,
  desconto: Percent,
  entrada: Inbox,
  resposta: MessageCircleReply,
  frota: Car,
  marketing: Megaphone,
  precificacao: Tags,
};
const VISIVEIS = 5;

/** O que foge do normal, do maior para o menor dinheiro em jogo. Sem nada, não aparece. */
export function MereceAtencao({ avisos }: { avisos: AvisoComercial[] }) {
  const [todos, setTodos] = useState(false);
  if (!avisos.length) return null;
  const lista = todos ? avisos : avisos.slice(0, VISIVEIS);
  return (
    <section aria-label="Merece atenção">
      <Titulo
        ajuda={
          "Só aparece o que foge do normal:\n• conversão de um vendedor ou da equipe que caiu além da oscilação comum, contra o período anterior;\n• vendedor cuja projeção do mês, no ritmo atual, fica abaixo de 85% da meta;\n• desconto médio acima do limite, com pelo menos 10 reservas;\n• entrada de oportunidades bem menor que no período anterior;\n• vendedor com 1ª resposta demorada: mediana acima de 15 min, ou 1 em cada 3 clientes esperando mais que isso (com pelo menos 10 atendimentos);\n• cotações que ficaram sem carro nas datas (Frota);\n• queda fora do normal no funil de Meta ou Google, a mesma conta da tela de Marketing;\n• sugestões urgentes paradas na fila de decisões da Precificação.\nA ordem é pelo dinheiro estimado em jogo; os avisos de outras áreas trazem o link para a tela onde se resolvem."
        }
      >
        Merece atenção
      </Titulo>
      <ul className="divide-y divide-border border-y border-border">
        {lista.map((a) => {
          const Icone = ICONE[a.tipo];
          return (
            <li
              key={`${a.tipo}-${a.quem ?? "equipe"}`}
              className="grid grid-cols-[auto_1fr] items-start gap-x-4 gap-y-2 py-5 sm:grid-cols-[auto_1fr_auto]"
            >
              <span
                aria-hidden
                className="flex size-10 items-center justify-center rounded-full bg-warning/15 text-warning"
              >
                <Icone className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-lg font-semibold leading-snug text-foreground">
                  {a.quem ?? "Equipe"}: {a.texto}
                </p>
                <p className="mt-1 max-w-[80ch] text-base text-muted-foreground">{a.detalhe}</p>
                {a.link ? (
                  <a
                    href={a.link.href}
                    className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-link hover:underline"
                  >
                    {a.link.texto}
                  </a>
                ) : null}
              </div>
              {a.emJogo > 0 ? (
                <p className="col-start-2 text-left sm:col-start-3 sm:text-right">
                  <span className="block text-xl font-semibold tabular-nums text-foreground">
                    ~{brl(a.emJogo)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                    em jogo
                    <InfoPopover
                      icon={Calculator}
                      ariaLabel={`De onde sai o valor em jogo: ${a.quem ?? "Equipe"}`}
                      text={a.conta}
                    />
                  </span>
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {avisos.length > VISIVEIS ? (
        <button
          type="button"
          onClick={() => setTodos(!todos)}
          className="mt-3 min-h-11 text-sm font-medium text-link hover:underline"
        >
          {todos ? "Mostrar só os principais" : `Mostrar todos (${avisos.length})`}
        </button>
      ) : null}
    </section>
  );
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Esta semana contra as anteriores: a conversão diz se a semana está boa ou ruim. */
export function SemanaASemana({ grupos }: { grupos: { nome: string; semanas: Semana[] }[] }) {
  const [escolhido, setEscolhido] = useState(0);
  const grupo = grupos[escolhido] ?? grupos[0];
  if (!grupo?.semanas.length) return null;
  const { semanas } = grupo;
  const v = vereditoSemana(semanas);
  const maior = Math.max(...semanas.map((s) => s.conversao), 0.0001);
  const frase = v
    ? {
        pior: {
          Icone: TriangleAlert,
          cor: "text-warning",
          texto: `Esta semana está pior: ${pct(v.p1)} das oportunidades viraram reserva, contra ${pct(v.p0)} nas 4 semanas anteriores.`,
        },
        melhor: {
          Icone: Check,
          cor: "text-success",
          texto: `Esta semana está melhor: ${pct(v.p1)} das oportunidades viraram reserva, contra ${pct(v.p0)} nas 4 semanas anteriores.`,
        },
        normal: {
          Icone: Minus,
          cor: "text-muted-foreground",
          texto: `Esta semana está dentro do normal: ${pct(v.p1)} de conversão, contra ${pct(v.p0)} nas 4 semanas anteriores.`,
        },
      }[v.tipo]
    : null;
  return (
    <section aria-label="Semana a semana">
      <Titulo
        ajuda={
          "Semanas de segunda a domingo, sempre as últimas 6, sem depender do período escolhido no topo.\nA semana só é chamada de melhor ou pior quando a conversão foge da oscilação comum contra as 4 semanas anteriores somadas. Com menos de 15 oportunidades na semana, não há veredito."
        }
      >
        Semana a semana
      </Titulo>
      <div role="group" aria-label="Ver semanas de" className="mb-5 flex flex-wrap gap-2">
        {grupos.map((g, i) => (
          <button
            key={g.nome}
            type="button"
            aria-pressed={i === escolhido}
            onClick={() => setEscolhido(i)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
              i === escolhido
                ? "border-transparent bg-[var(--brand-vivid)] text-black"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {g.nome}
          </button>
        ))}
      </div>
      {frase ? (
        <p className="mb-6 flex max-w-[80ch] items-start gap-2.5 text-lg font-semibold text-foreground">
          <frase.Icone aria-hidden className={cn("mt-1 size-5 shrink-0", frase.cor)} />
          {frase.texto}
        </p>
      ) : (
        <p className="mb-6 text-sm text-muted-foreground">
          Menos de 15 oportunidades nesta semana: ainda sem veredito.
        </p>
      )}
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full text-base">
          <thead className="text-sm text-muted-foreground">
            <tr className="border-b border-border">
              <th className="py-2 pl-4 text-left font-medium">Semana</th>
              <th className="px-3 py-2 text-right font-medium">Oportunidades</th>
              <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Reservas</th>
              <th className="px-3 py-2 text-left font-medium sm:w-[34%]">Conversão</th>
              <th className="hidden py-2 pl-3 pr-4 text-right font-medium md:table-cell">
                Faturamento
              </th>
            </tr>
          </thead>
          <tbody>
            {semanas.map((s, i) => (
              <tr key={s.inicio} className={cn("border-b border-border/60", i === 0 && "bg-card")}>
                <td className="py-4 pl-4 pr-2">
                  <span className="block font-semibold text-foreground">
                    {i === 0
                      ? "Esta semana"
                      : i === 1
                        ? "Semana passada"
                        : `${ddmm(s.inicio)}–${ddmm(s.fim)}`}
                  </span>
                  {i < 2 ? (
                    <span className="text-sm text-muted-foreground">
                      {ddmm(s.inicio)}–{ddmm(s.fim)}
                      {s.parcial ? `, ${s.dias} ${s.dias === 1 ? "dia" : "dias"} até hoje` : ""}
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-4 text-right tabular-nums text-foreground">
                  {s.oportunidades.toLocaleString("pt-BR")}
                  <span className="block text-sm text-muted-foreground">
                    {(s.oportunidades / s.dias).toLocaleString("pt-BR", {
                      maximumFractionDigits: 0,
                    })}{" "}
                    por dia
                  </span>
                </td>
                <td className="hidden px-3 py-4 text-right tabular-nums text-foreground sm:table-cell">
                  {s.reservas.toLocaleString("pt-BR")}
                </td>
                <td className="px-3 py-4">
                  <div className="flex items-center gap-3">
                    <span className="w-14 shrink-0 text-right font-semibold tabular-nums text-foreground">
                      {pct(s.conversao)}
                    </span>
                    <span
                      aria-hidden
                      className="hidden h-2.5 flex-1 rounded-full bg-muted sm:block"
                    >
                      <span
                        className={cn(
                          "block h-full rounded-full",
                          i === 0 ? "bg-[var(--brand-vivid)]" : "bg-muted-foreground/50",
                        )}
                        style={{ width: `${(s.conversao / maior) * 100}%` }}
                      />
                    </span>
                  </div>
                </td>
                <td className="hidden py-4 pl-3 pr-4 text-right tabular-nums text-foreground md:table-cell">
                  {brl(s.faturamento)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
