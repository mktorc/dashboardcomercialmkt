import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
const { propostaDatas } = await import("@/lib/sync/clickmassa-opportunities.server");

const opp = (cf: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id: 26874,
  contactId: 292756,
  status: "lost",
  pipelineStepId: 4,
  pipelineStep: { name: "Proposta enviada" },
  createdAt: "2026-12-09T15:00:00.000Z",
  contact: { customFields: cf },
  ...extra,
});

describe("datas da viagem das propostas", () => {
  it("lê entrega, retorno e categoria (ISO e texto sem ano)", () => {
    const p = propostaDatas(
      opp({
        "data e hora de entrega ": "2027-02-18T21:00:00.000Z",
        "data e hora de retorno": "25/02 10h",
        categoria: "Minivan",
        "local de entrega": "MCO",
      }),
    )!;
    expect(p).toMatchObject({
      opportunity_id: "26874",
      lead_id: "cm-292756",
      status: "lost",
      entrega: "2027-02-18",
      retorno: "2027-02-25",
      categoria: "Minivan",
      local_entrega: "MCO",
    });
  });
  it("ignora sem data e fora do funil Comercial", () => {
    expect(propostaDatas(opp({ categoria: "SUV" }))).toBeNull();
    expect(
      propostaDatas(opp({ "data e hora de entrega": "2027-01-03" }, { pipelineStepId: 9 })),
    ).toBeNull();
  });
});
