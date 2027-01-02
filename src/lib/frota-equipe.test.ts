import { describe, expect, it } from "vitest";
import type { FrotaLocation, FrotaSegment, FrotaVehicle } from "./frota";
import { buildActions } from "./frota-acoes";
import { AUTOMATICO } from "./frota-alocacao";
import { textoTrocaOpcional, trocasOpcionais } from "./frota-equipe";

const locations: FrotaLocation[] = [
  { id: 1, name: "MCO", region: "Orlando" },
  { id: 2, name: "MIA", region: "Miami" },
];
const now = new Date("2027-01-02T12:00:00Z");
const car = (id: number, loc: number): FrotaVehicle => ({
  id,
  plate: `P${id}`,
  label: `Carro ${id}`,
  vehicle_class_id: 4,
  class_label: "Mini Van 8 Seats",
  current_location_id: loc,
  exit_date: null,
});
const seg = (
  id: string,
  vehicle: number | null,
  from: string,
  to: string,
  pick: number,
  ret: number,
): FrotaSegment => ({
  reservation_id: id,
  seq: 0,
  status: "confirmed",
  pick_up_at: `2027-${from}:00Z`,
  return_at: `2027-${to}:00Z`,
  vehicle_id: vehicle,
  vehicle_class_id: 4,
  pick_up_location_id: pick,
  return_location_id: ret,
});
const run = (
  vehicles: FrotaVehicle[],
  segments: FrotaSegment[],
  log: Parameters<typeof trocasOpcionais>[0]["log"] = [],
) => {
  const actions = buildActions({ vehicles, segments, locations, now });
  return { actions, opc: trocasOpcionais({ actions, vehicles, segments, locations, now, log }) };
};

// Caso real de 02/01/2027: 1 = 74ECRT, 2 = RMUM96 (parado em Orlando), 3 = 14DVHK (em Miami).
const frota = [car(1, 1), car(2, 1), car(3, 2)];
const reservas = [
  seg("7865", 1, "01-04T18:00", "01-14T20:00", 1, 2),
  seg("7761", 1, "01-15T18:00", "02-02T18:30", 1, 1),
  seg("8047", 3, "01-06T21:00", "01-11T11:00", 1, 1),
  seg("7769", 3, "01-12T06:00", "02-08T16:45", 2, 2),
];

describe("trocasOpcionais", () => {
  it("carro da equipe que atende: opcional, com as viagens do arranjo inteiro", () => {
    const { actions, opc } = run(frota, reservas);
    expect(actions.map((a) => [a.type, a.reservationId, a.vehicle?.id])).toEqual([
      ["trocar", "7865", 2],
      ["trocar", "8047", 1],
    ]);
    expect(opc.get("7865")).toEqual({ viagens: 3, junto: ["8047"] });
    expect(opc.get("8047")).toEqual({ viagens: 3, junto: ["7865"] });
  });

  it("carro que a rotina colocou não leva o aviso; se a equipe mudou depois, leva", () => {
    const l = (vehicle_id: number, user_email: string | null) => ({
      reservation_id: "7865",
      vehicle_id,
      user_email,
    });
    expect([...run(frota, reservas, [l(1, AUTOMATICO)]).opc.keys()]).toEqual(["8047"]);
    expect(run(frota, reservas, [l(9, AUTOMATICO)]).opc.has("7865")).toBe(true);
    expect(run(frota, reservas, [l(1, "a@orc"), l(1, AUTOMATICO)]).opc.has("7865")).toBe(true);
  });

  it("carro atual não chega a tempo: a troca é necessária, sem aviso", () => {
    const { actions, opc } = run(
      [car(1, 2), car(2, 1)],
      [
        seg("ANTES", 1, "01-01T10:00", "01-04T10:00", 2, 2),
        seg("R", 1, "01-04T12:00", "01-08T12:00", 1, 1),
      ],
    );
    expect(actions.map((a) => [a.type, a.reservationId])).toEqual([["trocar", "R"]]);
    expect(opc.size).toBe(0);
  });

  it("reserva sem carro (atribuir) e transferência do próprio carro não levam aviso", () => {
    expect(run([car(1, 1)], [seg("N", null, "01-04T12:00", "01-08T12:00", 1, 1)]).opc.size).toBe(0);
    const t = run([car(1, 2)], [seg("T", 1, "01-04T12:00", "01-08T12:00", 1, 1)]);
    expect(t.actions[0]!.type).toBe("transferir");
    expect(t.opc.size).toBe(0);
  });
});

it("texto do aviso", () => {
  expect(textoTrocaOpcional({ viagens: 3, junto: ["8047"] })).toBe(
    "Carro escolhido pela equipe: troca opcional, evita 3 viagens entre Orlando e Miami (junto com a troca da reserva 8047).",
  );
  expect(textoTrocaOpcional({ viagens: 1, junto: [] })).toBe(
    "Carro escolhido pela equipe: troca opcional, evita 1 viagem entre Orlando e Miami.",
  );
  expect(textoTrocaOpcional({ viagens: 0, junto: ["8047"] })).toBe(
    "Carro escolhido pela equipe: troca opcional.",
  );
});
