// Registro do "Aplicar no HQ" (auditoria) e alerta fixo de reserva que ficou sem carro no HQ.
import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export type HqLogRow = {
  id: number;
  at: string;
  user_email: string | null;
  reservation_id: string;
  vehicle_id: number;
  upgrade_class_id: number | null;
  ok: boolean;
  partial: boolean;
  message: string;
  resolved_at: string | null;
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/New_York",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Upgrade aplicado mas carro não atribuído: a reserva ficou SEM carro no HQ.
 * Fica fixo até alguém marcar como resolvido (ou o HQ já mostrar um carro na reserva).
 */
export function AlertaHqParcial({
  rows,
  onResolve,
}: {
  rows: HqLogRow[];
  onResolve: (id: number) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <Card className="border-red-600 bg-red-600/10 p-3">
      <div className="mb-1.5 flex items-center gap-2 font-semibold text-red-400">
        <AlertTriangle className="size-4" />
        {rows.length === 1
          ? "1 reserva ficou SEM carro no HQ"
          : `${rows.length} reservas ficaram SEM carro no HQ`}
      </div>
      <ul className="space-y-1.5 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2">
            <span className="flex-1">
              <b>Reserva {r.reservation_id}</b>: {r.message}{" "}
              <span className="text-muted-foreground">
                ({fmt(r.at)}
                {r.user_email ? ` · ${r.user_email}` : ""})
              </span>
            </span>
            <Button size="sm" variant="outline" className="h-7" onClick={() => onResolve(r.id)}>
              Já atribuí o carro
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Lista do que foi aplicado no HQ pelo painel. */
export function RegistroHq({ rows }: { rows: HqLogRow[] }) {
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  return (
    <div className="text-sm">
      <button
        className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        Registro do HQ ({rows.length} {rows.length === 1 ? "aplicação" : "aplicações"})
      </button>
      {open && (
        <Card className="mt-1.5 max-h-80 overflow-auto p-0">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-card text-muted-foreground">
              <tr>
                <th className="px-2 py-1.5">Quando</th>
                <th className="px-2 py-1.5">Quem</th>
                <th className="px-2 py-1.5">Reserva</th>
                <th className="px-2 py-1.5">Resultado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t align-top">
                  <td className="whitespace-nowrap px-2 py-1.5">{fmt(r.at)}</td>
                  <td className="px-2 py-1.5">{r.user_email ?? "—"}</td>
                  <td className="px-2 py-1.5">
                    {r.reservation_id}
                    {r.upgrade_class_id != null && (
                      <span className="ml-1 text-violet-400">upgrade</span>
                    )}
                  </td>
                  <td
                    className={`px-2 py-1.5 ${r.ok ? "text-emerald-400" : r.partial ? "text-red-400" : "text-amber-400"}`}
                  >
                    {r.message}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
