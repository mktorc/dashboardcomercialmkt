import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import type { Serie } from "./series";

export function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <Label className="space-y-1 text-xs text-muted-foreground">
      <span className="block">{rotulo}</span>
      {children}
    </Label>
  );
}

export function Recolher({
  rotulo,
  children,
  className = "mt-4",
}: {
  rotulo: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Collapsible className={className}>
      <CollapsibleTrigger className="group inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-link hover:underline">
        {rotulo}
        <ChevronDown
          aria-hidden
          className="size-4 transition-transform group-data-[state=open]:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function LegendaClicavel({
  series,
  oculta,
  alternar,
}: {
  series: Serie[];
  oculta: (k: string) => boolean;
  alternar: (k: string) => void;
}) {
  return (
    <div role="group" aria-label="Mostrar ou esconder linhas" className="flex flex-wrap gap-1.5">
      {series.map((s) => {
        const off = oculta(s.chave);
        return (
          <button
            key={s.chave}
            type="button"
            aria-pressed={!off}
            onClick={() => alternar(s.chave)}
            className={cn(
              "inline-flex min-h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              off
                ? "border-border text-muted-foreground line-through decoration-muted-foreground/60"
                : "border-border bg-secondary/60 text-foreground hover:bg-secondary",
            )}
          >
            <span
              aria-hidden
              className="h-2.5 w-2.5 rounded-full"
              style={{
                background: off ? "transparent" : s.cor,
                boxShadow: `inset 0 0 0 1.5px ${s.cor}`,
              }}
            />
            {s.rotulo}
          </button>
        );
      })}
      <span className="self-center pl-1 text-xs text-muted-foreground">clique para esconder</span>
    </div>
  );
}
