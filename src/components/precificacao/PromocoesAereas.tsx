import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ExternalLink, Plane } from "lucide-react";
import { Card } from "@/components/ui/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import { InfoTip } from "@/components/precificacao/DemandaPreco";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";

const supabase = typedClient as unknown as SupabaseClient;

type DataPromo = {
  link: string;
  origem_nome: string | null;
  origem_code: string;
  destino: "ORL" | "MIA";
  ida: string;
  volta: string;
  estadia: number | null;
  preco: number | null;
  cia: string | null;
  provider: string | null;
};

type Dia = { ida: string; itens: DataPromo[]; min: DataPromo };

const DESTINO = { ORL: "Orlando", MIA: "Miami" } as const;
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const dataTxt = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${DIAS[d.getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
};
const reais = (v: number | null) =>
  v == null ? "—" : `R$ ${v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;

/** Datas de passagem em promoção com ida no período (compartilhado com a Fila de decisões, mesmo cache). */
export function usePromocoesAereas(periodo: { from: string; to: string }) {
  return useQuery({
    queryKey: ["promocoes-aereas-datas", periodo.from, periodo.to],
    staleTime: 30 * 60_000,
    queryFn: async () => {
      // Paginado: o banco corta em 1.000 linhas por consulta e as datas mais distantes ficavam sem promoção.
      const { data, error } = await fetchAll((de, ate) =>
        supabase
          .from("promocoes_aereas_datas")
          .select("link,origem_nome,origem_code,destino,ida,volta,estadia,preco,cia,provider")
          .gte("ida", periodo.from)
          .lte("ida", periodo.to)
          .order("ida")
          .order("id")
          .range(de, ate),
      );
      if (error) throw error;
      return (data ?? []) as DataPromo[];
    },
  });
}

/**
 * Datas exatas de passagem em promoção para Orlando/Miami (Melhores Destinos, 1x/dia). A data de ida é,
 * aproximadamente, a de retirada do carro: datas com passagem barata tendem a ter mais procura.
 */
export function PromocoesAereas({ periodo }: { periodo: { from: string; to: string } }) {
  // A lista fica recolhida: a linha de resumo basta para saber se há datas com mais procura.
  const [aberto, setAberto] = useState(false);
  const q = usePromocoesAereas(periodo);

  if (q.isLoading) return null;
  if (q.error)
    return (
      <Card className="p-4 text-sm text-muted-foreground">
        Promoções aéreas: não foi possível ler os dados ({(q.error as Error).message}).
      </Card>
    );

  const porDia = new Map<string, DataPromo[]>();
  for (const r of q.data ?? []) porDia.set(r.ida, [...(porDia.get(r.ida) ?? []), r]);
  const dias: Dia[] = [...porDia.entries()].map(([ida, itens]) => ({
    ida,
    itens,
    min: itens.reduce((a, b) => ((b.preco ?? Infinity) < (a.preco ?? Infinity) ? b : a)),
  }));

  return (
    <TooltipProvider delayDuration={100}>
      <Card className="space-y-2 p-4">
        <div className="flex items-center gap-1.5">
          <Plane className="size-4 text-link" />
          <h2 className="font-semibold">Promoções aéreas</h2>
          <span className="text-xs text-muted-foreground">Orlando e Miami · datas de ida</span>
          <InfoTip>
            Datas exatas das promoções de passagem publicadas no Melhores Destinos, coletadas 1x/dia
            das principais origens do Brasil. A data de ida é, aproximadamente, a retirada do carro:
            nessas datas espere mais procura e segure descontos antes de baixar preço. Mostra só as
            idas dentro do período filtrado.
          </InfoTip>
        </div>

        {dias.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma passagem em promoção com ida dentro do período filtrado.
          </p>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setAberto((v) => !v)}
              aria-expanded={aberto}
              className="flex w-full items-center justify-between gap-2 rounded-md bg-primary/10 px-3 py-2 text-left text-sm hover:bg-primary/15"
            >
              <span>
                <b>Segurar preço:</b> {dias.length} {dias.length === 1 ? "data" : "datas"} de ida
                com passagem em promoção no período. Espere mais procura nesses dias.
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {aberto ? "recolher" : "ver datas"}
              </span>
            </button>
            {aberto ? (
              <ul className="max-h-80 divide-y divide-border overflow-y-auto text-sm">
                {dias.map((d) => {
                  const destinos = [...new Set(d.itens.map((i) => DESTINO[i.destino]))].join(" e ");
                  const origens = [...new Set(d.itens.map((i) => i.origem_nome ?? i.origem_code))];
                  return (
                    <li key={d.ida} className="flex items-center gap-3 py-1.5">
                      <span className="w-20 shrink-0 text-xs font-medium">{dataTxt(d.ida)}</span>
                      <span className="min-w-0 flex-1 truncate">
                        <b>{destinos}</b> a partir de <b>{reais(d.min.preco)}</b>
                        <span className="text-muted-foreground">
                          {" "}
                          · {d.min.origem_nome ?? d.min.origem_code}
                          {d.min.cia && ` · ${d.min.cia}`} · volta {d.min.volta.slice(8, 10)}/
                          {d.min.volta.slice(5, 7)}
                        </span>
                      </span>
                      <InfoTip label="Origens">
                        {origens.length} {origens.length === 1 ? "origem" : "origens"}:{" "}
                        {origens.join(", ")}. {d.itens.length} combinações de ida e volta.
                      </InfoTip>
                      <a
                        href={d.min.link}
                        target="_blank"
                        rel="noreferrer"
                        className="shrink-0 text-muted-foreground hover:text-foreground"
                        aria-label="Abrir matéria"
                      >
                        <ExternalLink className="size-3.5" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </>
        )}
      </Card>
    </TooltipProvider>
  );
}
