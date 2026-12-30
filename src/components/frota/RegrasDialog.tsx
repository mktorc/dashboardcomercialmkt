// Regras do upgrade grátis e da volta da transferência, editáveis (tabela fleet_settings).
import { useEffect, useState, type ReactNode } from "react";
import { Check, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { Switch } from "@/components/ui/switch";
import { ALOCACAO_APLICAR_DIAS, REMANEJAR_ATE_H } from "@/lib/frota-alocacao";
import { CATEGORY_RANK, REGRAS_PADRAO, type FrotaRegras } from "@/lib/frota-config";

/** Uma regra: nome e explicação à esquerda, campo com unidade à direita. */
function Campo({
  id,
  label,
  help,
  unidade,
  value,
  min,
  onChange,
}: {
  id: string;
  label: string;
  help: ReactNode;
  unidade: string;
  value: number;
  min: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{help}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Input
          id={id}
          type="number"
          min={min}
          value={value}
          onChange={(e) => onChange(Math.max(min, Number(e.target.value) || 0))}
          className="h-8 w-20 text-right tabular-nums"
        />
        <span className="w-14 text-xs text-muted-foreground">{unidade}</span>
      </div>
    </div>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
      <div className="divide-y">{children}</div>
    </section>
  );
}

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
  const sobra = r.minLivresUpgrade - 1;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Settings2 className="mr-1 size-4" /> Regras
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Regras da frota</DialogTitle>
          <DialogDescription>
            Valem para todo mundo assim que salvar. A explicação completa está na aba Como funciona.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <Grupo titulo="Alocação automática">
            <div className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <label htmlFor="alocacao" className="text-sm font-medium">
                  Colocar carro sozinho no HQ
                </label>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Reservas sem carro com retirada nos próximos {ALOCACAO_APLICAR_DIAS} dias. Só
                  troca carro que ele mesmo colocou, até {REMANEJAR_ATE_H}h antes da retirada. Não
                  dá upgrade.
                </p>
              </div>
              <Switch
                id="alocacao"
                checked={r.alocacaoAutomatica}
                onCheckedChange={(v) => setR({ ...r, alocacaoAutomatica: v })}
              />
            </div>
          </Grupo>
          <Grupo titulo="Upgrade grátis">
            <Campo
              id="maxDiarias"
              label="Só para reservas com menos de"
              help="Reserva com esta quantidade de diárias ou mais não recebe upgrade."
              unidade="diárias"
              value={r.maxDiariasUpgrade}
              min={1}
              onChange={(n) => setR({ ...r, maxDiariasUpgrade: n })}
            />
            <Campo
              id="sobra"
              label="Precisa sobrar livre na categoria de cima"
              help={
                <>
                  Depois do upgrade, na cidade da retirada. Com {sobra}, são precisos{" "}
                  <b className="font-medium text-foreground">{r.minLivresUpgrade} livres</b> para
                  sugerir: um vai no upgrade e {sobra === 1 ? "sobra 1" : `sobram ${sobra}`}.
                </>
              }
              unidade={sobra === 1 ? "carro" : "carros"}
              value={sobra}
              min={0}
              onChange={(n) => setR({ ...r, minLivresUpgrade: n + 1 })}
            />
            <div className="py-3">
              <p className="text-sm font-medium">Categorias que nunca recebem upgrade</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Clique para bloquear ou liberar. Diária média das reservas com retirada nos últimos
                30 dias. Van 12 Seats fica sempre fora.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {CATEGORY_RANK.slice(1).map((c) => {
                  const on = r.categoriasSemUpgrade.includes(c.label);
                  const d = c.hq.map((h) => diarias.get(h.toLowerCase())).find((x) => x != null);
                  return (
                    <button
                      key={c.label}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setR({
                          ...r,
                          categoriasSemUpgrade: on
                            ? r.categoriasSemUpgrade.filter((x) => x !== c.label)
                            : [...r.categoriasSemUpgrade, c.label],
                        })
                      }
                      className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
                        on
                          ? "border-red-500/60 bg-red-500/10 text-red-300"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {on && <Check className="size-3" />}
                      {c.label}
                      {d != null && (
                        <span className="tabular-nums opacity-70">US$ {Math.round(d)}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </Grupo>

          <Grupo titulo="Transferência">
            <Campo
              id="janela"
              label="Janela para aproveitar a volta"
              help="Se um carro chega na outra cidade até este tempo antes da retirada, o motorista traz o carro certo na volta em vez de dar upgrade."
              unidade="horas"
              value={r.janelaVoltaHoras}
              min={0}
              onChange={(n) => setR({ ...r, janelaVoltaHoras: n })}
            />
            <Campo
              id="custo"
              label="Custo de uma transferência"
              help="Quanto mais o upgrade deixa de faturar perto deste valor, mais o sistema prefere transferir."
              unidade="US$"
              value={r.custoTransferenciaUsd}
              min={1}
              onChange={(n) => setR({ ...r, custoTransferenciaUsd: n })}
            />
          </Grupo>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={() => setR(REGRAS_PADRAO)} disabled={saving}>
            Voltar ao padrão
          </Button>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Cancelar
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
            {saving ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
