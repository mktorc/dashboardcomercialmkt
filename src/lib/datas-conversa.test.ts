import { describe, expect, it } from "vitest";
import { periodoNoTexto } from "./datas-conversa";

const hoje = new Date("2026-12-21T12:00:00Z");
describe("periodoNoTexto", () => {
  it("virada de ano sem ano escrito", () => {
    expect(periodoNoTexto("Período 27/12 a 02/1", hoje)).toEqual({
      de: "2026-12-27",
      ate: "2027-01-02",
    });
  });
  it("data passada vai para o ano seguinte e ano curto é aceito", () => {
    expect(periodoNoTexto("de 10/01 até 15-01-27", hoje)).toEqual({
      de: "2027-01-10",
      ate: "2027-01-15",
    });
  });
  it("ignora valores e datas impossíveis", () => {
    expect(periodoNoTexto("paguei 31/02 e 3300", hoje)).toBeNull();
    expect(periodoNoTexto("só 23/12", hoje)).toBeNull();
  });
});
