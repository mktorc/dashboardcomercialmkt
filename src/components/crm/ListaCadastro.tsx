import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChevronLeft,
  CircleCheck,
  CircleSlash,
  Copy,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { norm } from "@/lib/crm";
import { AVISO_CLICKMASSA, type DefCadastro } from "./cadastros-def";
import { db, ok, useCadastros, type Cadastro } from "./dados";
import { Erro } from "./Funil";

/** Cabeçalho das páginas do CRM no padrão do ClickMassa: ícone, título, contadores e ações. */
export function CabecalhoPagina(p: {
  icone: React.ComponentType<{ className?: string }>;
  titulo: string;
  descricao: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b p-4">
      <span className="flex size-10 items-center justify-center rounded-full bg-[#1976d2] text-white">
        <p.icone className="size-5" />
      </span>
      <div className="min-w-0">
        <h1 className="text-lg font-semibold leading-tight text-slate-800">{p.titulo}</h1>
        <p className="text-xs text-slate-500">{p.descricao}</p>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">{p.children}</div>
    </div>
  );
}

export function Contador({ children, verde }: { children: React.ReactNode; verde?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums ${
        verde ? "border-green-600 text-green-700" : "border-[#1976d2] text-[#1976d2]"
      }`}
    >
      {children}
    </span>
  );
}

export function ListaCadastro({ def }: { def: DefCadastro }) {
  const qc = useQueryClient();
  const q = useCadastros(def.tipo);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<"todas" | "ativa" | "inativa">("todas");
  const [editando, setEditando] = useState<Partial<Cadastro> | null>(null);

  const linhas = useMemo(() => {
    const b = norm(busca);
    return (q.data ?? []).filter(
      (c) =>
        (filtro === "todas" || (filtro === "ativa") === c.ativo) &&
        (!b || norm(c.nome).includes(b) || norm(c.texto).includes(b) || norm(c.cor).includes(b)),
    );
  }, [q.data, busca, filtro]);
  const total = q.data?.length ?? 0;
  const ativas = q.data?.filter((c) => c.ativo).length ?? 0;

  const salvar = useMutation({
    mutationFn: async (c: Partial<Cadastro>) => {
      const dados = {
        nome: c.nome?.trim(),
        texto: c.texto?.trim() || null,
        cor: c.cor || null,
        ativo: c.ativo ?? true,
        atualizado_em: new Date().toISOString(),
      };
      return ok(
        c.id
          ? await db.from("crm_v2_cadastros").update(dados).eq("id", c.id)
          : await db.from("crm_v2_cadastros").insert({ ...dados, tipo: def.tipo, ordem: total }),
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm", "cadastros", def.tipo] });
      setEditando(null);
      toast.success("Salvo.");
    },
    // Só Admin grava cadastros (RLS).
    onError: (e) =>
      toast.error(`Não deu para salvar (só Admin edita): ${e instanceof Error ? e.message : e}`),
  });

  const colunaTexto = !!def.rotuloTexto;

  return (
    <div className="space-y-4">
      <Link
        to="/crm/configuracoes"
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"
      >
        <ChevronLeft className="size-4" /> Voltar
      </Link>

      <section className="rounded-lg border bg-white">
        <CabecalhoPagina icone={def.icone} titulo={def.titulo} descricao={def.descricao}>
          <Contador>{total} no total</Contador>
          <Contador verde>
            <CircleCheck className="size-3" /> {ativas} ativas
          </Contador>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Atualizar"
            onClick={() => q.refetch()}
            className="text-slate-500"
          >
            <RefreshCw className={`size-4 ${q.isFetching ? "animate-spin" : ""}`} />
          </Button>
          <Button
            className="bg-[#1976d2] hover:bg-[#1565c0]"
            onClick={() =>
              setEditando({ nome: "", texto: "", cor: def.cor ? "#1976d2" : null, ativo: true })
            }
          >
            <Plus className="mr-1 size-4" /> Adicionar
          </Button>
        </CabecalhoPagina>
        <div className="flex flex-wrap items-center gap-3 p-4">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={`Buscar por ${(def.rotuloNome ?? "nome").toLowerCase()}${def.cor ? " ou cor" : ""}`}
              className="pl-9"
            />
          </div>
          <div
            className="inline-flex overflow-hidden rounded-md border"
            role="group"
            aria-label="Status"
          >
            {(["todas", "ativa", "inativa"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filtro === f}
                onClick={() => setFiltro(f)}
                className={`px-4 py-2 text-sm capitalize ${
                  filtro === f
                    ? "bg-[#1976d2] text-white"
                    : "bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        {def.soNoClickMassa && (
          <p className="flex items-center gap-2 border-t bg-amber-50 px-4 py-2 text-xs text-amber-800">
            <Info className="size-4 shrink-0" /> {AVISO_CLICKMASSA}
          </p>
        )}
      </section>

      {q.error ? (
        <Erro e={q.error} />
      ) : (
        <section className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs font-semibold text-slate-700">
                <th className="px-4 py-3">{def.rotuloNome ?? "Nome"}</th>
                {colunaTexto && <th className="px-4 py-3">{def.rotuloTexto}</th>}
                {def.cor && <th className="px-4 py-3">Cor</th>}
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-center">Ações</th>
              </tr>
            </thead>
            <tbody>
              {q.isLoading && (
                <tr>
                  <td colSpan={5} className="p-4">
                    <Skeleton className="h-24 w-full" />
                  </td>
                </tr>
              )}
              {linhas.map((c) => (
                <tr key={c.id} className="border-b last:border-0 hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    {def.cor ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
                        style={{ background: c.cor ?? "#64748b" }}
                      >
                        <Tag /> {c.nome}
                      </span>
                    ) : (
                      <span className="font-medium text-slate-800">{c.nome}</span>
                    )}
                    {c.clickmassa_id && !c.clickmassa_id.startsWith("dia-") && (
                      <span className="ml-2 text-xs text-slate-400">ID #{c.clickmassa_id}</span>
                    )}
                  </td>
                  {colunaTexto && (
                    <td className="max-w-xl px-4 py-2.5 text-slate-600">
                      <span className={def.textoLongo ? "line-clamp-2 whitespace-pre-wrap" : ""}>
                        {c.texto ?? "—"}
                      </span>
                    </td>
                  )}
                  {def.cor && (
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-2 font-mono text-xs text-slate-600">
                        <span
                          className="size-5 rounded"
                          style={{ background: c.cor ?? "#64748b" }}
                        />
                        {c.cor}
                      </span>
                    </td>
                  )}
                  <td className="px-4 py-2.5">
                    {c.ativo ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-green-600 px-2 py-0.5 text-xs font-medium text-white">
                        <CircleCheck className="size-3" /> Ativa
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs text-slate-500">
                        <CircleSlash className="size-3" /> Inativa
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-center gap-1">
                      {def.copiar && c.texto && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label="Copiar mensagem"
                          onClick={() =>
                            navigator.clipboard
                              .writeText(c.texto!)
                              .then(() => toast.success("Copiada."))
                          }
                        >
                          <Copy className="size-4" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label="Editar"
                        onClick={() => setEditando(c)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {!q.isLoading && linhas.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-500">
                    Nada cadastrado{busca ? " com essa busca" : ""}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {!!linhas.length && (
            <p className="border-t px-4 py-2 text-right text-xs text-slate-500">
              Exibindo {linhas.length} de {total}
            </p>
          )}
        </section>
      )}

      <Editor
        def={def}
        item={editando}
        salvando={salvar.isPending}
        onClose={() => setEditando(null)}
        onSalvar={salvar.mutate}
      />
    </div>
  );
}

function Tag() {
  return <span className="size-1.5 rounded-full bg-white/80" />;
}

function Editor(p: {
  def: DefCadastro;
  item: Partial<Cadastro> | null;
  salvando: boolean;
  onClose: () => void;
  onSalvar: (c: Partial<Cadastro>) => void;
}) {
  const [f, setF] = useState<Partial<Cadastro>>({});
  useEffect(() => {
    if (p.item) setF(p.item);
  }, [p.item]);
  const { def } = p;

  return (
    <Dialog open={!!p.item} onOpenChange={(o) => !o && p.onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {f.id ? "Editar" : "Adicionar"} · {def.titulo}
          </DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (f.nome?.trim()) p.onSalvar(f);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="cad-nome">{def.rotuloNome ?? "Nome"}</Label>
            <Input
              id="cad-nome"
              required
              value={f.nome ?? ""}
              onChange={(e) => setF({ ...f, nome: e.target.value })}
            />
          </div>
          {def.rotuloTexto && (
            <div className="space-y-1.5">
              <Label htmlFor="cad-texto">{def.rotuloTexto}</Label>
              {def.textoLongo ? (
                <Textarea
                  id="cad-texto"
                  rows={5}
                  value={f.texto ?? ""}
                  onChange={(e) => setF({ ...f, texto: e.target.value })}
                />
              ) : (
                <Input
                  id="cad-texto"
                  value={f.texto ?? ""}
                  onChange={(e) => setF({ ...f, texto: e.target.value })}
                />
              )}
            </div>
          )}
          {def.cor && (
            <div className="space-y-1.5">
              <Label htmlFor="cad-cor">Cor</Label>
              <div className="flex items-center gap-2">
                <input
                  id="cad-cor"
                  type="color"
                  value={f.cor ?? "#1976d2"}
                  onChange={(e) => setF({ ...f, cor: e.target.value })}
                  className="h-9 w-14 cursor-pointer rounded border"
                />
                <span className="font-mono text-xs text-slate-500">{f.cor}</span>
              </div>
            </div>
          )}
          <label className="flex items-center gap-3 text-sm">
            <Switch checked={f.ativo ?? true} onCheckedChange={(v) => setF({ ...f, ativo: v })} />
            Ativa
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={p.onClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={!f.nome?.trim() || p.salvando}
              className="bg-[#1976d2] hover:bg-[#1565c0]"
            >
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
