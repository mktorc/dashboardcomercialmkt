import { expect, it } from "vitest";
import { formasDoNumero, numerosNoTexto } from "./fila-dois-canais";

const bate = (digitado: string, whats: string) =>
  numerosNoTexto(digitado).some((n) => formasDoNumero(whats).includes(n));

it.each([
  "11900001234",
  "(11) 90000-1234",
  "meu zap é +55 11 90000 1234, obrigada",
  "011 90000-1234",
  "1100001234",
])("reconhece %s", (t) => {
  expect(bate(t, "5511900001234")).toBe(true);
  expect(bate(t, "551100001234")).toBe(true);
});

it("reconhece número dos EUA", () => {
  expect(bate("(407) 555-0123", "14075550123")).toBe(true);
  expect(bate("+1 407 555 0123", "14075550123")).toBe(true);
});

it("não confunde com outro número, data, link ou código", () => {
  expect(bate("11900001235", "5511900001234")).toBe(false);
  expect(numerosNoTexto("de 12/12/2026 a 18/12/2026")).toEqual([]);
  expect(numerosNoTexto("https://api.whatsapp.com/send?phone=15555550123")).toEqual([]);
  expect(numerosNoTexto("ID: aWdfZAG1784140567945")).toEqual([]);
  expect(numerosNoTexto("1797272359375")).toEqual([]);
});
