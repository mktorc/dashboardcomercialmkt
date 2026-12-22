import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardCheck, ListTodo, Pin, Search, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GRUPOS, agruparTarefas, fmtData, norm, type Prioridade, type Tarefa } from "@/lib/crm";
import { db, ok, useTarefasAbertas } from "./dados";
import { Erro } from "./Funil";
import { CabecalhoPagina, Contador } from "./ListaCadastro";

const POR_GRUPO = 50;
const PRIORIDADE: Record<Prioridade, string> = { baixa: "Baixa", media: "Média", alta: "Alta" };

export function Tarefas({ onAbrir }: { onAbrir: (id: string) => void }) {
  const q = useTarefasAbertas();
  const [busca, setBusca] = useState("");
  const [resp, setResp] = useState("todos");
  const [limite, setLimite] = useState<Record<string, number>>({});

  const responsaveis = useMemo(
    () => [...new Set((q.data ?? []).map((t) => t.responsavel).filter(Boolean) as string[])].sort(),
    [q.data],
  );
  const grupos = useMemo(() => {
    const b = norm(busca);
    return agruparTarefas(
      (q.data ?? []).filter(
        (t) =>
          (resp === "todos" || t.responsavel === resp) &&
          (!b || norm(t.titulo).includes(b) || norm(t.oportunidade?.titulo).includes(b)),
      ),
    );
  }, [q.data, busca, resp]);

  if (q.error) return <Erro e={q.error} />;

  return (
    <div className="space-y-4">
      <section className="rounded-lg border bg-white">
        <CabecalhoPagina
          icone={ClipboardCheck}
          titulo="Tarefas"
          descricao="Central de Execução Comercial"
        >
          <Contador>
            <ListTodo className="size-3.5" /> {q.data?.length ?? 0} tarefas abertas
          </Contador>
        </CabecalhoPagina>
        <div className="flex flex-wrap items-center gap-2 p-4">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar tarefa ou card"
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
        </div>
        <div className="px-4 pb-4">
          <NovaTarefa />
        </div>
      </section>

      {q.isLoading && <Skeleton className="h-64 w-full" />}
      {GRUPOS.map(({ id, rotulo }) => {
        const lista = grupos[id];
        if (!lista.length) return null;
        const n = limite[id] ?? POR_GRUPO;
        return (
          <section key={id} className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              {rotulo}
              <span
                className={`rounded-full px-2 text-xs tabular-nums ${
                  id === "atrasadas"
                    ? "bg-destructive/10 text-destructive"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {lista.length}
              </span>
            </h3>
            {lista.slice(0, n).map((t) => (
              <LinhaTarefa key={t.id} t={t} onAbrir={onAbrir} atrasada={id === "atrasadas"} />
            ))}
            {lista.length > n && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLimite((l) => ({ ...l, [id]: n + POR_GRUPO }))}
              >
                Mostrar mais ({lista.length - n})
              </Button>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function LinhaTarefa({
  t,
  onAbrir,
  atrasada,
}: {
  t: Tarefa;
  onAbrir?: (id: string) => void;
  atrasada?: boolean;
}) {
  const qc = useQueryClient();
  const mudar = useMutation({
    mutationFn: async (patch: Partial<Tarefa> & { concluida_em?: string | null }) =>
      ok(await db.from("crm_v2_tarefas").update(patch).eq("id", t.id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm"] }),
    onError: (e) =>
      toast.error(`Não deu para salvar a tarefa: ${e instanceof Error ? e.message : e}`),
  });
  const vencida = atrasada ?? (!t.concluida && !!t.vence_em && new Date(t.vence_em) < new Date());

  return (
    <div
      className={`flex items-start gap-3 rounded-md border bg-background p-3 text-sm ${
        vencida
          ? "border-l-4 border-l-destructive"
          : t.priorizada
            ? "border-l-4 border-l-primary"
            : ""
      }`}
    >
      <Checkbox
        className="mt-0.5"
        checked={t.concluida}
        disabled={mudar.isPending}
        aria-label={t.concluida ? "Reabrir tarefa" : "Concluir tarefa"}
        onCheckedChange={(v) =>
          mudar.mutate({ concluida: !!v, concluida_em: v ? new Date().toISOString() : null })
        }
      />
      <div className="min-w-0 flex-1 space-y-1">
        <div className={`font-medium ${t.concluida ? "text-muted-foreground line-through" : ""}`}>
          {t.titulo}
          {t.prioridade !== "media" && (
            <span
              className={`ml-2 rounded px-1.5 py-0.5 text-xs font-normal ${
                t.prioridade === "alta"
                  ? "bg-destructive/10 text-destructive"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {PRIORIDADE[t.prioridade]}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className={`tabular-nums ${vencida ? "text-destructive" : ""}`}>
            {fmtData(t.vence_em)}
          </span>
          <span className="inline-flex items-center gap-1">
            <User className="size-3" />
            {t.responsavel ?? "Sem responsável"}
          </span>
          {onAbrir && t.oportunidade_id && (
            <button
              type="button"
              className="truncate text-primary hover:underline"
              onClick={() => onAbrir(t.oportunidade_id!)}
            >
              {t.oportunidade?.titulo ?? "Abrir card"}
            </button>
          )}
        </div>
      </div>
      {!t.concluida && (
        <Button
          variant="ghost"
          size="icon"
          className={`size-8 shrink-0 ${t.priorizada ? "text-primary" : "text-muted-foreground"}`}
          aria-label={t.priorizada ? "Tirar da prioridade" : "Priorizar"}
          aria-pressed={t.priorizada}
          onClick={() => mudar.mutate({ priorizada: !t.priorizada })}
        >
          <Pin className="size-4" />
        </Button>
      )}
    </div>
  );
}

/** Formulário em linha para criar tarefa (solta ou ligada a um card). */
export function NovaTarefa(p: {
  oportunidadeId?: string;
  contatoId?: string | null;
  responsavel?: string | null;
}) {
  const qc = useQueryClient();
  const [titulo, setTitulo] = useState("");
  const [quando, setQuando] = useState("");
  const [prioridade, setPrioridade] = useState<Prioridade>("media");
  const [resp, setResp] = useState(p.responsavel ?? "");

  const criar = useMutation({
    mutationFn: async () =>
      ok(
        await db.from("crm_v2_tarefas").insert({
          titulo: titulo.trim(),
          vence_em: quando ? new Date(quando).toISOString() : null,
          prioridade,
          responsavel: resp.trim() || null,
          oportunidade_id: p.oportunidadeId ?? null,
          contato_id: p.contatoId ?? null,
        }),
      ),
    onSuccess: () => {
      setTitulo("");
      setQuando("");
      setPrioridade("media");
      qc.invalidateQueries({ queryKey: ["crm"] });
    },
    onError: (e) =>
      toast.error(`Não deu para criar a tarefa: ${e instanceof Error ? e.message : e}`),
  });

  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-md border border-dashed p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (titulo.trim()) criar.mutate();
      }}
    >
      <Input
        aria-label="Nova tarefa"
        className="min-w-48 flex-1"
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        placeholder="Nova tarefa"
      />
      <Input
        aria-label="Prazo"
        type="datetime-local"
        className="w-52"
        value={quando}
        onChange={(e) => setQuando(e.target.value)}
      />
      <Select value={prioridade} onValueChange={(v) => setPrioridade(v as Prioridade)}>
        <SelectTrigger className="w-28" aria-label="Prioridade">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(PRIORIDADE) as Prioridade[]).map((k) => (
            <SelectItem key={k} value={k}>
              {PRIORIDADE[k]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        aria-label="Responsável"
        className="w-40"
        value={resp}
        onChange={(e) => setResp(e.target.value)}
        placeholder="Responsável"
      />
      <Button type="submit" disabled={!titulo.trim() || criar.isPending}>
        Adicionar
      </Button>
    </form>
  );
}
