import { describe, expect, it } from "vitest";
import type { FrotaLocation, FrotaSegment, FrotaVehicle } from "./frota";
import { planejarAlocacao, proximaGravacao, remanejaveisDe, type Alocacao } from "./frota-alocacao";
import { COST } from "./frota-otimizador";

const locations: FrotaLocation[] = [
  { id: 1, name: "MCO", region: "Orlando" },
  { id: 2, name: "MIA", region: "Miami" },
];
const now = new Date("2026-12-30T12:00:00Z");
const car = (id: number, loc: number, cls = 2): FrotaVehicle => ({
  id,
  plate: `P${id}`,
  label: `Carro ${id}`,
  vehicle_class_id: cls,
  class_label: cls === 2 ? "Midsize Suv" : "Fullsize Suv",
  current_location_id: loc,
  exit_date: null,
});
const seg = (
  id: string,
  vehicle: number | null,
  from: string,
  to: string,
  loc: number,
  seq = 0,
): FrotaSegment => ({
  reservation_id: id,
  seq,
  status: "confirmed",
  pick_up_at: `${from}:00Z`,
  return_at: `${to}:00Z`,
  vehicle_id: vehicle,
  vehicle_class_id: 2,
  pick_up_location_id: loc,
  return_location_id: loc,
});
const run = (vehicles: FrotaVehicle[], segments: FrotaSegment[], pesoParado: number = COST.idle) =>
  new Map(
    planejarAlocacao({ vehicles, segments, locations, now, pesoParado }).map((a) => [
      a.reservationId,
      a,
    ]),
  );

describe("planejarAlocacao", () => {
  // Carro devolvido em Orlando no dia 30; as duas reservas se sobrepõem, só cabe uma.
  const exemplo = [
    seg("EM_CURSO", 1, "2026-12-20T12:00", "2026-12-30T15:00", 1),
    seg("MIAMI", null, "2026-12-31T15:00", "2027-01-08T12:00", 2),
    seg("ORLANDO", null, "2027-01-03T15:00", "2027-01-10T12:00", 1),
  ];

  it("calendário antes da logística: pega Miami dia 31, não Orlando dia 3", () => {
    const a = run([car(1, 1)], exemplo);
    expect(a.get("MIAMI")!.vehicle?.id).toBe(1);
    expect(a.get("MIAMI")!.transfer?.fromRegion).toBe("Orlando");
    expect(a.get("MIAMI")!.diasParado).toBeCloseTo(1);
    expect(a.get("ORLANDO")!.vehicle).toBeNull();
    // Sem o peso do carro parado, a logística ganhava.
    expect(run([car(1, 1)], exemplo, 0).get("ORLANDO")!.vehicle?.id).toBe(1);
  });

  it("logística desempata: mesmo encaixe, usa o carro que já está na cidade", () => {
    const a = run([car(1, 1), car(2, 2)], [exemplo[1]!]);
    expect(a.get("MIAMI")!.vehicle?.id).toBe(2);
    expect(a.get("MIAMI")!.transfer).toBeNull();
  });

  it("não mexe em quem já tem carro no HQ, nem com ajuste dizendo outro", () => {
    const segs = [
      seg("COM", 1, "2027-01-02T12:00", "2027-01-08T12:00", 1),
      seg("SEM", null, "2027-01-03T12:00", "2027-01-06T12:00", 1),
    ];
    const r = planejarAlocacao({
      vehicles: [car(1, 1)],
      segments: segs,
      locations,
      now,
      pins: new Map([["COM", "fora"]]),
    });
    expect(r.map((x) => [x.reservationId, x.vehicle])).toEqual([["SEM", null]]);
  });

  it("reserva com vários trechos segura o carro até a última devolução", () => {
    const segs = [
      seg("DOIS", null, "2026-12-31T12:00", "2027-01-03T12:00", 1),
      seg("DOIS", null, "2027-01-03T12:00", "2027-01-08T12:00", 1, 1),
      seg("OUTRA", null, "2027-01-05T12:00", "2027-01-07T12:00", 1),
    ];
    const a = run([car(1, 1)], segs);
    expect([...a.values()].filter((x) => x.vehicle).length).toBe(1);
  });

  it("não conta com upgrade", () => {
    const a = run(
      [car(1, 1), car(5, 1, 5), car(6, 1, 5)],
      [
        seg("OCUPA", 1, "2027-01-01T12:00", "2027-01-20T12:00", 1),
        seg("UP", null, "2027-01-02T12:00", "2027-01-05T12:00", 1),
      ],
    );
    expect(a.get("UP")!.vehicle).toBeNull();
  });
});

