import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { PeriodoPicker } from "@/components/PeriodoPicker";
import type { Filtros } from "@/lib/comissoes/types";

interface Props {
  filtros: Filtros;
  parceiros: string[];
  onChange: (f: Filtros) => void;
  padrao?: Filtros;
  /** Conteúdo extra alinhado à direita (ex.: alternador de visão). */
  children?: ReactNode;
}

const VAZIO: Filtros = { parceiro: "", reserva: "", dataInicio: "", dataFim: "" };
const campo =
  "h-9 rounded-md border border-border bg-card px-3 text-sm text-foreground shadow-sm transition-colors placeholder:text-muted-foreground hover:border-foreground/30 focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring";

export function FiltrosBar({ filtros, parceiros, onChange, padrao, children }: Props) {
  const set = (p: Partial<Filtros>) => onChange({ ...filtros, ...p });
  const base = padrao ?? VAZIO;
  const mudou = (Object.keys(base) as (keyof Filtros)[]).some((k) => filtros[k] !== base[k]);
  const invalido =
    !!filtros.dataInicio && !!filtros.dataFim && filtros.dataInicio > filtros.dataFim;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            inputMode="numeric"
            placeholder="Nº da reserva"
            aria-label="Buscar por nº da reserva"
            className={`${campo} w-44 pl-8`}
            value={filtros.reserva}
            onChange={(e) => set({ reserva: e.target.value })}
          />
        </div>
        <select
          aria-label="Parceiro"
          className={`${campo} max-w-56 pr-8`}
          value={filtros.parceiro}
          onChange={(e) => set({ parceiro: e.target.value })}
        >
          <option value="">Todos os parceiros</option>
          {parceiros.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <PeriodoPicker
          className="w-auto"
          inicio={filtros.dataInicio}
          fim={filtros.dataFim}
          onChange={(dataInicio, dataFim) => set({ dataInicio, dataFim })}
        />
        {mudou && (
          <button
            type="button"
            onClick={() => onChange(base)}
            className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
          >
            <X className="size-4" /> Limpar
          </button>
        )}
        {children && <div className="ml-auto flex items-center gap-2">{children}</div>}
      </div>
      {invalido && (
        <p className="text-sm text-destructive">A data inicial é posterior à data final.</p>
      )}
    </div>
  );
}
