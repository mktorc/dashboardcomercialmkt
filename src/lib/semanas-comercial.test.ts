import { describe, expect, it } from "vitest";
import { semanasComercial, vereditoSemana } from "@/lib/semanas-comercial";

// 15/12/2026 é uma terça-feira: a semana corrente vai de 14/12 (segunda) até hoje.
const HOJE = "2026-12-15";
const opp = (dia: string, hora = "15:00") => ({ created_at: `${dia}T${hora}:00.000Z` });
const res = (dia: string, valor = 100) => ({
  created_at: `${dia}T15:00:00.000Z`,
  status: "confirmed",
  rack_rate: valor,
});

describe("semanasComercial", () => {
  it("monta semanas de segunda a domingo, a corrente parcial", () => {
    const s = semanasComercial([], [], HOJE, 2);
    expect(s[0]).toMatchObject({ inicio: "2026-12-14", fim: "2026-12-15", parcial: true, dias: 2 });
    expect(s[1]).toMatchObject({ inicio: "2026-12-07", fim: "2026-12-13", parcial: false });
  });

  it("conta oportunidade pelo dia de Brasília e ignora reserva não confirmada", () => {
    const s = semanasComercial(
      // 14/12 às 01h UTC ainda é domingo, 13/12, em Brasília.
      [opp("2026-12-14", "01:00"), opp("2026-12-14")],
      [res("2026-12-14", 250), { ...res("2026-12-15"), status: "cancelled" }],
      HOJE,
      2,
    );
    expect(s[0]).toMatchObject({ oportunidades: 1, reservas: 1, faturamento: 250, conversao: 1 });
    expect(s[1]!.oportunidades).toBe(1);
  });
});

describe("vereditoSemana", () => {
  const semana = (oportunidades: number, reservas: number) => ({
    inicio: "",
    fim: "",
    parcial: false,
    dias: 7,
    oportunidades,
    reservas,
    faturamento: 0,
    conversao: reservas / oportunidades,
  });
  const base = [semana(200, 30), semana(200, 30), semana(200, 30), semana(200, 30)];

  it("diz pior, melhor ou normal pela conversão contra as 4 semanas anteriores", () => {
    expect(vereditoSemana([semana(200, 12), ...base])?.tipo).toBe("pior");
    expect(vereditoSemana([semana(200, 50), ...base])?.tipo).toBe("melhor");
    expect(vereditoSemana([semana(200, 28), ...base])?.tipo).toBe("normal");
  });

  it("não julga semana com poucas oportunidades", () => {
    expect(vereditoSemana([semana(10, 0), ...base])).toBeNull();
  });
});
