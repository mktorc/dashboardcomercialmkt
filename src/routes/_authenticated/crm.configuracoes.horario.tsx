import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronLeft, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AVISO_CLICKMASSA } from "@/components/crm/cadastros-def";
import { db, ok, useCadastros, type Cadastro } from "@/components/crm/dados";

export const Route = createFileRoute("/_authenticated/crm/configuracoes/horario")({
  component: Horario,
});

type Modo = "aberto" | "fechado" | "horario";
type Dia = { id: string; nome: string; modo: Modo; turnos: [string, string][] };

const MODOS: { id: Modo; rotulo: string }[] = [
  { id: "aberto", rotulo: "Aberto" },
  { id: "fechado", rotulo: "Fechado" },
  { id: "horario", rotulo: "Horário" },
];

const paraDia = (c: Cadastro): Dia => {
  const t = (c.extra["turnos"] as [string, string][] | undefined) ?? [];
  return {
    id: c.id,
    nome: c.nome,
    modo: (c.extra["modo"] as Modo) ?? "aberto",
    turnos: [t[0] ?? ["08:00", "12:00"], t[1] ?? ["14:00", "18:00"]],
  };
};

function Horario() {
  const qc = useQueryClient();
  const q = useCadastros("horario");
  const [dias, setDias] = useState<Dia[]>([]);
  useEffect(() => {
    if (q.data) setDias(q.data.map(paraDia));
  }, [q.data]);

  const salvar = useMutation({
    mutationFn: async () => {
      for (const d of dias)
        ok(
          await db
            .from("crm_v2_cadastros")
            .update({
              extra: { modo: d.modo, turnos: d.turnos },
              atualizado_em: new Date().toISOString(),
            })
            .eq("id", d.id),
        );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm", "cadastros", "horario"] });
      toast.success("Horário salvo.");
    },
    onError: (e) =>
      toast.error(`Não deu para salvar (só Admin edita): ${e instanceof Error ? e.message : e}`),
  });

  const mudar = (i: number, d: Partial<Dia>) =>
    setDias((l) => l.map((x, j) => (j === i ? { ...x, ...d } : x)));

  return (
    <div className="space-y-4">
      <Link
        to="/crm/configuracoes"
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"
      >
        <ChevronLeft className="size-4" /> VOLTAR
      </Link>
      <section className="flex items-center justify-between rounded-lg border bg-white p-4">
        <h1 className="text-xl text-slate-800">Horário de Atendimento</h1>
        <Button
          className="bg-[#1976d2] hover:bg-[#1565c0]"
          disabled={salvar.isPending}
          onClick={() => salvar.mutate()}
        >
          SALVAR
        </Button>
      </section>
      <p className="flex items-center gap-2 rounded-md bg-amber-50 px-4 py-2 text-xs text-amber-800">
        <Info className="size-4 shrink-0" /> {AVISO_CLICKMASSA}
      </p>
      {q.isLoading && <Skeleton className="h-64 w-full" />}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {dias.map((d, i) => (
          <fieldset key={d.id} className="overflow-hidden rounded-md border bg-white">
            <legend className="sr-only">{d.nome}</legend>
            <div className="bg-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700">
              {d.nome}
            </div>
            <div className="space-y-4 p-3">
              <div className="flex justify-between">
                {MODOS.map((m) => (
                  <label
                    key={m.id}
                    className="flex cursor-pointer items-center gap-2 text-sm text-slate-700"
                  >
                    <input
                      type="radio"
                      name={`modo-${d.id}`}
                      checked={d.modo === m.id}
                      onChange={() => mudar(i, { modo: m.id })}
                      className="size-4 accent-[#1976d2]"
                    />
                    {m.rotulo}
                  </label>
                ))}
              </div>
              {d.turnos.map((t, k) => (
                <div key={k} className="flex items-center gap-2">
                  <Input
                    type="time"
                    aria-label={`${d.nome}: início do turno ${k + 1}`}
                    disabled={d.modo !== "horario"}
                    value={t[0]}
                    onChange={(e) =>
                      mudar(i, {
                        turnos: d.turnos.map((x, j) => (j === k ? [e.target.value, x[1]] : x)),
                      })
                    }
                  />
                  <span className="text-sm font-medium text-slate-600">às</span>
                  <Input
                    type="time"
                    aria-label={`${d.nome}: fim do turno ${k + 1}`}
                    disabled={d.modo !== "horario"}
                    value={t[1]}
                    onChange={(e) =>
                      mudar(i, {
                        turnos: d.turnos.map((x, j) => (j === k ? [x[0], e.target.value] : x)),
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </div>
  );
}
