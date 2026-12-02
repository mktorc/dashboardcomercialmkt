// Regras do upgrade grátis e da volta da transferência, editáveis (tabela fleet_settings).
import { useEffect, useState } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CATEGORY_RANK, REGRAS_PADRAO, type FrotaRegras } from "@/lib/frota-config";

export function RegrasDialog({
  regras,
  diarias,
  onSave,
}: {
  regras: FrotaRegras;
  /** Diária média por categoria (minúsculas), só para mostrar. */
  diarias: Map<string, number>;
  onSave: (r: FrotaRegras) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [r, setR] = useState(regras);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setR(regras);
  }, [open, regras]);

  const num = (k: keyof FrotaRegras, label: string, help: string, min = 0) => (
    <div className="grid gap-1">
      <Label htmlFor={k}>{label}</Label>
      <Input
        id={k}
        type="number"
        min={min}
        value={r[k] as number}
        onChange={(e) => setR({ ...r, [k]: Number(e.target.value) })}
        className="h-8 w-32"
      />
      <span className="text-xs text-muted-foreground">{help}</span>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Settings2 className="mr-1 size-4" /> Regras
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Regras do upgrade e da transferência</DialogTitle>
          <DialogDescription>Valem para todo mundo assim que salvar.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {num(
            "maxDiariasUpgrade",
            "Upgrade só para reservas com menos de (diárias)",
            "Reserva com esta quantidade de diárias ou mais não recebe upgrade.",
            1,
          )}
          {num(
            "minLivresUpgrade",
            "Mínimo de carros livres na categoria de cima",
            "Contando só a cidade da retirada, no período da reserva.",
            1,
          )}
          {num(
            "janelaVoltaHoras",
            "Janela para aproveitar a volta (horas)",
            "Se um carro sai da cidade até este tempo antes da retirada, o motorista traz o outro na volta em vez de dar upgrade.",
          )}
          {num(
            "custoTransferenciaUsd",
            "Custo de uma transferência (US$)",
            "Quanto mais o upgrade deixa de faturar perto deste valor, mais o sistema prefere transferir.",
            1,
          )}
          <div className="grid gap-1.5">
            <Label>Categorias que nunca recebem upgrade</Label>
            {CATEGORY_RANK.slice(1).map((c) => {
              const on = r.categoriasSemUpgrade.includes(c.label);
              const d = c.hq.map((h) => diarias.get(h.toLowerCase())).find((x) => x != null);
              return (
                <label key={c.label} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={on}
                    onCheckedChange={(v) =>
                      setR({
                        ...r,
                        categoriasSemUpgrade: v
                          ? [...r.categoriasSemUpgrade, c.label]
                          : r.categoriasSemUpgrade.filter((x) => x !== c.label),
                      })
                    }
                  />
                  {c.label}
                  {d != null && (
                    <span className="text-xs text-muted-foreground">
                      diária média US$ {Math.round(d)}
                    </span>
                  )}
                </label>
              );
            })}
            <span className="text-xs text-muted-foreground">
              Van 12 Seats fica sempre fora. Diárias: média das reservas confirmadas dos últimos 180
              dias.
            </span>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => setR(REGRAS_PADRAO)} disabled={saving}>
            Voltar ao padrão
          </Button>
          <Button
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              const ok = await onSave(r);
              setSaving(false);
              if (ok) setOpen(false);
            }}
          >
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
