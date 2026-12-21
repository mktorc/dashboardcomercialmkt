import { describe, expect, it } from "vitest";
import { lerResposta } from "@/routes/api/public/webhooks/pesquisa-resposta";

describe("lerResposta", () => {
  it("lê nomes em português e tira o telefone", () => {
    expect(
      lerResposta({ nota: "5", telefone: "+55 (41) 98822-0690", comentario: "ótimo" }),
    ).toMatchObject({
      nota: 5,
      phone8: "88220690",
      comentario: "ótimo",
    });
  });
  it("recusa nota fora de 0 a 10", () => {
    expect(lerResposta({ rating: "57" }).nota).toBeNull();
  });
});
