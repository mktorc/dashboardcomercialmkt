import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, CircleHelp, Minus, TriangleAlert } from "lucide-react";
import { InfoPopover } from "@/components/dashboard/KpiCard";
import { cn } from "@/lib/utils";

/** Peças comuns aos painéis redesenhados (Comercial Operacional e Marketing). */
export function Titulo({
  children,
  nota,
  ajuda,
}: {
  children: ReactNode;
  nota?: string;
  ajuda?: string;
}) {
  return (
    <div className="mb-5">
      <h2 className="flex items-center gap-1.5 text-2xl font-bold text-foreground">
        {children}
        {ajuda ? (
          <InfoPopover icon={CircleHelp} ariaLabel="O que é este bloco" text={ajuda} />
        ) : null}
      </h2>
      {nota ? <p className="text-sm text-muted-foreground">{nota}</p> : null}
    </div>
  );
}

/** Diferença para a meta, com ícone: a cor nunca é o único sinal. */
export function Contra({ bom, children }: { bom: boolean; children: ReactNode }) {
  const Icone = bom ? Check : TriangleAlert;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap text-sm font-medium",
        bom ? "text-success" : "text-warning",
      )}
    >
      <Icone aria-hidden className="size-3.5 shrink-0" />
      {children}
    </span>
  );
}

/** Variação contra o período anterior: % para contagens, p.p. para taxas. */
export function DeltaBadge({
  current,
  previous,
  mode = "percent",
  invert = false,
  neutro = false,
  className = "",
}: {
  current: number | null | undefined;
  previous: number | null | undefined;
  mode?: "percent" | "pp";
  /** Cair é bom (custos como CPL e CAC): inverte as cores. */
  invert?: boolean;
  /** Subir ou cair não é bom nem ruim por si (ex.: investimento). */
  neutro?: boolean;
  className?: string;
}) {
  if (current == null || previous == null) return null;
  let diff: number;
  let text: string;
  if (mode === "pp") {
    diff = (current - previous) * 100;
    text = `${diff > 0 ? "+" : ""}${diff.toFixed(1).replace(".", ",")} p.p.`;
  } else {
    if (previous === 0) {
      if (current === 0) return null;
      diff = 1;
      text = "novo";
    } else {
      diff = ((current - previous) / previous) * 100;
      text = `${diff > 0 ? "+" : ""}${diff.toFixed(1).replace(".", ",")}%`;
    }
  }
  const flat = Math.abs(diff) < 0.05;
  const tone =
    flat || neutro
      ? "text-muted-foreground"
      : diff > 0 !== invert
        ? "text-success"
        : "text-destructive";
  const Arrow = flat ? Minus : diff > 0 ? ArrowUp : ArrowDown;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap text-sm font-medium ${tone} ${className}`}
    >
      <Arrow aria-hidden className="size-3.5" />
      {flat ? "estável" : text}
    </span>
  );
}
