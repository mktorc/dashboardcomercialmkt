import { Check, ListFilter } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface OpcaoFiltro<T extends string> {
  valor: T;
  rotulo: string;
  qtd?: number;
}

/** Cabeçalho de coluna com filtro embutido: o título vira o gatilho do menu. */
export function FiltroColuna<T extends string>({
  titulo,
  valor,
  opcoes,
  onChange,
}: {
  titulo: string;
  valor: T | "";
  opcoes: OpcaoFiltro<T>[];
  onChange: (v: T | "") => void;
}) {
  const ativo = opcoes.find((o) => o.valor === valor);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={`-mx-1.5 inline-flex items-center gap-1.5 rounded px-1.5 py-1 uppercase tracking-wide outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${ativo ? "bg-primary/15 text-foreground" : ""}`}
        aria-label={`Filtrar ${titulo}`}
      >
        {titulo}
        <ListFilter className={`size-3.5 ${ativo ? "text-primary" : "opacity-60"}`} />
        {ativo && (
          <span className="max-w-28 truncate normal-case tracking-normal text-primary">
            · {ativo.rotulo}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          Filtrar por {titulo.toLowerCase()}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {[{ valor: "" as const, rotulo: "Todos" } as OpcaoFiltro<T | "">, ...opcoes].map((o) => (
          <DropdownMenuItem
            key={o.valor || "todos"}
            onSelect={() => onChange(o.valor)}
            className="gap-2"
          >
            <Check className={`size-4 ${o.valor === valor ? "opacity-100" : "opacity-0"}`} />
            <span className="flex-1">{o.rotulo}</span>
            {o.qtd !== undefined && (
              <span className="tabular-nums text-xs text-muted-foreground">{o.qtd}</span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
