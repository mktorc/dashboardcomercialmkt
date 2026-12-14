import { describe, expect, it } from "vitest";
import { contraNormal, repeteMesa, repetePatio } from "./erros-preco";

describe("erros de preço: está se repetindo?", () => {
  it("mesa: só o mês vendendo rápido demais conta como agora; muito atrás não se repete", () => {
    expect(repeteMesa("repetindo")).toBe("agora");
    expect(repeteMesa("acelerado")).toBe("agora");
    expect(repeteMesa("risco")).toBe("olho");
    expect(repeteMesa("desacelerou")).toBe("olho");
    expect(repeteMesa("atrasado")).toBe("nao");
    expect(repeteMesa("passou")).toBe("nao");
  });
  it("pátio: tarifa 5% ou mais acima do normal do mês", () => {
    expect(repetePatio(0.23)).toBe("agora");
    expect(repetePatio(0.02)).toBe("olho");
    expect(repetePatio(-0.1)).toBe("nao");
    expect(repetePatio(null)).toBe("olho");
  });
  it("diz o lado certo quando está atrás (antes saía '−37 p.p. vendido a mais')", () => {
    expect(contraNormal(-37.2)).toBe("37 pontos abaixo do normal");
    expect(contraNormal(1)).toBe("1 ponto acima do normal");
    expect(contraNormal(0.3)).toBe("no normal");
  });
});
