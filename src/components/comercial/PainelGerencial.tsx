import { useState, type ReactNode } from "react";
import { ChevronDown, Gauge, Inbox, Percent, TrendingDown } from "lucide-react";
import { DeltaBadge, Titulo } from "@/components/dashboard/painel";
import { brl } from "@/lib/analytics";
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
          "Só aparece o que foge do normal:\n• conversão de um vendedor ou da equipe que caiu além da oscilação comum, contra o período anterior;\n• vendedor que, no ritmo atual, fecha o mês abaixo de 85% da meta;\n• desconto médio acima do limite, com pelo menos 10 reservas;\n• entrada de oportunidades bem menor que no período anterior.\nA ordem é pelo dinheiro estimado em jogo."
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
              </div>
              <p className="col-start-2 text-left sm:col-start-3 sm:text-right">
                <span className="block text-xl font-semibold tabular-nums text-foreground">
                  ~{brl(a.emJogo)}
                </span>
                <span className="text-sm text-muted-foreground">em jogo</span>
              </p>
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
