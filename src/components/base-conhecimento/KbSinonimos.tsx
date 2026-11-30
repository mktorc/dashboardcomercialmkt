import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { kbApi } from "./kb-api";

type Custom = { id: number; termos: string; created_at: string };

// Sinônimos da busca da ORCI: quando a pergunta tem um termo do grupo, os outros entram na busca.
// Ex.: o cliente pergunta "quanto fica bloqueado no cartão?" e o documento diz "caução".
export function KbSinonimos() {
  const qc = useQueryClient();
  const [termos, setTermos] = useState("");
  const [verPadrao, setVerPadrao] = useState(false);
  const q = useQuery({
    queryKey: ["kb-sinonimos"],
    queryFn: () => kbApi<{ padrao: string[][]; custom: Custom[] }>("sinonimos"),
  });
  const add = useMutation({
    mutationFn: () => kbApi("sinonimos", { method: "POST", body: { termos } }),
    onSuccess: () => {
      setTermos("");
      toast.success("Sinônimos salvos. A ORCI já usa na próxima pergunta.");
      void qc.invalidateQueries({ queryKey: ["kb-sinonimos"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (id: number) => kbApi(`sinonimos?id=${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["kb-sinonimos"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-muted-foreground">Sinônimos da busca (ORCI)</h2>
      <Card className="space-y-4 p-4">
        <p className="text-sm text-muted-foreground">
          Escreva do jeito que o cliente fala e do jeito que o documento diz, separado por vírgula.
          Se a pergunta tiver um dos termos, a ORCI procura também pelos outros. Ela já entende boa
          parte disso sozinha; use aqui o vocabulário próprio da empresa.
        </p>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (termos.trim()) add.mutate();
          }}
        >
          <Input
            value={termos}
            onChange={(e) => setTermos(e.target.value)}
            placeholder="caução, bloqueio no cartão, valor bloqueado, pré-autorização"
            maxLength={1000}
            aria-label="Termos equivalentes, separados por vírgula"
          />
          <Button type="submit" disabled={add.isPending || !termos.trim()} className="shrink-0">
            <Plus className="mr-1 size-4" /> Adicionar
          </Button>
        </form>

        {q.isError ? (
          <p className="text-sm text-destructive">{(q.error as Error).message}</p>
        ) : (
          <>
            {(q.data?.custom ?? []).length > 0 && (
              <ul className="divide-y divide-border rounded-md border border-border">
                {q.data!.custom.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 break-words text-foreground">{s.termos}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => del.mutate(s.id)}
                      disabled={del.isPending}
                      aria-label={`Apagar "${s.termos}"`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={() => setVerPadrao((v) => !v)}
              className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {verPadrao ? "Esconder" : "Ver"} os {q.data?.padrao.length ?? 0} grupos que já vêm
              prontos
            </button>
            {verPadrao && (
              <ul className="space-y-1 text-xs text-muted-foreground">
                {(q.data?.padrao ?? []).map((g) => (
                  <li key={g[0]}>{g.join(", ")}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </Card>
    </section>
  );
}
