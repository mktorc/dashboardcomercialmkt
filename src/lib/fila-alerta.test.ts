import { describe, expect, it } from "vitest";
import { deveAvisar, textoAviso } from "./fila-alerta";

const h = (hm: string) => `2026-12-28T${hm}:00Z`;

describe("deveAvisar", () => {
  it("não avisa sem lead esperando", () => {
    expect(deveAvisar([], null, Date.parse(h("01:00")))).toBe(false);
  });
  it("avisa no primeiro lead", () => {
    expect(deveAvisar([h("01:15")], null, Date.parse(h("01:16")))).toBe(true);
  });
  it("não repete antes de 30 min, mesmo com lead novo", () => {
    expect(deveAvisar([h("01:15"), h("01:25")], h("01:16"), Date.parse(h("01:26")))).toBe(false);
  });
  it("não repete pelos mesmos leads", () => {
    expect(deveAvisar([h("01:15")], h("01:16"), Date.parse(h("03:00")))).toBe(false);
  });
  it("avisa de novo depois de 30 min se chegou lead novo", () => {
    expect(deveAvisar([h("01:15"), h("01:25")], h("01:16"), Date.parse(h("01:50")))).toBe(true);
  });
});

it("texto no singular e no plural", () => {
  expect(textoAviso(1)).toMatch(/^1 lead esperando/);
  expect(textoAviso(16)).toMatch(/^16 leads esperando/);
});
