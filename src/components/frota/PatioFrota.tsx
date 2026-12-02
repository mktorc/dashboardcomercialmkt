// Aba "Onde está a frota": quantos carros de cada categoria estão no pátio (livres agora) e quantos
// estão locados (voltam de locação) em cada cidade. Categorias na ordem do upgrade.
import { Card } from "@/components/ui/card";
import type { FrotaVehicle, Region } from "@/lib/frota";
import { CATEGORY_RANK, REGION_COLOR } from "@/lib/frota-config";

type Pos = { vehicle: FrotaVehicle; region: Region | null; rented: boolean };

/** Ordem da hierarquia de upgrade; o que está fora dela (ex.: Van 12 Seats) vai para o fim. */
function ordem(cls: string) {
  const k = cls.toLowerCase();
  const i = CATEGORY_RANK.findIndex((l) => l.hq.some((h) => h.toLowerCase() === k));
  return i < 0 ? 99 : i;
}

export function PatioFrota({ position, regions }: { position: Pos[]; regions: Region[] }) {
  const classes = [...new Set(position.map((p) => p.vehicle.class_label ?? "—"))].sort(
    (a, b) => ordem(a) - ordem(b) || a.localeCompare(b),
  );
  const count = (cls: string | null, r: Region | null, rented: boolean) =>
    position.filter(
      (p) =>
        (cls == null || (p.vehicle.class_label ?? "—") === cls) &&
        (r == null || p.region === r) &&
        p.rented === rented,
    ).length;

  const Celulas = ({ cls }: { cls: string | null }) => (
    <>
      {regions.map((r) => {
        const livre = count(cls, r, false);
        const locado = count(cls, r, true);
        return [
          <td
            key={`${r}-p`}
            className={`border-l px-3 py-2 text-right text-base font-semibold tabular-nums ${
              livre === 0 ? "text-amber-400" : ""
            }`}
            title={livre === 0 ? `Nenhum livre em ${r} agora` : undefined}
          >
            {livre}
          </td>,
          <td key={`${r}-l`} className="px-3 py-2 text-right tabular-nums text-muted-foreground">
            {locado}
          </td>,
        ];
      })}
      <td className="border-l px-3 py-2 text-right tabular-nums">
        {count(cls, null, false) + count(cls, null, true)}
      </td>
    </>
  );

  return (
    <div className="space-y-2">
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th rowSpan={2} className="px-3 py-2 text-left align-bottom font-medium">
                Categoria
              </th>
              {regions.map((r) => (
                <th key={r} colSpan={2} className="border-l px-3 pt-2.5 text-left">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <span
                      className="size-2 rounded-full"
                      style={{ background: REGION_COLOR[r] }}
                      aria-hidden
                    />
                    {r}
                  </span>
                </th>
              ))}
              <th rowSpan={2} className="border-l px-3 py-2 text-right align-bottom font-medium">
                Frota
              </th>
            </tr>
            <tr className="border-b">
              {regions.map((r) => [
                <th key={`${r}-p`} className="border-l px-3 pb-2 text-right font-medium">
                  No pátio
                </th>,
                <th key={`${r}-l`} className="px-3 pb-2 text-right font-medium">
                  Locados
                </th>,
              ])}
            </tr>
          </thead>
          <tbody>
            {classes.map((c) => (
              <tr key={c} className="border-b last:border-0 hover:bg-muted/30">
                <td className="px-3 py-2">{c}</td>
                <Celulas cls={c} />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t bg-muted/30 font-semibold">
              <td className="px-3 py-2">Total</td>
              <Celulas cls={null} />
            </tr>
          </tfoot>
        </table>
      </Card>
      <p className="text-xs text-muted-foreground">
        <b className="font-medium text-foreground">No pátio</b>: livre agora na cidade.{" "}
        <b className="font-medium text-foreground">Locados</b>: com cliente, voltam para a cidade da
        devolução. Em âmbar, categoria sem nenhum carro livre na cidade.
      </p>
    </div>
  );
}
