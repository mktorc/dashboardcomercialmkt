import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { limparBusca, type Etapa } from "@/lib/crm";
import { db, ok } from "./dados";

export type ContatoMin = { id: string; nome: string | null; telefone: string | null };

export function NovoCard(p: {
  etapaId: number | null;
  etapas: Etapa[];
  contato?: ContatoMin | null;
  onClose: () => void;
  onCriado: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [titulo, setTitulo] = useState("");
  const [valor, setValor] = useState("");
  const [resp, setResp] = useState("");
  const [etapa, setEtapa] = useState<number | null>(null);
  const [contato, setContato] = useState<ContatoMin | null>(null);
  const [busca, setBusca] = useState("");

  const aberto = p.etapaId != null;
  useEffect(() => {
    if (!aberto) return;
    setEtapa(p.etapaId);
    setContato(p.contato ?? null);
    setTitulo(p.contato?.nome ?? "");
    setValor("");
    setResp("");
    setBusca("");
  }, [aberto, p.etapaId, p.contato]);

  const termo = limparBusca(busca);
  const achados = useQuery({
    queryKey: ["crm", "busca-contato", termo],
    enabled: aberto && !contato && termo.length >= 3,
    queryFn: async () =>
      ok(
        await db
          .from("crm_v2_contatos")
          .select("id,nome,telefone")
          .or(`nome.ilike.%${termo}%,telefone.ilike.%${termo}%`)
          .limit(8),
      ) as ContatoMin[],
  });

  const criar = useMutation({
    mutationFn: async () => {
      const r = ok(
        await db
          .from("crm_v2_oportunidades")
          .insert({
            titulo: titulo.trim(),
            etapa_id: etapa,
            valor: Number(valor.replace(",", ".")) || 0,
            responsavel: resp.trim() || null,
            contato_id: contato?.id ?? null,
          })
          .select("id")
          .single(),
      ) as { id: string };
      return r.id;
    },
    onSuccess: (id) => {
      qc.invalidateQueries({ queryKey: ["crm", "cards"] });
      toast.success("Card criado.");
      p.onCriado(id);
    },
    onError: (e) => toast.error(`Não deu para criar: ${e instanceof Error ? e.message : e}`),
  });

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && p.onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Novo card</DialogTitle>
          <DialogDescription>Fica só no CRM novo; o ClickMassa não é alterado.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (titulo.trim() && etapa) criar.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label>Contato</Label>
            {contato ? (
              <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <span>
                  {contato.nome ?? "Sem nome"}{" "}
                  <span className="text-muted-foreground">{contato.telefone}</span>
                </span>
                {!p.contato && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setContato(null)}>
                    Trocar
                  </Button>
                )}
              </div>
            ) : (
              <>
                <Input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Nome ou telefone (opcional)"
                />
                {!!achados.data?.length && (
                  <ul className="max-h-48 overflow-y-auto rounded-md border text-sm">
                    {achados.data.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="w-full px-3 py-2 text-left hover:bg-muted"
                          onClick={() => {
                            setContato(c);
                            if (!titulo) setTitulo(c.nome ?? "");
                          }}
                        >
                          {c.nome ?? "Sem nome"}{" "}
                          <span className="text-muted-foreground">{c.telefone}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="novo-titulo">Título</Label>
            <Input
              id="novo-titulo"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="novo-valor">Valor (US$)</Label>
              <Input
                id="novo-valor"
                inputMode="decimal"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="novo-resp">Responsável</Label>
              <Input id="novo-resp" value={resp} onChange={(e) => setResp(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Etapa</Label>
            <Select value={String(etapa ?? "")} onValueChange={(v) => setEtapa(Number(v))}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {p.etapas.map((e) => (
                  <SelectItem key={e.id} value={String(e.id)}>
                    {e.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={p.onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!titulo.trim() || criar.isPending}>
              Criar card
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
