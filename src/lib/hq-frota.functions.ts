// "Aplicar no HQ": troca o carro de uma reserva direto no HQ Rentals, a partir da Gestão de Frota.
//
// API do HQ (Basic base64(tenant:user)), sempre conferir `success` (erros de negócio vêm com HTTP 200):
//   GET  /car-rental/reservations/{id}/available-vehicles       carros que o HQ aceita atribuir
//   GET  /car-rental/reservations/{id}/free-vehicle-class-upgrades  classes disponíveis como upgrade
//   POST /car-rental/reservations/{id}/free-vehicle-class-upgrades  { vehicle_class_id } — mantém a
//        classe/preço contratados, registra o upgrade e DESATRIBUI o carro
//   POST /car-rental/reservations/{id}/assign-vehicle/{vehicle_id} — substitui o carro atual
// Depois de aplicar, sincroniza a reserva no banco (syncReservationById) para o painel atualizar.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type SupabaseCtx = SupabaseClient<Database>;

export type AplicarResult = {
  ok: boolean;
  /** Mensagem para o operador (sucesso ou motivo da falha). */
  message: string;
  /** O upgrade foi aplicado mas o carro não foi atribuído: reserva ficou sem carro no HQ. */
  partial?: boolean;
};

export const aplicarNoHq = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { reservationId: string; vehicleId: number; upgradeClassId?: number | null }) => {
      if (!/^\d+$/.test(String(d.reservationId))) throw new Error("Reserva inválida");
      if (!Number.isInteger(d.vehicleId) || d.vehicleId <= 0) throw new Error("Carro inválido");
      if (
        d.upgradeClassId != null &&
        (!Number.isInteger(d.upgradeClassId) || d.upgradeClassId <= 0)
      )
        throw new Error("Categoria inválida");
      return d;
    },
  )
  .handler(async ({ data, context }): Promise<AplicarResult> => {
    const res = await aplicar(data, context);
    // Registro (auditoria): quem aplicou, o quê e o que o HQ respondeu. Sem a tabela, só segue.
    if (res.message !== SEM_ACESSO)
      await context.supabase
        .from("fleet_hq_log" as never)
        .insert({
          user_id: context.userId,
          user_email: (context.claims as { email?: string } | undefined)?.email ?? null,
          reservation_id: data.reservationId,
          vehicle_id: data.vehicleId,
          upgrade_class_id: data.upgradeClassId ?? null,
          ok: res.ok,
          partial: res.partial ?? false,
          message: res.message,
        } as never)
        .then(
          () => undefined,
          () => undefined,
        );
    return res;
  });

const SEM_ACESSO = "Sem acesso ao módulo Gestão de Frota.";

async function aplicar(
  data: { reservationId: string; vehicleId: number; upgradeClassId?: number | null },
  context: { supabase: SupabaseCtx; userId: string },
): Promise<AplicarResult> {
  // Só quem tem o módulo Frota (ou admin).
  const { data: acc } = await context.supabase
    .from("user_access")
    .select("modules, is_admin")
    .eq("user_id", context.userId)
    .maybeSingle();
  if (!acc || !(acc.is_admin || (acc.modules ?? []).includes("frota")))
    return { ok: false, message: SEM_ACESSO };

  const { aplicarCarro } = await import("@/lib/hq-frota.server");
  return aplicarCarro(data, context.supabase as unknown as SupabaseClient);
}
