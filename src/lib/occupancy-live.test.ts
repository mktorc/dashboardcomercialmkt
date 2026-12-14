import { describe, expect, it } from "vitest";
import { aplicarAoVivo, type DadosVivos } from "./occupancy-live";
import type { PacePayload } from "./occupancy-pace";

const min = (iso: string) => Date.parse(iso) / 60000;
const payload: PacePayload = {
  versao: 7,
  gerado_em: "",
  hoje: "2026-12-13",
  de: "2026-12-12",
  ate: "2026-12-16",
  categorias: ["SUV", "Van"],
  params: { n_evento: 2, n_dow: 8, n_saz: 15, estatistica: "media" },
  cal: {},
  linhas: [
    { d: "2026-12-12", c: "SUV", f: 1, g: 3, a: [5, 9] },
    { d: "2026-12-13", c: "SUV", f: 2, a: [1, 1], x: [[10, 2]] },
    { d: "2026-12-14", c: "SUV", f: 2, a: [] },
  ],
  t: [
    [0, min("2026-12-01T10:00Z"), min("2026-12-12T10:00Z")],
    [0, min("2026-12-11T10:00Z"), min("2026-12-13T10:00Z")],
  ],
};
const carro = (id: number, classe: number, label: string, exit: string | null = null) => ({
  id,
  entry_date: "2025-01-01T00:00:00+00:00",
  exit_date: exit,
  vehicle_class_id: classe,
  class_label: label,
});
const trecho = (id: string, de: string, ate: string, carroId: number | null, classe: number) => ({
  reservation_id: id,
  pick_up_at: `${de}T23:30:00+00:00`,
  return_at: `${ate}T01:00:00+00:00`,
  vehicle_id: carroId,
  vehicle_class_id: classe,
});
const reserva = (id: string, criada: string, rack: number | null) => ({
  reservation_id: id,
  created_at: `${criada}T12:00:00+00:00`,
  rack_rate: rack,
});
const dados: DadosVivos = {
  frota: [
    carro(1, 2, "SUV"),
    carro(2, 2, "SUV", "2026-12-15T00:00:00+00:00"),
    carro(3, 5, "Van"),
    carro(4, 7, "Extra"), // classe fora da publicação: não conta
  ],
  // A trocou de carro: SUV até 14, Van depois (4 + 2 dias: diária = 600 ÷ 6).
  trechos: [
    trecho("A", "2026-12-11", "2026-12-14", 1, 2),
    trecho("A", "2026-12-14", "2026-12-15", 3, 2),
    trecho("B", "2026-12-14", "2026-12-20", null, 2),
    trecho("C", "2026-12-14", "2026-12-15", 4, 7),
  ],
  reservas: [
    reserva("A", "2026-12-01", 600),
    reserva("B", "2026-12-14", null),
    reserva("C", "2026-12-01", 100),
  ],
};

describe("ocupação ao vivo", () => {
  const r = aplicarAoVivo(payload, dados, "2026-12-14")!;
  const l = (d: string, c: string) => r.linhas.find((x) => x.d === d && x.c === c);
  it("refaz da posição publicada em diante e preserva o passado e as canceladas", () => {
    expect(r.hoje).toBe("2026-12-14");
    expect(r.linhas[0]).toBe(payload.linhas[0]);
    expect(l("2026-12-13", "SUV")).toEqual({
      d: "2026-12-13",
      c: "SUV",
      f: 2,
      a: [12],
      m: [100],
      x: [[10, 2]],
    });
  });
  it("conta retirada e devolução, pela categoria do carro, e o carro que saiu deixa a frota", () => {
    expect(l("2026-12-14", "SUV")).toMatchObject({ f: 2, a: [0, 13], m: [0, 100] });
    expect(l("2026-12-14", "Van")).toMatchObject({ f: 1, a: [13], m: [100] });
    expect(l("2026-12-15", "SUV")).toMatchObject({ f: 1, a: [1] });
    expect(l("2026-12-16", "Van")).toMatchObject({ f: 1, a: [] });
    expect(r.linhas.at(-1)!.d).toBe("2026-12-16");
  });
  it("trechos: devolvidos antes da publicação ficam, os outros são trocados sem duplicar", () => {
    expect(r.t).toHaveLength(4);
    expect(r.t![0]).toEqual(payload.t![0]);
  });
  it("leitura vazia não vira ocupação zerada", () => {
    expect(aplicarAoVivo(payload, { ...dados, trechos: [] }, "2026-12-14")).toBeNull();
    expect(aplicarAoVivo(payload, { ...dados, frota: [] }, "2026-12-14")).toBeNull();
  });
});
