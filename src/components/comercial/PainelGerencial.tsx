import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { DeltaBadge, Titulo } from "@/components/dashboard/painel";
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
