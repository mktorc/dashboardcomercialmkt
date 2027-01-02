// Alocação das reservas que esperam carro no HQ: escolhe o carro de cada uma, olhando mais longe que a
// fila de ações. Primeiro critério: encaixar no calendário (menos carro parado); segundo: logística.
// Quem já tem carro no HQ fica travado, menos as reservas de `remanejaveis` (carro posto pela rotina).

import type { FrotaLocation, FrotaSegment, FrotaVehicle, Transfer } from "@/lib/frota";
import { CATEGORY_RANK, REGRAS_PADRAO, type FrotaRegras } from "@/lib/frota-config";
import { COST, planFrota } from "@/lib/frota-otimizador";

/** O plano olha 30 dias, mas só grava as retiradas mais próximas: reserva nova ainda muda o encaixe. */
export const ALOCACAO_DIAS = 30;
export const ALOCACAO_APLICAR_DIAS = 14;
/** Até quantas horas antes da retirada a rotina ainda pode trocar o carro que ela mesma colocou. */
export const REMANEJAR_ATE_H = 24;

export type Alocacao = {
  reservationId: string;
  classLabel: string | null;
  start: number;
  end: number;
  pickLoc: number | null;
  retLoc: number | null;
  /** null = nenhum carro serve. */
  vehicle: FrotaVehicle | null;
  /** Dias parado antes desta reserva (desde agora, se o carro já está livre). */
  diasParado: number | null;
  transfer: Transfer | null;
  /** Carro que está no HQ (null = nenhum; senão, é um remanejamento). */
  atual: number | null;
};

export function planejarAlocacao(input: {
  vehicles: FrotaVehicle[];
  segments: FrotaSegment[];
  locations: FrotaLocation[];
  now: Date;
  /** Ajustes feitos na tela. O carro que está no HQ vale mais que o ajuste. */
  pins?: Map<string, number | "fora">;
  regras?: FrotaRegras;
  diarias?: Map<string, number>;
  pesoParado?: number;
  /** Reservas com carro que podem mudar de carro (ver remanejaveisDe). */
  remanejaveis?: Set<string>;
}): Alocacao[] {
  const t0 = input.now.getTime();
  const confirmed = input.segments.filter((s) => s.status === "confirmed");
  const byRes = new Map<string, FrotaSegment[]>();
  for (const s of confirmed)
    byRes.set(s.reservation_id, [...(byRes.get(s.reservation_id) ?? []), s]);

  const pins = new Map(input.pins);
  const segments: FrotaSegment[] = [];
  for (const [id, list] of byRes) {
    list.sort((a, b) => a.seq - b.seq);
    const hq = list.find((s) => s.vehicle_id != null);
    if (hq) {
      if (list.length === 1 && input.remanejaveis?.has(id)) pins.delete(id);
      else pins.set(id, hq.vehicle_id!);
      segments.push(...list);
    } else {
      // Sem carro em nenhum trecho: um carro só, da primeira retirada à última devolução.
      const last = list[list.length - 1]!;
      segments.push({
        ...list[0]!,
        return_at: last.return_at,
        return_location_id: last.return_location_id,
      });
    }
  }

  const plan = planFrota({
    ...input,
    segments,
    pins,
    horizonDays: ALOCACAO_DIAS,
    pesoParado: input.pesoParado ?? COST.idle,
    custoRemanejo: COST.realloc,
    // A rotina não dá upgrade: sem isto, o plano contaria com um que ninguém vai aplicar.
    regras: {
      ...(input.regras ?? REGRAS_PADRAO),
      categoriasSemUpgrade: CATEGORY_RANK.map((c) => c.label),
    },
  });

  const byId = new Map(input.vehicles.map((v) => [v.id, v]));
  const classLabel = new Map(input.vehicles.map((v) => [v.vehicle_class_id, v.class_label]));
  const transferOf = new Map(plan.transfers.map((t) => [t.toReservation, t]));
  const semSolucao = new Set(
    plan.suggestions
      .filter((s) => s.kind === "nenhuma" && s.reason === "conflito")
      .map((s) => s.reservationId),
  );
  const ends = new Map<number, number[]>();
  for (const s of segments) {
    const v = plan.assignment.get(s.reservation_id) ?? s.vehicle_id;
    if (v != null) ends.set(v, [...(ends.get(v) ?? []), Date.parse(s.return_at)]);
  }

  return segments
    .filter((s) => plan.assignment.has(s.reservation_id))
    .map((s) => {
      const id = s.reservation_id;
      const vid = semSolucao.has(id) ? null : plan.assignment.get(id);
      const vehicle = vid == null ? null : (byId.get(vid) ?? null);
      const start = Date.parse(s.pick_up_at);
      const cls = classLabel.get(s.vehicle_class_id) ?? null;
      const livre = Math.max(t0, ...(ends.get(vehicle?.id ?? -1) ?? []).filter((e) => e <= start));
      return {
        reservationId: id,
        classLabel: cls,
        start,
        end: Date.parse(s.return_at),
        pickLoc: s.pick_up_location_id,
        retLoc: s.return_location_id,
        vehicle,
        diasParado: vehicle ? Math.max(0, (start - livre) / 86_400_000) : null,
        transfer: vehicle ? (transferOf.get(id) ?? null) : null,
        atual: s.vehicle_id,
      };
    })
    .filter((a) => a.atual == null || (a.vehicle != null && a.vehicle.id !== a.atual))
    .sort((a, b) => a.start - b.start || a.reservationId.localeCompare(b.reservationId));
}

