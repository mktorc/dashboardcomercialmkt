import type { ReactNode } from "react";
import { Info, Inbox, Search } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { TableCell, TableRow } from "@/components/ui/table";

export const fmtDia = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
export const fmtHora = (d: string | null) =>
  d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";

/** Estado da automação, em palavras e em tom. */
export function estadoDe(cfg?: {
  ativo: boolean;
  modo_teste: boolean;
  teste_opportunity_ids: number[];
}) {
  if (!cfg) return { texto: "…", tom: "neutro" as const };
  if (!cfg.ativo) return { texto: "Desligada · só simula", tom: "neutro" as const };
  if (cfg.modo_teste)
    return {
      texto: `Modo teste · card ${cfg.teste_opportunity_ids.join(", ")}`,
      tom: "alerta" as const,
    };
  return { texto: "Ligada", tom: "ok" as const };
}

const PONTO = { neutro: "bg-muted-foreground/60", alerta: "bg-amber-500", ok: "bg-emerald-500" };
const PILULA = {
  neutro: "border-border bg-muted/60 text-muted-foreground",
  alerta: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  ok: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
};

export function Estado({ texto, tom }: { texto: string; tom: keyof typeof PONTO }) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-0.5 text-xs font-medium ${PILULA[tom]}`}
    >
      <span
        className={`size-1.5 rounded-full ${PONTO[tom]} ${tom === "ok" ? "animate-pulse" : ""}`}
      />
      {texto}
    </span>
  );
}

const TOM_NUM = {
  neutro: "text-foreground",
  info: "text-sky-700 dark:text-sky-400",
  alerta: "text-amber-700 dark:text-amber-400",
  ok: "text-emerald-700 dark:text-emerald-400",
};

/** Faixa de números: uma superfície, divisórias entre os itens. */
export function Numeros({
  itens,
}: {
  itens: { rotulo: string; valor: ReactNode; tom?: keyof typeof TOM_NUM; pequeno?: boolean }[];
}) {
  return (
    <Card className="grid grid-cols-2 divide-border overflow-hidden sm:grid-cols-4 sm:divide-x">
      {itens.map((i) => (
        <div key={i.rotulo} className="px-5 py-4">
          <p className="text-xs text-muted-foreground">{i.rotulo}</p>
          <p
            className={`mt-1.5 font-semibold tabular-nums tracking-tight ${TOM_NUM[i.tom ?? "neutro"]} ${
              i.pequeno ? "text-sm leading-7" : "text-3xl leading-none"
            }`}
          >
            {i.valor ?? "…"}
          </p>
        </div>
      ))}
    </Card>
  );
}

export function Busca({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Buscar nome ou nº do card"
        className="pl-9"
      />
    </div>
  );
}

export function Painel({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <Card className="space-y-5 p-5">
      <h2 className="text-sm font-semibold">{titulo}</h2>
      {children}
    </Card>
  );
}

export function Chave(p: {
  rotulo: string;
  ajuda: string;
  valor: boolean;
  desabilitado: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 has-[:disabled]:cursor-default">
      <span>
        <span className="block text-sm font-medium">{p.rotulo}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
          {p.ajuda}
        </span>
      </span>
      <Switch
        checked={p.valor}
        disabled={p.desabilitado}
        onCheckedChange={p.onChange}
        className="mt-0.5 shrink-0"
      />
    </label>
  );
}

export function Vazio({ colunas, texto }: { colunas: number; texto: string }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colunas} className="py-14 text-center text-sm text-muted-foreground">
        <Inbox className="mx-auto mb-2 size-6 opacity-40" />
        {texto}
      </TableCell>
    </TableRow>
  );
}

export function Card_({ nome, id }: { nome: string | null; id: string }) {
  return (
    <span className="flex flex-col">
      <span className="font-medium">{nome || "—"}</span>
      <span className="text-xs tabular-nums text-muted-foreground">#{id}</span>
    </span>
  );
}

/** Ícone de ajuda ao lado do título: o texto explicativo aparece ao passar o mouse ou focar. */
export function Ajuda({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger
          type="button"
          aria-label="Como funciona"
          className="rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Info className="size-4" />
        </TooltipTrigger>
        <TooltipContent side="bottom" align="start" className="max-w-sm text-xs leading-relaxed">
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
