import { describe, expect, it } from "vitest";
import { pct } from "@/lib/analytics";
import { colorByName, usdAxis } from "./chart-theme";

describe("tema dos gráficos", () => {
  it("não arredonda os passos do eixo em dólar", () => {
    expect([0, 800, 1500, 3000, 4500].map(usdAxis)).toEqual([
      "$0",
      "$800",
      "$1,5k",
      "$3k",
      "$4,5k",
    ]);
  });
  it("mantém a cor da pessoa em qualquer ordem da lista", () => {
    expect(colorByName(["Mauro", "Ana"])("Ana")).toBe(colorByName(["Ana", "Mauro", "Ana"])("Ana"));
  });
  it("porcentagem com vírgula", () => expect(pct(0.054)).toBe("5,4%"));
});