export const AUTOMATICO = "automático";

/** Registro do HQ com sucesso. As listas vêm do mais novo para o mais antigo. */
export type RegistroCarro = {
  reservation_id: string;
  vehicle_id: number;
  user_email: string | null;
};

/** Diz se o carro que está na reserva foi a rotina que colocou (último registro com sucesso). */
export function carroDaRotina(log: RegistroCarro[]) {
  const ultimo = new Map<string, RegistroCarro>();
  for (const l of log) if (!ultimo.has(l.reservation_id)) ultimo.set(l.reservation_id, l);
  return (reservationId: string, vehicleId: number | null): boolean => {
    const l = ultimo.get(reservationId);
    return l?.user_email === AUTOMATICO && l.vehicle_id === vehicleId;
  };
}

/**
 * Reservas que a rotina pode mudar de carro: o carro atual foi ela que colocou (último registro com
 * sucesso), a retirada é daqui a mais de REMANEJAR_ATE_H e ninguém marcou a transferência como feita.
 */
export function remanejaveisDe(input: {
  segments: FrotaSegment[];
  /** Registros do HQ com sucesso, do mais novo para o mais antigo. */
  log: RegistroCarro[];
  /** Chaves de fleet_transfers_done. */
  feitos: Set<string>;
  now: Date;
}): Set<string> {
  const daRotina = carroDaRotina(input.log);
  const limite = input.now.getTime() + REMANEJAR_ATE_H * 3_600_000;
  return new Set(
    input.segments
      .filter(
        (s) =>
          daRotina(s.reservation_id, s.vehicle_id) &&
          Date.parse(s.pick_up_at) > limite &&
          !input.feitos.has(`${s.vehicle_id}|${s.reservation_id}`) &&
          !input.feitos.has(`ajuste|${s.reservation_id}`),
      )
      .map((s) => s.reservation_id),
  );
}

/**
 * Próxima gravação possível: o carro de destino não pode estar esperando outra reserva sair dele.
 * null = o que sobrou é troca em círculo (ou depende de uma que falhou): fica como está.
 */
export function proximaGravacao(pendentes: Alocacao[], presas: Alocacao[]): Alocacao | null {
  const ocupa = [...pendentes, ...presas];
  return pendentes.find((a) => !ocupa.some((b) => b !== a && b.atual === a.vehicle?.id)) ?? null;
}
