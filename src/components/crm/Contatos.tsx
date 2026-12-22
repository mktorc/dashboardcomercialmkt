import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { db, ok, useEstrutura } from "./dados";
import { Erro } from "./Funil";
import { CabecalhoPagina, Contador } from "./ListaCadastro";
import { limparBusca } from "@/lib/crm";
import { NovoCard, type ContatoMin } from "./NovoCard";

const POR_PAGINA = 50;

type Contato = ContatoMin & {
  email: string | null;
  origem: string | null;
  primeira_conexao: string | null;
  responsavel: string | null;
  etiquetas: string[];
};

export function Contatos({ onAbrir }: { onAbrir: (id: string) => void }) {
  const est = useEstrutura();
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [pagina, setPagina] = useState(0);
  const [novo, setNovo] = useState(false);
  const [cardPara, setCardPara] = useState<ContatoMin | null>(null);

  // Espera a pessoa parar de digitar antes de ir ao banco (21 mil contatos).
  useEffect(() => {
    const t = setTimeout(() => {
      setTermo(limparBusca(busca));
      setPagina(0);
    }, 350);
    return () => clearTimeout(t);
  }, [busca]);

  const q = useQuery({
    queryKey: ["crm", "contatos", termo, pagina],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let sel = db
        .from("crm_v2_contatos")
        .select("id,nome,telefone,email,origem,primeira_conexao,responsavel,etiquetas", {
          count: "exact",
        })
        .order("criado_em", { ascending: false })
        .range(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA - 1);
      if (termo)
        sel = sel.or(`nome.ilike.%${termo}%,telefone.ilike.%${termo}%,email.ilike.%${termo}%`);
      const r = await sel;
      return { linhas: ok(r) as Contato[], total: r.count ?? 0 };
    },
  });

  const total = q.data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const etapasPrimeiroFunil =
    est.data?.etapas.filter((e) => e.funil_id === est.data.funis[0]?.id) ?? [];

  return (
    <div className="space-y-4">
      <section className="rounded-lg border bg-white">
        <CabecalhoPagina
          icone={Users}
          titulo="Contatos"
          descricao="Gerencie seus contatos e inicie atendimentos"
        >
          <Contador>
            <Users className="size-3.5" /> {total.toLocaleString("pt-BR")} Contatos
          </Contador>
          <Button variant="ghost" size="icon" aria-label="Atualizar" onClick={() => q.refetch()}>
            <RefreshCw className={`size-4 ${q.isFetching ? "animate-spin" : ""}`} />
          </Button>
          <Button onClick={() => setNovo(true)}>
            <Plus className="mr-1 size-4" /> Adicionar contato
          </Button>
        </CabecalhoPagina>
        <div className="p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar contatos..."
              className="h-11 pl-9"
            />
          </div>
        </div>
      </section>

      {q.error ? (
        <Erro e={q.error} />
      ) : (
        <div className="rounded-lg border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead>Primeira conexão</TableHead>
                <TableHead>Etiquetas</TableHead>
                <TableHead>Atendente vinculado</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className={q.isFetching ? "opacity-60" : ""}>
              {q.data?.linhas.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <div className="font-medium">{c.nome ?? "Sem nome"}</div>
                    <div className="text-xs tabular-nums text-muted-foreground">{c.telefone}</div>
                  </TableCell>
                  <TableCell>{c.origem ?? "—"}</TableCell>
                  <TableCell>{c.primeira_conexao ?? "—"}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {c.etiquetas.length
                        ? c.etiquetas.map((e) => (
                            <Badge key={e} variant="secondary">
                              {e}
                            </Badge>
                          ))
                        : "—"}
                    </div>
                  </TableCell>
                  <TableCell>{c.responsavel ?? "—"}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      {c.telefone && (
                        <Button
                          asChild
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          aria-label="Abrir no WhatsApp"
                        >
                          <a
                            href={`https://wa.me/${c.telefone.replace(/\D/g, "")}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <MessageCircle className="size-4" />
                          </a>
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => setCardPara(c)}>
                        Novo card
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {q.data?.linhas.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-12 text-center text-sm text-muted-foreground"
                  >
                    Nenhum contato encontrado.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 text-sm tabular-nums text-muted-foreground">
        Página {pagina + 1} de {paginas}
        <Button
          size="icon"
          variant="outline"
          className="size-8"
          aria-label="Página anterior"
          disabled={pagina === 0}
          onClick={() => setPagina((p) => p - 1)}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          size="icon"
          variant="outline"
          className="size-8"
          aria-label="Próxima página"
          disabled={pagina + 1 >= paginas}
          onClick={() => setPagina((p) => p + 1)}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>

      <NovoContato aberto={novo} onClose={() => setNovo(false)} />
      <NovoCard
        etapaId={
          cardPara
            ? // ORC CLUB (1ª coluna) é só de indicações: card manual começa em Aguardando Proposta.
              ((
                etapasPrimeiroFunil.find((e) => e.nome === "Aguardando Proposta") ??
                etapasPrimeiroFunil[0]
              )?.id ?? null)
            : null
        }
        etapas={etapasPrimeiroFunil}
        contato={cardPara}
        onClose={() => setCardPara(null)}
        onCriado={(id) => {
          setCardPara(null);
          onAbrir(id);
        }}
      />
    </div>
  );
}

function NovoContato({ aberto, onClose }: { aberto: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ nome: "", telefone: "", email: "", origem: "" });
  useEffect(() => {
    if (aberto) setF({ nome: "", telefone: "", email: "", origem: "" });
  }, [aberto]);

  const criar = useMutation({
    mutationFn: async () => {
      const tel = f.telefone.replace(/\D/g, "");
      // Evita duplicar: o mesmo telefone já cadastrado (comparando só os dígitos finais).
      if (tel.length >= 8) {
        const ja = ok(
          await db
            .from("crm_v2_contatos")
            .select("nome")
            .ilike("telefone", `%${tel.slice(-8)}`)
            .limit(1),
        ) as { nome: string | null }[];
        if (ja.length)
          throw new Error(`Esse telefone já é do contato ${ja[0]!.nome ?? "sem nome"}.`);
      }
      return ok(
        await db.from("crm_v2_contatos").insert({
          nome: f.nome.trim(),
          telefone: tel || null,
          email: f.email.trim() || null,
          origem: f.origem.trim() || null,
        }),
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm", "contatos"] });
      toast.success("Contato criado.");
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  });

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Adicionar contato</DialogTitle>
          <DialogDescription>Fica só no CRM novo; o ClickMassa não é alterado.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (f.nome.trim()) criar.mutate();
          }}
        >
          {(
            [
              ["nome", "Nome", "text"],
              ["telefone", "Telefone com DDI e DDD", "tel"],
              ["email", "E-mail", "email"],
              ["origem", "Origem", "text"],
            ] as const
          ).map(([k, rotulo, tipo]) => (
            <div key={k} className="space-y-1.5">
              <Label htmlFor={`nc-${k}`}>{rotulo}</Label>
              <Input
                id={`nc-${k}`}
                type={tipo}
                required={k === "nome"}
                value={f[k]}
                onChange={(e) => setF({ ...f, [k]: e.target.value })}
              />
            </div>
          ))}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!f.nome.trim() || criar.isPending}>
              Salvar contato
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
