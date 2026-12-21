import { describe, expect, it } from "vitest";
import { periodoAnterior } from "./objecoes";

describe("periodoAnterior", () => {
  it("pega os mesmos dias logo antes", () => {
    expect(periodoAnterior("2026-12-15", "2026-12-21")).toEqual({
      de: "2026-12-08",
      ate: "2026-12-14",
      dias: 7,
    });
  });
  it("atravessa o mês", () => {
    expect(periodoAnterior("2026-12-01", "2026-12-21")).toEqual({
      de: "2026-11-10",
      ate: "2026-11-30",
      dias: 21,
    });
  });
});