describe("remanejamento", () => {
  // Carro 1 volta dia 8 e a VELHA sai com ele só no dia 10: o dia 9 fica perdido.
  const base = [
    seg("F1", 1, "2026-12-28T12:00", "2027-01-08T12:00", 1),
    seg("F2", 2, "2026-12-28T12:00", "2027-01-09T18:00", 1),
    seg("VELHA", 1, "2027-01-10T12:00", "2027-01-16T12:00", 1),
  ];
  const nova = seg("NOVA", null, "2027-01-08T18:00", "2027-01-15T12:00", 1);
  const plano = (segments: FrotaSegment[], livres = true) =>
    planejarAlocacao({
      vehicles: [car(1, 1), car(2, 1), car(3, 1)],
      segments,
      locations,
      now,
      ...(livres ? { remanejaveis: new Set(["VELHA"]) } : {}),
    }).map((a) => [a.reservationId, a.atual, a.vehicle?.id]);

  it("reserva nova fecha o buraco do dia 9 e a antiga muda de carro", () => {
    expect(plano([...base, nova])).toEqual([
      ["NOVA", null, 1],
      ["VELHA", 1, 2],
    ]);
    // Travada (carro da equipe ou menos de 24 h): a nova usa o carro que sobrou.
    expect(plano([...base, nova], false)).toEqual([["NOVA", null, 3]]);
  });

  it("depois de remanejar, a rodada seguinte não mexe em nada", () => {
    const depois = [base[0]!, base[1]!, { ...base[2]!, vehicle_id: 2 }, { ...nova, vehicle_id: 1 }];
    expect(plano(depois)).toEqual([]);
  });

  it("nunca deixa sem carro quem já tinha", () => {
    const r = planejarAlocacao({
      vehicles: [car(1, 1)],
      segments: [base[0]!, base[2]!, nova],
      locations,
      now,
      remanejaveis: new Set(["VELHA"]),
    });
    expect(r.map((a) => [a.reservationId, a.vehicle])).toEqual([["NOVA", null]]);
  });

  it("só remaneja carro que a rotina colocou, a mais de 24 h da retirada", () => {
    const s = (id: string, from: string) => seg(id, 1, from, "2027-01-20T12:00", 1);
    const segments = [
      s("AUTO", "2027-01-05T12:00"),
      s("PERTO", "2026-12-31T11:00"),
      s("EQUIPE", "2027-01-05T12:00"),
      s("MUDOU", "2027-01-05T12:00"),
      s("LEVADO", "2027-01-05T12:00"),
      s("SEM_REGISTRO", "2027-01-05T12:00"),
    ];
    const l = (reservation_id: string, user_email = "automático", vehicle_id = 1) => ({
      reservation_id,
      user_email,
      vehicle_id,
    });
    const r = remanejaveisDe({
      segments,
      log: [
        l("AUTO"),
        l("PERTO"),
        l("EQUIPE", "alguem@orc"),
        l("EQUIPE"),
        l("MUDOU", "automático", 9),
        l("LEVADO"),
      ],
      feitos: new Set(["1|LEVADO"]),
      now,
    });
    expect([...r]).toEqual(["AUTO"]);
  });

  it("grava primeiro quem libera o carro; círculo ou falha não segue", () => {
    const a = (id: string, atual: number | null, para: number) =>
      ({ reservationId: id, atual, vehicle: car(para, 1) }) as Alocacao;
    const novaA = a("NOVA", null, 1);
    const velha = a("VELHA", 1, 2);
    expect(proximaGravacao([novaA, velha], [])).toBe(velha);
    expect(proximaGravacao([novaA], [])).toBe(novaA);
    expect(proximaGravacao([novaA], [velha])).toBeNull();
    expect(proximaGravacao([a("X", 1, 2), a("Y", 2, 1)], [])).toBeNull();
  });
});
