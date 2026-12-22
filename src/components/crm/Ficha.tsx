import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Phone, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  diasDesde,
  fmtData,
  fmtValor,
  type Oportunidade,
  type StatusOport,
  type Tarefa,
} from "@/lib/crm";
import { CAMPOS_CARD, CAMPOS_TAREFA, db, ok, useEstrutura } from "./dados";
import { LinhaTarefa, NovaTarefa } from "./Tarefas";
import { Conversa } from "./Conversa";

type Registro = {
  id: number;
  tipo: string;
  texto: string;
  autor: string | null;
  criado_em: string;
};

const STATUS: Record<StatusOport, string> = { open: "Aberto", won: "Ganho", lost: "Perdido" };

export function Ficha({ id, onClose }: { id: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const est = useEstrutura();
  const card = useQuery({
    queryKey: ["crm", "card", id],
    enabled: !!id,
    queryFn: async () =>
      ok(
        await db.from("crm_v2_oportunidades").select(CAMPOS_CARD).eq("id", id).single(),
      ) as Oportunidade,
  });
  const tarefas = useQuery({
    queryKey: ["crm", "tarefas-card", id],
    enabled: !!id,
    queryFn: async () =>
      ok(
        await db
          .from("crm_v2_tarefas")
          .select(CAMPOS_TAREFA)
          .eq("oportunidade_id", id)
          .order("concluida")
          .order("vence_em", { ascending: true, nullsFirst: false }),
      ) as unknown as Tarefa[],
  });
  const registros = useQuery({
    queryKey: ["crm", "registros", id],
    enabled: !!id,
    queryFn: async () =>
      ok(
        await db
          .from("crm_v2_registros")
          .select("id,tipo,texto,autor,criado_em")
          .eq("oportunidade_id", id)
          .order("criado_em", { ascending: false }),
      ) as Registro[],
  });

  const c = card.data;
  const [form, setForm] = useState({
    titulo: "",
    valor: "",
    responsavel: "",
    previsao: "",
    descricao: "",
  });
  const [nota, setNota] = useState("");
  useEffect(() => {
    if (c)
      setForm({
        titulo: c.titulo,
        valor: String(c.valor ?? 0),
        responsavel: c.responsavel ?? "",
        previsao: c.previsao ?? "",
        descricao: c.descricao ?? "",
      });
  }, [c]);

  const atualizar = useMutation({
    mutationFn: async (patch: Record<string, unknown>) =>
      ok(await db.from("crm_v2_oportunidades").update(patch).eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm"] }),
    onError: (e) => toast.error(`Não deu para salvar: ${e instanceof Error ? e.message : e}`),
  });
  const anotar = useMutation({
    mutationFn: async () =>
      ok(
        await db.from("crm_v2_registros").insert({
          oportunidade_id: id,
          contato_id: c?.contato_id,
          tipo: "nota",
          texto: nota.trim(),
        }),
      ),
    onSuccess: () => {
      setNota("");
      qc.invalidateQueries({ queryKey: ["crm", "registros", id] });
    },
    onError: (e) =>
      toast.error(`Não deu para salvar a nota: ${e instanceof Error ? e.message : e}`),
  });

  const etapas = est.data?.etapas.filter(
    (e) => e.funil_id === est.data?.etapas.find((x) => x.id === c?.etapa_id)?.funil_id,
  );
  const mudou =
    !!c &&
    (form.titulo !== c.titulo ||
      Number(form.valor.replace(",", ".")) !== Number(c.valor) ||
      form.responsavel !== (c.responsavel ?? "") ||
      form.previsao !== (c.previsao ?? "") ||
      form.descricao !== (c.descricao ?? ""));

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-5xl">
        {!c ? (
          <div className="space-y-3 pt-8">
            <Skeleton className="h-8 w-1/2" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <div className="space-y-5">
            <SheetHeader className="space-y-1 pr-8 text-left">
              <SheetTitle className="flex flex-wrap items-center gap-2">
                {c.titulo}
                <Badge
                  variant={
                    c.status === "open"
                      ? "secondary"
                      : c.status === "won"
                        ? "default"
                        : "destructive"
                  }
                >
                  {STATUS[c.status]}
                </Badge>
              </SheetTitle>
              <SheetDescription>
                {c.clickmassa_id ? `ClickMassa #${c.clickmassa_id} · ` : ""}Criado em{" "}
                {fmtData(c.criado_em)}
              </SheetDescription>
            </SheetHeader>

            {/* Etapas: clicar move o card (igual à barra do ClickMassa) */}
            <ol className="flex overflow-x-auto rounded-md border text-xs font-medium">
              {etapas?.map((e) => {
                const atual = e.id === c.etapa_id;
                return (
                  <li key={e.id} className="min-w-28 flex-1 border-r last:border-r-0">
                    <button
                      type="button"
                      disabled={atual || atualizar.isPending}
                      onClick={() => atualizar.mutate({ etapa_id: e.id })}
                      className={`h-full w-full px-3 py-2 transition-colors ${
                        atual ? "bg-primary text-primary-foreground" : "hover:bg-muted"
                      }`}
                    >
                      {e.nome}
                    </button>
                  </li>
                );
              })}
            </ol>

            <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
              <aside className="space-y-4">
                <div className="rounded-md border bg-muted/40 p-3 text-sm">
                  <div className="font-medium">{c.contato?.nome ?? "Sem contato vinculado"}</div>
                  {c.contato?.telefone && (
                    <a
                      href={`https://wa.me/${c.contato.telefone.replace(/\D/g, "")}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                    >
                      <Phone className="size-3" /> {c.contato.telefone}
                    </a>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <dt className="text-muted-foreground">Dias na etapa</dt>
                  <dd className="text-right tabular-nums">{diasDesde(c.etapa_desde)}</dd>
                  <dt className="text-muted-foreground">Dias aberto</dt>
                  <dd className="text-right tabular-nums">{diasDesde(c.criado_em)}</dd>
                  <dt className="text-muted-foreground">Valor</dt>
                  <dd className="text-right tabular-nums">{fmtValor(c.valor)}</dd>
                </dl>
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    atualizar.mutate(
                      {
                        titulo: form.titulo.trim() || c.titulo,
                        valor: Number(form.valor.replace(",", ".")) || 0,
                        responsavel: form.responsavel.trim() || null,
                        previsao: form.previsao || null,
                        descricao: form.descricao.trim() || null,
                      },
                      { onSuccess: () => toast.success("Card salvo.") },
                    );
                  }}
                >
                  <Campo id="f-titulo" rotulo="Título">
                    <Input
                      id="f-titulo"
                      value={form.titulo}
                      onChange={(e) => setForm({ ...form, titulo: e.target.value })}
                    />
                  </Campo>
                  <div className="grid grid-cols-2 gap-3">
                    <Campo id="f-valor" rotulo="Valor (US$)">
                      <Input
                        id="f-valor"
                        inputMode="decimal"
                        value={form.valor}
                        onChange={(e) => setForm({ ...form, valor: e.target.value })}
                      />
                    </Campo>
                    <Campo id="f-prev" rotulo="Previsão">
                      <Input
                        id="f-prev"
                        type="date"
                        value={form.previsao}
                        onChange={(e) => setForm({ ...form, previsao: e.target.value })}
                      />
                    </Campo>
                  </div>
                  <Campo id="f-resp" rotulo="Responsável">
                    <Input
                      id="f-resp"
                      value={form.responsavel}
                      onChange={(e) => setForm({ ...form, responsavel: e.target.value })}
                    />
                  </Campo>
                  <Campo id="f-desc" rotulo="Descrição">
                    <Textarea
                      id="f-desc"
                      rows={3}
                      value={form.descricao}
                      onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                    />
                  </Campo>
                  <Button
                    type="submit"
                    size="sm"
                    className="w-full"
                    disabled={!mudou || atualizar.isPending}
                  >
                    Salvar alterações
                  </Button>
                </form>
                <div className="flex gap-2">
                  {c.status === "open" ? (
                    <>
                      <Button
                        variant="outline"
                        className="flex-1 border-green-600/40 text-green-700 hover:bg-green-50"
                        onClick={() => atualizar.mutate({ status: "won" })}
                      >
                        <ThumbsUp className="mr-1 size-4" /> Ganhar
                      </Button>
                      <Button
                        variant="outline"
                        className="flex-1 border-destructive/40 text-destructive hover:bg-destructive/5"
                        onClick={() => atualizar.mutate({ status: "lost" })}
                      >
                        <ThumbsDown className="mr-1 size-4" /> Perder
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => atualizar.mutate({ status: "open" })}
                    >
                      <RotateCcw className="mr-1 size-4" /> Reabrir
                    </Button>
                  )}
                </div>
              </aside>

              <Tabs defaultValue="conversa">
                <TabsList>
                  <TabsTrigger value="conversa">Conversa</TabsTrigger>
                  <TabsTrigger value="tarefas">
                    Tarefas ({tarefas.data?.filter((t) => !t.concluida).length ?? 0})
                  </TabsTrigger>
                  <TabsTrigger value="registros">Registros</TabsTrigger>
                </TabsList>
                <TabsContent value="conversa">
                  <Conversa telefone={c.contato?.telefone ?? null} />
                </TabsContent>
                <TabsContent value="tarefas" className="space-y-3">
                  <NovaTarefa
                    oportunidadeId={c.id}
                    contatoId={c.contato_id}
                    responsavel={c.responsavel}
                  />
                  {tarefas.data?.length === 0 && (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                      Nenhuma tarefa neste card.
                    </p>
                  )}
                  {tarefas.data?.map((t) => (
                    <LinhaTarefa key={t.id} t={t} />
                  ))}
                </TabsContent>
                <TabsContent value="registros" className="space-y-3">
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (nota.trim()) anotar.mutate();
                    }}
                  >
                    <Textarea
                      rows={2}
                      value={nota}
                      onChange={(e) => setNota(e.target.value)}
                      placeholder="Escrever uma nota sobre o atendimento"
                    />
                    <Button type="submit" size="sm" disabled={!nota.trim() || anotar.isPending}>
                      Adicionar nota
                    </Button>
                  </form>
                  <ol className="space-y-2">
                    {registros.data?.map((r) => (
                      <li key={r.id} className="rounded-md border p-3 text-sm">
                        <div className="whitespace-pre-wrap">{r.texto}</div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {fmtData(r.criado_em)}
                          {r.autor ? ` · ${r.autor}` : ""}
                        </div>
                      </li>
                    ))}
                    {registros.data?.length === 0 && (
                      <p className="py-6 text-center text-sm text-muted-foreground">
                        Sem registros. Mudanças de etapa, ganho/perda e notas aparecem aqui.
                      </p>
                    )}
                  </ol>
                </TabsContent>
              </Tabs>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Campo({
  id,
  rotulo,
  children,
}: {
  id: string;
  rotulo: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
    </div>
  );
}
