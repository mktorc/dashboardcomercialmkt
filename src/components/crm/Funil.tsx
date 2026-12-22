import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, CalendarClock, Clock, Hourglass, Plus, Search, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { colunas, diasDesde, fmtValor, norm, tarefasPorCard, type Oportunidade } from "@/lib/crm";
import { db, ok, useCardsAbertos, useEstrutura, useTarefasAbertas } from "./dados";
import { NovoCard } from "./NovoCard";

const POR_COLUNA = 40;

export function Funil({ onAbrir }: { onAbrir: (id: string) => void }) {
  const qc = useQueryClient();
  const est = useEstrutura();
  const [funilId, setFunilId] = useState<number | null>(null);
  const [busca, setBusca] = useState("");
  const [resp, setResp] = useState("todos");
  const [limite, setLimite] = useState<Record<number, number>>({});
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const [novoEm, setNovoEm] = useState<number | null>(null);

  const funil = funilId ?? est.data?.funis[0]?.id ?? null;
  const etapas = useMemo(
    () => (est.data?.etapas ?? []).filter((e) => e.funil_id === funil),
    [est.data, funil],
  );
  const etapaIds = useMemo(() => etapas.map((e) => e.id), [etapas]);
  const cards = useCardsAbertos(etapaIds);
  const tarefas = useTarefasAbertas();
  const contTarefas = useMemo(() => tarefasPorCard(tarefas.data ?? []), [tarefas.data]);

  const responsaveis = useMemo(
    () =>
      [...new Set((cards.data ?? []).map((c) => c.responsavel).filter(Boolean) as string[])].sort(),
    [cards.data],
  );
  const filtrados = useMemo(() => {
    const q = norm(busca);
    return (cards.data ?? []).filter(
      (c) =>
        (resp === "todos" || c.responsavel === resp) &&
        (!q ||
          norm(c.titulo).includes(q) ||
          norm(c.contato?.nome).includes(q) ||
          (c.contato?.telefone ?? "").includes(q) ||
          c.clickmassa_id === q),
    );
  }, [cards.data, busca, resp]);
  const cols = useMemo(() => colunas(etapas, filtrados), [etapas, filtrados]);

  const mover = useMutation({
    mutationFn: async ({ id, etapa }: { id: string; etapa: number }) =>
      ok(await db.from("crm_v2_oportunidades").update({ etapa_id: etapa }).eq("id", id)),
    onMutate: async ({ id, etapa }) => {
      const key = ["crm", "cards", etapaIds];
      await qc.cancelQueries({ queryKey: key });
      const antes = qc.getQueryData<Oportunidade[]>(key);
      qc.setQueryData<Oportunidade[]>(key, (l) =>
        l?.map((c) =>
          c.id === id ? { ...c, etapa_id: etapa, etapa_desde: new Date().toISOString() } : c,
        ),
      );
      return { antes, key };
    },
    onError: (e, _v, ctx) => {
      if (ctx) qc.setQueryData(ctx.key, ctx.antes);
      toast.error(`Não deu para mover o card: ${e instanceof Error ? e.message : e}`);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["crm", "cards"] }),
  });

  const soltar = (etapa: number) => {
    const card = cards.data?.find((c) => c.id === arrastando);
    setArrastando(null);
    setSobre(null);
    if (card && card.etapa_id !== etapa) mover.mutate({ id: card.id, etapa });
  };

  if (est.isLoading) return <Skeleton className="h-96 w-full" />;
  if (est.error) return <Erro e={est.error} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={String(funil ?? "")} onValueChange={(v) => setFunilId(Number(v))}>
          <SelectTrigger className="w-56" aria-label="Funil">
            <SelectValue placeholder="Funil" />
          </SelectTrigger>
          <SelectContent>
            {est.data?.funis.map((f) => (
              <SelectItem key={f.id} value={String(f.id)}>
                {f.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar cliente, telefone ou nº"
            className="pl-9"
          />
        </div>
        <Select value={resp} onValueChange={setResp}>
          <SelectTrigger className="w-48" aria-label="Responsável">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os responsáveis</SelectItem>
            {responsaveis.map((r) => (
              <SelectItem key={r} value={r}>
                {r}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="ml-auto text-sm tabular-nums text-muted-foreground">
          {filtrados.length} cards abertos
        </span>
      </div>

      {cards.error ? (
        <Erro e={cards.error} />
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-3">
          {cols.map(({ etapa, cards: lista, total }) => (
            <section
              key={etapa.id}
              aria-label={etapa.nome}
              onDragOver={(e) => {
                e.preventDefault();
                setSobre(etapa.id);
              }}
              onDragLeave={() => setSobre((s) => (s === etapa.id ? null : s))}
              onDrop={() => soltar(etapa.id)}
              className={`flex w-72 shrink-0 flex-col rounded-lg border bg-white transition-colors ${
                sobre === etapa.id ? "border-primary bg-primary/5" : ""
              }`}
            >
              <header className="space-y-1 border-b p-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="truncate text-sm font-semibold">{etapa.nome}</h3>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label={`Novo card em ${etapa.nome}`}
                    onClick={() => setNovoEm(etapa.id)}
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
                <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
                  <span className="rounded bg-[#e3f2fd] px-1.5 font-medium text-[#1976d2]">
                    {lista.length}
                  </span>
                  <span>{fmtValor(total)}</span>
                </div>
              </header>
              <div className="flex max-h-[calc(100vh-260px)] min-h-32 flex-col gap-2 overflow-y-auto p-2">
                {cards.isLoading && <Skeleton className="h-24 w-full" />}
                {lista.slice(0, limite[etapa.id] ?? POR_COLUNA).map((c) => (
                  <CardFunil
                    key={c.id}
                    c={c}
                    tarefas={contTarefas.get(c.id)}
                    arrastando={arrastando === c.id}
                    onDrag={() => setArrastando(c.id)}
                    onDragEnd={() => {
                      setArrastando(null);
                      setSobre(null);
                    }}
                    onAbrir={() => onAbrir(c.id)}
                  />
                ))}
                {lista.length > (limite[etapa.id] ?? POR_COLUNA) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setLimite((l) => ({
                        ...l,
                        [etapa.id]: (l[etapa.id] ?? POR_COLUNA) + POR_COLUNA,
                      }))
                    }
                  >
                    Mostrar mais ({lista.length - (limite[etapa.id] ?? POR_COLUNA)})
                  </Button>
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      <NovoCard
        etapaId={novoEm}
        etapas={etapas}
        onClose={() => setNovoEm(null)}
        onCriado={(id) => {
          setNovoEm(null);
          onAbrir(id);
        }}
      />
    </div>
  );
}

function CardFunil(p: {
  c: Oportunidade;
  tarefas: { pendentes: number; atrasadas: number } | undefined;
  arrastando: boolean;
  onDrag: () => void;
  onDragEnd: () => void;
  onAbrir: () => void;
}) {
  const { c } = p;
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        p.onDrag();
      }}
      onDragEnd={p.onDragEnd}
      onClick={p.onAbrir}
      className={`w-full space-y-2 rounded-md border bg-background p-3 text-left text-sm shadow-sm transition-opacity hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        p.arrastando ? "opacity-40" : ""
      }`}
    >
      <div>
        <div className="line-clamp-2 font-medium">{c.titulo}</div>
        {c.contato?.nome && c.contato.nome !== c.titulo && (
          <div className="truncate text-xs text-muted-foreground">{c.contato.nome}</div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold tabular-nums">{fmtValor(c.valor)}</span>
        <span className="flex gap-1 text-xs tabular-nums">
          {!!p.tarefas?.pendentes && (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5"
              title="Tarefas abertas"
            >
              <CalendarClock className="size-3" />
              {p.tarefas.pendentes}
            </span>
          )}
          {!!p.tarefas?.atrasadas && (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-destructive/10 px-1.5 py-0.5 text-destructive"
              title="Tarefas atrasadas"
            >
              <AlertCircle className="size-3" />
              {p.tarefas.atrasadas}
            </span>
          )}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="inline-flex min-w-0 items-center gap-1">
          <User className="size-3 shrink-0" />
          <span className="truncate">{c.responsavel ?? "Sem responsável"}</span>
        </span>
        <span className="inline-flex shrink-0 gap-2 tabular-nums">
          <span className="inline-flex items-center gap-0.5" title="Dias na etapa">
            <Clock className="size-3" />
            {diasDesde(c.etapa_desde)}d
          </span>
          <span className="inline-flex items-center gap-0.5" title="Dias aberto">
            <Hourglass className="size-3" />
            {diasDesde(c.criado_em)}d
          </span>
        </span>
      </div>
    </button>
  );
}

export function Erro({ e }: { e: unknown }) {
  return (
    <p className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
      Não deu para carregar: {e instanceof Error ? e.message : String(e)}
    </p>
  );
}
