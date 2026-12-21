import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { guardPricingPage } from "@/lib/roles";
import { fetchAll } from "@/lib/fetch-all";
import { usePace } from "@/lib/occupancy-pace";
import { cn } from "@/lib/utils";
import {
  ANOS,
  ANO_PLANO,
  alertasFalta,
  antecedencia,
  cenarios,
  frotaAtual,
  historico,
  realizado,
  catPlano,
  unirCategorias,
  type Modo,
  type ReservaCriada,
} from "@/lib/planejamento-frota";
import {
  SIM_PADRAO,
  custosDe,
  type Calculo,
  type PremissasFrota,
  type Simulacao,
} from "@/components/planejamento-frota/comum";
import { Decisao } from "@/components/planejamento-frota/Decisao";
import { DemandaRecusada } from "@/components/planejamento-frota/DemandaRecusada";
import { Simulador, type Salvo } from "@/components/planejamento-frota/Simulador";
import { Analise } from "@/components/planejamento-frota/Analise";
import { Documentacao } from "@/components/planejamento-frota/Documentacao";
import { Projecao } from "@/components/planejamento-frota/Projecao";

// Tabelas planejamento_frota_* (sql-para-gravar/) ainda não estão em types.ts.
const supabase = typedClient as unknown as SupabaseClient;

const ABAS = [
  { id: "decisao", rotulo: "Decisão" },
  { id: "simulador", rotulo: "Simulador" },
  { id: "analise", rotulo: "Análise" },
  { id: "projecao", rotulo: "Projeção de faturamento" },
  { id: "documentacao", rotulo: "Documentação" },
] as const;
type Aba = (typeof ABAS)[number]["id"];

