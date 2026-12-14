import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { brl, fetchMarketingGoals, usd2 } from "@/lib/analytics";

/** "1.234,50" ou "1234.5" → número; vazio → null (sem meta). */
export const lerValor = (texto: string) => {
  const t = texto.trim();
  if (!t) return null;
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
};

/** Metas mensais do Marketing, em Configurações. */
export function MetasMarketing() {
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState(new Date().toISOString().slice(0, 7));
  const [roas, setRoas] = useState("");
  const [cac, setCac] = useState("");
  const { data: metas } = useQuery({
    queryKey: ["marketing-goals"],
    queryFn: fetchMarketingGoals,
    enabled: aberto,
  });
  const atualizar = () => qc.invalidateQueries({ queryKey: ["marketing-goals"] });
  const onError = (e: Error) => toast.error(e.message);
  const salvar = useMutation({
    mutationFn: async () => {
      const valores = { roas: lerValor(roas), cac: lerValor(cac) };
      const invalido = Object.values(valores).some((v) => v !== null && !(v > 0));
      if (!mes || invalido || (valores.roas === null && valores.cac === null))
        throw new Error("Informe o mês e pelo menos uma meta maior que zero");
      const { error } = await supabase
        .from("marketing_goals")
        .upsert(
          { month: mes, ...valores, updated_at: new Date().toISOString() },
          { onConflict: "month" },
        );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Meta salva");
      setRoas("");
      setCac("");
      atualizar();
    },
    onError,
  });
  const excluir = useMutation({
    mutationFn: async (month: string) => {
      const { error } = await supabase.from("marketing_goals").delete().eq("month", month);
      if (error) throw error;
    },
    onSuccess: atualizar,
    onError,
  });
  const linhas = Object.entries(metas ?? {}).sort(([a], [b]) => b.localeCompare(a));
  return (
    <Card className="p-5">
      <button
        type="button"
        className="flex w-full items-center justify-between text-left"
        aria-expanded={aberto}
        onClick={() => setAberto((o) => !o)}
      >
        <h2 className="font-semibold text-foreground">Metas de marketing</h2>
        <ChevronDown
          className={`size-4 text-muted-foreground transition-transform ${aberto ? "rotate-180" : ""}`}
        />
      </button>
      {aberto ? (
        <div className="mt-1">
          <p className="mb-4 text-xs text-muted-foreground">
            Valem para Meta + Google, só mídia. Aparecem no dashboard de Marketing quando o período
            está dentro do mês. Salvar de novo substitui as duas metas daquele mês.
          </p>
          <form
            className="grid gap-4 md:grid-cols-[180px_1fr_1fr_auto] md:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              salvar.mutate();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="mm-mes">Mês</Label>
              <Input
                id="mm-mes"
                type="month"
                required
                value={mes}
                onChange={(e) => setMes(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mm-roas">Retorno por US$ 1 investido</Label>
              <Input
                id="mm-roas"
                inputMode="decimal"
                placeholder="8,00"
                value={roas}
                onChange={(e) => setRoas(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mm-cac">Custo máximo por reserva (US$)</Label>
              <Input
                id="mm-cac"
                inputMode="decimal"
                placeholder="110"
                value={cac}
                onChange={(e) => setCac(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={salvar.isPending}>
              Salvar
            </Button>
          </form>
          {linhas.length ? (
            <table className="mt-4 w-full text-sm">
              <tbody>
                {linhas.map(([m, meta]) => (
                  <tr key={m} className="border-t border-border">
                    <td className="py-2 text-foreground">
                      {m.slice(5)}/{m.slice(0, 4)}
                    </td>
                    <td className="text-foreground">
                      {meta.roas ? `${usd2(meta.roas)} por US$ 1` : "sem meta de retorno"}
                    </td>
                    <td className="text-foreground">
                      {meta.cac ? `até ${brl(meta.cac)} por reserva` : "sem meta de custo"}
                    </td>
                    <td className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Excluir meta de ${m.slice(5)}/${m.slice(0, 4)}`}
                        onClick={() => excluir.mutate(m)}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
