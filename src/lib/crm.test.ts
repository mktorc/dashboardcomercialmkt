import { describe, expect, it } from "vitest";
import {
  agruparTarefas,
  colunas,
  diasDesde,
  grupoTarefa,
  limparBusca,
  tarefasPorCard,
} from "./crm";

const agora = new Date(2026, 11, 22, 12, 0); // 22/12 12h local

describe("grupoTarefa", () => {
  it("priorizada vence o prazo", () => {
    expect(
      grupoTarefa({ priorizada: true, vence_em: new Date(2026, 11, 1).toISOString() }, agora),
    ).toBe("priorizadas");
  });
  it("separa atrasada, hoje, próximas e sem data", () => {
    const t = (d: Date | null) =>
      grupoTarefa({ priorizada: false, vence_em: d?.toISOString() ?? null }, agora);
    expect(t(new Date(2026, 11, 22, 9))).toBe("atrasadas");
    expect(t(new Date(2026, 11, 22, 18))).toBe("hoje");
    expect(t(new Date(2026, 11, 23, 8))).toBe("proximas");
    expect(t(null)).toBe("sem_data");
  });
});

describe("agruparTarefas", () => {
  it("ordena cada grupo pelo prazo", () => {
    const a = { priorizada: false, vence_em: new Date(2026, 11, 20).toISOString() };
    const b = { priorizada: false, vence_em: new Date(2026, 11, 10).toISOString() };
    expect(agruparTarefas([a, b], agora).atrasadas).toEqual([b, a]);
  });
});

describe("tarefasPorCard", () => {
  it("conta pendentes e atrasadas por card e ignora tarefa sem card", () => {
    const m = tarefasPorCard(
      [
        { oportunidade_id: "x", vence_em: new Date(2026, 11, 1).toISOString() },
        { oportunidade_id: "x", vence_em: null },
        { oportunidade_id: null, vence_em: null },
      ],
      agora,
    );
    expect(m.get("x")).toEqual({ pendentes: 2, atrasadas: 1 });
    expect(m.size).toBe(1);
  });
});

describe("colunas", () => {
  it("segue a ordem das etapas e soma o valor da coluna", () => {
    const etapas = [
      { id: 2, funil_id: 1, nome: "B", ordem: 2 },
      { id: 1, funil_id: 1, nome: "A", ordem: 1 },
    ];
    const c = colunas(etapas, [
      { etapa_id: 1, valor: 100, criado_em: "2026-12-01" },
      { etapa_id: 1, valor: 50, criado_em: "2026-12-05" },
      { etapa_id: 2, valor: 10, criado_em: "2026-12-02" },
    ]);
    expect(c.map((x) => x.etapa.nome)).toEqual(["A", "B"]);
    expect(c[0]!.total).toBe(150);
    expect(c[0]!.cards[0]!.criado_em).toBe("2026-12-05");
  });
});

it("diasDesde não fica negativo", () => {
  expect(diasDesde(new Date(2026, 11, 20, 12).toISOString(), agora)).toBe(2);
  expect(diasDesde(new Date(2026, 11, 30).toISOString(), agora)).toBe(0);
});

it("limparBusca tira o que quebraria o filtro do banco", () => {
  expect(limparBusca("ana, (silva)%")).toBe("ana   silva");
});