// Usa o ritmo de ocupação da Precificação (frota histórica e rack por diária): mesmo acesso que ela.
export const Route = createFileRoute("/_authenticated/planejamento-frota")({
  head: () => ({
    meta: [
      { title: "Planejamento de Frota | Orlando Rent Car Analytics" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { aba?: Aba; cenario?: string; cat?: string } => ({
    ...(ABAS.some((a) => a.id === s["aba"]) ? { aba: s["aba"] as Aba } : {}),
    ...(typeof s["cenario"] === "string" ? { cenario: s["cenario"] } : {}),
    ...(typeof s["cat"] === "string" ? { cat: s["cat"] } : {}),
  }),
  // Trocar de aba muda só a URL ("stay"): não refaz a checagem de acesso.
  beforeLoad: ({ cause, context }) =>
    cause === "stay" ? undefined : guardPricingPage(context.user),
  component: PlanejamentoFrota,
});

function PlanejamentoFrota() {
  const { aba = "decisao", cenario: cenarioUrl, cat: catUrl } = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  const pace = usePace();
  const [modo, setModo] = useState<Modo>("retirada");
  const [sim, setSim] = useState<Simulacao>(SIM_PADRAO);

  const reservas = useQuery({
    queryKey: ["planejamento-frota-reservas"],
    // Também dá a antecedência das reservas (Decisão e Análise): ~7 mil linhas, guardadas por 30 min.
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await fetchAll((a, b) =>
        supabase
          .from("reservations")
          .select("created_at,pick_up_at,car_category,rack_rate,total_amount,rental_days")
          .eq("status", "confirmed")
          // Criadas OU retiradas desde 2024 (Projeção usa o total price por retirada).
          .or(`created_at.gte.${ANOS[0]}-01-01,pick_up_at.gte.${ANOS[0]}-01-01`)
          .order("id")
          .range(a, b),
      );
      if (error) throw error;
      return (data as ReservaCriada[]).map((r) => ({
        ...r,
        car_category: catPlano(r.car_category),
      }));
    },
  });
  const carros = useQuery({
    queryKey: ["planejamento-frota-precos"],
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fleet_vehicles")
        .select("class_label,purchase_price,plate,label")
        .is("exit_date", null);
      if (error) throw error;
      return (
        data as {
          class_label: string | null;
          purchase_price: number | null;
          plate: string | null;
          label: string | null;
        }[]
      ).map((v) => ({ ...v, class_label: catPlano(v.class_label) }));
    },
  });
  const premissas = useQuery({
    queryKey: ["planejamento-frota-premissas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("planejamento_frota_premissas")
        .select("dados,atualizado_em,atualizado_por")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw error;
      return data as {
        dados: PremissasFrota;
        atualizado_em: string;
        atualizado_por: string | null;
      } | null;
    },
  });
  const salvos = useQuery({
    queryKey: ["planejamento-frota-cenarios"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("planejamento_frota_cenarios")
        .select("id,nome,dados,criado_em")
        .order("criado_em", { ascending: false });
      if (error) throw error;
      return data as Salvo[];
    },
  });

  // Abriu com ?cenario=: carrega a simulação salva.
  useEffect(() => {
    const s = salvos.data?.find((x) => x.id === cenarioUrl);
    if (s) setSim({ ...SIM_PADRAO, ...s.dados });
  }, [cenarioUrl, salvos.data]);

  const salvarPremissas = useMutation({
    mutationFn: async (dados: PremissasFrota) => {
      const { error } = await supabase
        .from("planejamento_frota_premissas")
        .upsert({ id: 1, dados, atualizado_em: new Date().toISOString() });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Custos salvos");
      void qc.invalidateQueries({ queryKey: ["planejamento-frota-premissas"] });
    },
    onError: (e) => toast.error(`Não salvou: ${(e as Error).message}`),
  });
  const salvarCenario = useMutation({
    mutationFn: async (nome: string) => {
      const { data, error } = await supabase
        .from("planejamento_frota_cenarios")
        .insert({ nome, dados: sim })
        .select("id")
        .single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: (id) => {
      toast.success("Cenário salvo");
      void qc.invalidateQueries({ queryKey: ["planejamento-frota-cenarios"] });
      void navigate({ search: { aba: "simulador", cenario: id }, replace: true });
    },
    onError: (e) => toast.error(`Não salvou: ${(e as Error).message}`),
  });
  const apagarCenario = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("planejamento_frota_cenarios").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["planejamento-frota-cenarios"] }),
    onError: (e) => toast.error(`Não apagou: ${(e as Error).message}`),
  });

  // SUV Executive 7 e 8 lugares: uma categoria só em todo o módulo.
  const payload = useMemo(
    () => (pace.data?.payload ? unirCategorias(pace.data.payload) : undefined),
    [pace.data],
  );
  // A decisão (e o Simulador) usa sempre o faturamento por retirada: é quando o carro está na rua.
  // Por criação existe só para a Análise comparar.
  const montar = (m: Modo, rs: ReservaCriada[], total = false): Calculo | null => {
    if (!payload) return null;
    const h = historico(payload.linhas, m, rs, total);
    const frota = frotaAtual(payload.linhas, payload.hoje);
    const cats = payload.categorias.filter((c) => (frota.get(c) ?? 0) > 0);
    return {
      h,
      frota,
      cats,
      refs: new Map(cats.map((c) => [c, cenarios(h, c, m, payload.hoje)])),
      real: realizado(payload.linhas, m, rs, cats, total),
      alertas: alertasFalta(payload.linhas, payload.hoje).filter((a) => cats.includes(a.cat)),
      modo: m,
    };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const calc = useMemo(() => montar("retirada", []), [payload]);
  const calcVista = useMemo(
    () => (modo === "retirada" ? calc : reservas.data ? montar("criacao", reservas.data) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calc, modo, reservas.data],
  );

  // Projeção: criação (rack) e retirada pelo total price; retirada pelo rack é o próprio calc.
  const proj = useMemo(
    () =>
      aba === "projecao" && reservas.data
        ? {
            criacao: montar("criacao", reservas.data),
            total: montar("retirada", reservas.data, true),
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [aba, reservas.data, payload],
  );

  const ante = useMemo(
    () => (reservas.data && calc ? antecedencia(reservas.data, calc.cats) : null),
    [reservas.data, calc],
  );

  const precoMedio = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of calc?.cats ?? []) {
      const ps = (carros.data ?? []).filter(
        (v) => v.class_label === c && (v.purchase_price ?? 0) > 0,
      );
      m.set(c, ps.length ? ps.reduce((s, v) => s + v.purchase_price!, 0) / ps.length : 0);
    }
    return m;
  }, [calc, carros.data]);
  const prem = useMemo(
    (): PremissasFrota => premissas.data?.dados ?? { orcamento: null, custos: {} },
    [premissas.data],
  );
  const precos = new Map(
    (calc?.cats ?? []).map((c) => [c, prem.custos[c]?.preco ?? precoMedio.get(c) ?? 0]),
  );
  const aberto = salvos.data?.find((s) => s.id === cenarioUrl);
  const salvoEm = premissas.data
    ? `${new Date(premissas.data.atualizado_em).toLocaleDateString("pt-BR")}${premissas.data.atualizado_por ? ` por ${premissas.data.atualizado_por}` : ""}`
    : null;
  const irPara = (a: Aba) => void navigate({ search: (s) => ({ ...s, aba: a }) });

  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto max-w-[1360px] px-4 pt-4 sm:px-6 sm:pt-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-foreground sm:text-2xl">
              Planejamento de Frota {ANO_PLANO}
            </h1>
            <p className="text-sm text-foreground/70">
              {aba === "simulador" && aberto ? (
                <>
                  Cenário aberto: <strong className="text-foreground">{aberto.nome}</strong>
                </>
              ) : (
                "Comprar, vender ou manter cada categoria, pelo histórico de 2024 a 2026"
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/app">
                <ArrowLeft className="mr-1 size-4" /> Voltar aos Módulos
              </Link>
            </Button>
          </div>
        </div>
        <nav
          aria-label="Abas"
          className="-mx-4 mt-5 flex gap-1 overflow-x-auto border-b border-border px-4 [scrollbar-width:none] sm:mx-0 sm:px-0"
        >
          {ABAS.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-current={aba === a.id ? "page" : undefined}
              onClick={() => irPara(a.id)}
              className={cn(
                "-mb-px min-h-11 shrink-0 whitespace-nowrap border-b-2 px-3 text-sm font-medium sm:px-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                aba === a.id
                  ? "border-[var(--brand-vivid)] text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {a.rotulo}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1360px] p-4 pb-20 sm:p-6">
        {aba === "projecao" ? null : (
          <SemPreco carros={(carros.data ?? []).filter((v) => !((v.purchase_price ?? 0) > 0))} />
        )}
        {pace.error || premissas.error ? (
          <p className="rounded-xl border border-destructive/40 p-4 text-sm text-destructive">
            Não deu para carregar o planejamento. Recarregue a página; se continuar, a publicação
            diária do ritmo de ocupação pode ter falhado.
          </p>
        ) : !calc || premissas.isPending ? (
          <div role="status" aria-label="Carregando o planejamento" className="space-y-10">
            <Skeleton className="h-72 rounded-3xl" />
            <Skeleton className="h-96 rounded-xl" />
          </div>
        ) : aba === "decisao" ? (
          <div className="space-y-14">
            <Decisao
              calc={calc}
              premissas={prem}
              precoMedio={precoMedio}
              salvar={(p) => salvarPremissas.mutate(p)}
              salvando={salvarPremissas.isPending}
              salvoEm={salvoEm}
              antecedencia={ante}
              testar={(extra, entrada) => {
                setSim((s) => ({ ...s, extra, entrada }));
                void navigate({ search: { aba: "simulador" } });
              }}
            />
            <DemandaRecusada />
          </div>
        ) : aba === "simulador" ? (
          <Simulador
            calc={calc}
            sim={sim}
            setSim={setSim}
            precos={precos}
            custos={custosDe(prem, precoMedio)}
            preenchido={calc.cats.every((c) => (prem.custos[c]?.custoMes ?? 0) > 0)}
            irCustos={() => {
              irPara("decisao");
              setTimeout(
                () =>
                  document
                    .querySelector('[aria-label="Custos da frota"]')
                    ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                300,
              );
            }}
            salvos={salvos.data ?? []}
            salvosErro={!!salvos.error}
            salvar={(nome) => salvarCenario.mutate(nome)}
            salvando={salvarCenario.isPending}
            abrir={(id) => void navigate({ search: { aba: "simulador", cenario: id } })}
            apagar={(id) => apagarCenario.mutate(id)}
          />
        ) : aba === "projecao" ? (
          <Projecao
            rack={calc}
            criacao={proj?.criacao ?? null}
            reservas={reservas.data ?? null}
            total={proj?.total ?? null}
            erro={!!reservas.error}
          />
        ) : aba === "documentacao" ? (
          <Documentacao calc={calc} antecedencia={ante} custos={custosDe(prem, precoMedio)} />
        ) : (
          <Analise
            base={calc}
            vista={calcVista}
            modo={modo}
            setModo={setModo}
            vistaErro={!!reservas.error}
            premissas={prem}
            precoMedio={precoMedio}
            catInicial={catUrl ?? null}
            antecedencia={ante}
          />
        )}
      </main>
    </div>
  );
}

/** Carros da frota sem preço de compra no HQ: o preço médio da categoria sai só dos outros. Some sozinho quando o HQ é preenchido. */
function SemPreco({
  carros,
}: {
  carros: { class_label: string | null; plate: string | null; label: string | null }[];
}) {
  if (!carros.length) return null;
  return (
    <div
      role="status"
      className="mb-6 flex gap-3 rounded-xl bg-warning/10 px-4 py-3 text-sm text-foreground"
    >
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
      <div>
        <p className="font-medium">
          {carros.length} carro{carros.length > 1 ? "s" : ""} sem preço de compra no HQ. Preencha no
          cadastro do veículo no HQ; o painel atualiza em até 15 minutos.
        </p>
        <ul className="mt-1 text-foreground/80">
          {carros.map((c) => (
            <li key={`${c.plate}-${c.label}`}>
              {c.plate ?? "sem placa"} · {c.label?.split(" ")[0] ?? ""} ·{" "}
              {c.class_label ?? "sem categoria"}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
