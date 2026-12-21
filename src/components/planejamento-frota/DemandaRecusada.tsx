import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Titulo } from "@/components/dashboard/painel";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { MESES } from "@/components/planejamento-frota/comum";

// demanda_recusada (sql-para-gravar/demanda_recusada.sql) ainda não está em types.ts.
const supabase = typedClient as unknown as SupabaseClient;

type Linha = { carro_pedido: string; mes_retirada: string | null; cotacoes: number };

const AJUDA =
  "Cotações dos últimos 90 dias em que o cliente queria alugar e não havia carro nas datas pedidas (lidas nas conversas do ClickMassa, aba Objeções do Comercial).\nCategoria e mês de retirada vêm da conversa; quando o cliente não disse, aparece como não identificada.\nÉ demanda que não vira reserva: não aparece na ocupação nem no histórico do HQ.";

/** Demanda recusada por falta de carro: a venda que o histórico de reservas não mostra. */
export function DemandaRecusada() {
  const q = useQuery({
    queryKey: ["planejamento", "demanda-recusada"],
    queryFn: async () => {
      const ate = new Date();
      const de = new Date(ate.getTime() - 90 * 864e5);
      const { data, error } = await supabase.rpc("demanda_recusada", {
        de: de.toISOString(),
        ate: ate.toISOString(),
      });
      if (error) throw error;
      return (data as Linha[]).map((r) => ({ ...r, cotacoes: Number(r.cotacoes) }));
    },
  });
  const linhas = q.data ?? [];
  if (q.isLoading || q.error || !linhas.length) return null;

  const meses = [...new Set(linhas.map((l) => l.mes_retirada ?? ""))].sort((a, b) =>
    !a ? 1 : !b ? -1 : a.localeCompare(b),
  );
  const cats = [...new Set(linhas.map((l) => l.carro_pedido))]
    .map((c) => ({
      c,
      total: linhas.filter((l) => l.carro_pedido === c).reduce((s, l) => s + l.cotacoes, 0),
    }))
    .sort((a, b) =>
      a.c === "Não identificada" ? 1 : b.c === "Não identificada" ? -1 : b.total - a.total,
    );
  const valor = (c: string, m: string) =>
    linhas.find((l) => l.carro_pedido === c && (l.mes_retirada ?? "") === m)?.cotacoes ?? 0;
  const total = cats.reduce((s, x) => s + x.total, 0);
  const rotuloMes = (m: string) =>
    m ? `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}` : "Sem data";

  return (
    <section>
      <Titulo
        ajuda={AJUDA}
      >{`Demanda recusada: ${total} cotações sem carro nos últimos 90 dias`}</Titulo>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full text-base">
          <thead className="text-sm text-muted-foreground">
            <tr className="border-b border-border">
              <th className="py-2 pl-4 text-left font-medium">Categoria pedida</th>
              {meses.map((m) => (
                <th key={m} className="px-3 py-2 text-right font-medium">
                  Retirada {rotuloMes(m)}
                </th>
              ))}
              <th className="py-2 pl-3 pr-4 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {cats.map(({ c, total: t }) => (
              <tr key={c} className="border-b border-border/60">
                <td className="py-3 pl-4 pr-2 font-semibold">{c}</td>
                {meses.map((m) => {
                  const v = valor(c, m);
                  return (
                    <td
                      key={m}
                      className={
                        v ? "px-3 text-right tabular-nums" : "px-3 text-right text-muted-foreground"
                      }
                    >
                      {v || "·"}
                    </td>
                  );
                })}
                <td className="py-3 pl-3 pr-4 text-right font-semibold tabular-nums">{t}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
