import { beforeEach, expect, it, vi } from "vitest";

type Linha = Record<string, unknown>;
const tabelas: Record<string, Linha[]> = {};

// Banco de mentira: aplica de verdade os filtros e a ordem que a função pede.
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from(tabela: string) {
      let linhas = [...(tabelas[tabela] ?? [])];
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => ((linhas = linhas.filter((l) => l[c] === v)), q),
        in: (c: string, vs: unknown[]) => ((linhas = linhas.filter((l) => vs.includes(l[c]))), q),
        order: (c: string) => (linhas.sort((a, b) => String(a[c]).localeCompare(String(b[c]))), q),
        limit: (n: number) => ((linhas = linhas.slice(0, n)), q),
        abortSignal: async () => ({ data: linhas, error: null }),
      };
      return q;
    },
  },
}));

import { primeiroVendedorInstagram } from "./fila-canal.server";

const lead = (created_at: string, vendedor_cm_user_id: number, canal: string | null) => ({
  created_at,
  vendedor_cm_user_id,
  canal,
  telefone: "1111222233334444",
});

beforeEach(() => {
  tabelas["vendedores"] = [
    { cm_user_id: 1, nome: "Ana" },
    { cm_user_id: 2, nome: "Beto" },
  ];
  tabelas["historico_leads"] = [
    lead("2026-12-12", 2, "instagram"),
    lead("2026-12-11", 1, "instagram"),
    lead("2026-12-10", 99, "instagram"), // saiu da fila
    lead("2026-12-09", 2, null), // não é do Instagram
  ];
});

it("devolve o primeiro vendedor do Instagram que ainda está na fila", async () => {
  expect((await primeiroVendedorInstagram("1111222233334444"))?.nome).toBe("Ana");
});

it("cliente novo ou sem id segue o rodízio", async () => {
  expect(await primeiroVendedorInstagram("9999")).toBeNull();
  expect(await primeiroVendedorInstagram(null)).toBeNull();
});
