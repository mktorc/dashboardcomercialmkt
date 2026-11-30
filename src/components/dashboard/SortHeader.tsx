import { ArrowDown, ArrowUp, CircleHelp } from "lucide-react";
import { InfoPopover } from "@/components/dashboard/KpiCard";

export type SortState<K extends string> = { key: K; dir: 1 | -1 };

/** Cabeçalho de coluna ordenável com a interrogação que explica a coluna. */
export function SortHeader<K extends string>({
  k,
  label,
  help,
  sort,
  onSort,
  left,
  className = "",
}: {
  k: K;
  label: string;
  help?: string;
  sort: SortState<K>;
  onSort: (next: SortState<K>) => void;
  left?: boolean;
  className?: string;
}) {
  const active = sort.key === k;
  const Icon = sort.dir === -1 ? ArrowDown : ArrowUp;
  return (
    <th
      aria-sort={active ? (sort.dir === -1 ? "descending" : "ascending") : "none"}
      className={`whitespace-nowrap px-3 py-2.5 font-medium ${left ? "text-left" : "text-right"} ${className}`}
    >
      <span className={`inline-flex items-center gap-1 ${left ? "" : "flex-row-reverse"}`}>
        <button
          type="button"
          className={`inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            active ? "text-foreground" : ""
          }`}
          onClick={() => onSort({ key: k, dir: active ? ((sort.dir * -1) as 1 | -1) : -1 })}
        >
          {left ? null : (
            <Icon className={`size-3 ${active ? "opacity-100" : "opacity-0"}`} aria-hidden />
          )}
          {label}
          {left ? (
            <Icon className={`size-3 ${active ? "opacity-100" : "opacity-0"}`} aria-hidden />
          ) : null}
        </button>
        {help ? <InfoPopover icon={CircleHelp} ariaLabel={`O que é ${label}`} text={help} /> : null}
      </span>
    </th>
  );
}

export function sortRows<T, K extends keyof T & string>(rows: T[], sort: SortState<K>): T[] {
  return [...rows].sort((a, b) => {
    const va = a[sort.key] as unknown;
    const vb = b[sort.key] as unknown;
    // Vazio ("—") sempre no fim, em qualquer direção.
    if (va == null || vb == null) return (va == null ? 1 : 0) - (vb == null ? 1 : 0);
    const cmp =
      typeof va === "string" ? va.localeCompare(vb as string) : (va as number) - (vb as number);
    return cmp * sort.dir;
  });
}

/** Cor de identidade do canal (sempre acompanhada do nome escrito). */
export const channelColor = (canal: string) =>
  /meta/i.test(canal)
    ? "var(--chart-4)"
    : /google/i.test(canal)
      ? "var(--chart-3)"
      : "var(--muted-foreground)";
