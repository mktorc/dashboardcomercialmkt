import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Estado de carregamento das abas: diz o que está chegando e desenha o contorno do conteúdo. */
export function Carregando({ texto = "Carregando…" }: { texto?: string }) {
  return (
    <div className="space-y-4" role="status" aria-live="polite">
      <Card className="space-y-3 p-4">
        <p className="text-sm text-muted-foreground">{texto}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 bg-muted" />
          ))}
        </div>
      </Card>
      <Card className="space-y-2 p-4">
        <Skeleton className="h-5 w-48 bg-muted" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-8 bg-muted/70" />
        ))}
      </Card>
    </div>
  );
}
