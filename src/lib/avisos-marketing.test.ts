import { describe, expect, it } from "vitest";
import type { MarketingFunnel } from "./analytics";
import { avisosDoFunil } from "./avisos-marketing";

const funil = (contatos: number, criadas: number, ganhas: number): MarketingFunnel => ({
  stages: [
    { label: "1 · Contatos recebidos no ClickMassa", count: contatos },
    { label: "2 · Oportunidades criadas", count: criadas },
    { label: "3 · Oportunidades ganhas (reservas)", count: ganhas },
  ],
  metrics: [],
});

describe("avisosDoFunil", () => {
  it("avisa a queda de qualificação do Google (caso real de dez/2026)", () => {
    const avisos = avisosDoFunil("google", funil(363, 90, 10), funil(198, 125, 5));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]!.texto).toBe("Google Ads: só 24,8% dos contatos viraram oportunidade");
    expect(avisos[0]!.detalhe).toContain("90 de 363");
  });
  it("não avisa melhora, oscilação pequena nem amostra pequena", () => {
    expect(avisosDoFunil("meta", funil(400, 300, 30), funil(400, 280, 20))).toEqual([]);
    expect(avisosDoFunil("meta", funil(400, 270, 20), funil(400, 285, 22))).toEqual([]);
    expect(avisosDoFunil("meta", funil(20, 2, 0), funil(20, 15, 5))).toEqual([]);
  });
  it("ignora etapa maior que a anterior", () =>
    expect(avisosDoFunil("meta", funil(100, 140, 5), funil(100, 90, 5))).toEqual([]));
});

it("lê valores digitados com vírgula, milhar ou ponto decimal", async () => {
  const { lerValor } = await import("@/components/dashboard/MetasMarketing");
  expect(["8,50", "1.234,5", "8.5", "110", " "].map(lerValor)).toEqual([
    8.5,
    1234.5,
    8.5,
    110,
    null,
  ]);
});
