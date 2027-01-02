// Aviso da fila de ações: troca sugerida numa reserva cujo carro foi escolhido pela equipe (não pela
// alocação automática). Se o carro atual também atende, a troca é opcional: só economiza viagens.

import {
  computeFrota,
  type FrotaLocation,
  type FrotaSegment,
  type FrotaVehicle,
} from "@/lib/frota";
import type { Action } from "@/lib/frota-acoes";
import { carroDaRotina, type RegistroCarro } from "@/lib/frota-alocacao";

export type TrocaOpcional = {
  /** Viagens entre cidades a menos com a troca (junto com as de `junto`). */
  viagens: number;
  /** Outras reservas que mudam de carro no mesmo arranjo: a economia só vale com todas. */
  junto: string[];
};

/** Conta as viagens das próximas reservas dos carros, inclusive as de depois da janela da fila. */
const HORIZONTE_DIAS = 90;

export function trocasOpcionais(input: {
  actions: Action[];
  vehicles: FrotaVehicle[];
  segments: FrotaSegment[];
  locations: FrotaLocation[];
  now: Date;
  /** Registros do HQ com sucesso, do mais novo para o mais antigo. */
  log: RegistroCarro[];
  /** Ajustes feitos na tela, que o HQ pode ainda não mostrar. */
  pins?: Map<string, number | "fora">;
}): Map<string, TrocaOpcional> {
  const { vehicles, locations, now } = input;
  const daRotina = carroDaRotina(input.log);
  const mudancas = input.actions.filter(
    (a) => a.vehicle != null && a.vehicle.id !== a.currentVehicle?.id,
  );

  // Trocas que passam pelos mesmos carros formam um arranjo só.
  const grupos: { carros: Set<number>; acoes: Action[] }[] = [];
  for (const a of mudancas) {
    const novo = { carros: new Set([a.vehicle!.id]), acoes: [a] };
    if (a.currentVehicle) novo.carros.add(a.currentVehicle.id);
    for (const g of grupos.filter((x) => [...x.carros].some((c) => novo.carros.has(c)))) {
      g.carros.forEach((c) => novo.carros.add(c));
      novo.acoes.push(...g.acoes);
      grupos.splice(grupos.indexOf(g), 1);
    }
    grupos.push(novo);
  }

  const segments = input.segments
    .filter((s) => input.pins?.get(s.reservation_id) !== "fora")
    .map((s) => {
      const pin = input.pins?.get(s.reservation_id);
      return typeof pin === "number" ? { ...s, vehicle_id: pin } : s;
    });
  // A fila decide o carro do primeiro trecho de cada reserva.
  const primeiro = new Map<string, number>();
  for (const s of segments)
    primeiro.set(s.reservation_id, Math.min(s.seq, primeiro.get(s.reservation_id) ?? s.seq));

  const out = new Map<string, TrocaOpcional>();
  for (const g of grupos) {
    // Alguém do arranjo está sem carro: a troca é para atender essa reserva.
    if (g.acoes.some((a) => a.currentVehicle == null)) continue;
    const contar = (carroDe: (a: Action) => number) => {
      const carro = new Map(g.acoes.map((a) => [a.reservationId, carroDe(a)]));
      const agenda = segments
        .map((s) =>
          carro.has(s.reservation_id) && s.seq === primeiro.get(s.reservation_id)
            ? { ...s, vehicle_id: carro.get(s.reservation_id)! }
            : s,
        )
        .filter((s) => s.vehicle_id != null && g.carros.has(s.vehicle_id));
      const { transfers } = computeFrota(
        vehicles.filter((v) => g.carros.has(v.id)),
        agenda,
        locations,
        now,
        HORIZONTE_DIAS,
      );
      const conflitos = transfers.filter((t) => t.urgency === "conflito").length;
      return { conflitos, viagens: transfers.length - conflitos };
    };
    const atual = contar((a) => a.currentVehicle!.id);
    const plano = contar((a) => a.vehicle!.id);
    // Com os carros atuais, algum não chega a tempo: a troca é necessária.
    if (atual.conflitos > plano.conflitos) continue;
    for (const a of g.acoes) {
      if (daRotina(a.reservationId, a.currentVehicle!.id)) continue;
      out.set(a.reservationId, {
        viagens: Math.max(0, atual.viagens - plano.viagens),
        junto: g.acoes
          .filter((x) => x !== a)
          .map((x) => x.reservationId)
          .sort(),
      });
    }
  }
  return out;
}

/** "Carro escolhido pela equipe: troca opcional, evita 3 viagens… (junto com a troca da reserva 8047)." */
export function textoTrocaOpcional(t: TrocaOpcional): string {
  const evita = t.viagens
    ? `, evita ${t.viagens} ${t.viagens === 1 ? "viagem" : "viagens"} entre Orlando e Miami`
    : "";
  const junto = t.junto.length
    ? ` (junto com a troca ${t.junto.length === 1 ? "da reserva" : "das reservas"} ${t.junto.join(", ")})`
    : "";
  return `Carro escolhido pela equipe: troca opcional${evita}${evita ? junto : ""}.`;
}
