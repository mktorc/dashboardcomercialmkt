import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BookOpen,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  ListChecks,
  ChevronsDownUp,
  ChevronsUpDown,
  DollarSign,
  FileText,
  Swords,
  Coins,
  TrendingUp,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SyncButton } from "@/components/dashboard/SyncButton";
import { syncPricing } from "@/lib/sync-all.functions";
import { useUltimaAtualizacaoPrecificacao } from "@/lib/pricing-freshness";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { GestaoOcupacao } from "@/components/precificacao/GestaoOcupacao";
import { FaixaPrecoEpoca } from "@/components/precificacao/FaixaPrecoEpoca";
import { DinheiroNaMesa } from "@/components/precificacao/DinheiroNaMesa";
import { Competitividade } from "@/components/precificacao/Competitividade";
import { Prioridades } from "@/components/precificacao/Prioridades";
import { OcupacaoEsperada } from "@/components/precificacao/OcupacaoEsperada";
import { DemandaPreco } from "@/components/precificacao/DemandaPreco";
import { ResultadoDecisoes } from "@/components/precificacao/ResultadoDecisoes";
import { RegrasPrecificacao } from "@/components/precificacao/RegrasPrecificacao";
import { Documentacao } from "@/components/precificacao/Documentacao";
import { ComoAvaliamos } from "@/components/precificacao/ComoAvaliamos";
import {
  ABA_DO_PILAR,
  mesDaData,
  type FocoDecisao,
  type PilarNome,
} from "@/components/precificacao/foco";
import { addDays } from "@/lib/occupancy-pace";
import {
  PrecificacaoSidebar,
  type PricingNavItem,
} from "@/components/precificacao/PrecificacaoSidebar";
import { guardPricingPage } from "@/lib/roles";
import { usePace } from "@/lib/occupancy-pace";
import { defaultRange, semanaRange, todayIso, type Range } from "@/lib/pricing-range";
import { pricingTabDocument, splitPricingReport, type PricingTab } from "@/lib/pricing-report";

// A tabela pricing_study_report ainda não está em types.ts (gerado): usa o cliente sem tipos, como em lib/comissoes.
const supabase = typedClient as unknown as SupabaseClient;

export const Route = createFileRoute("/_authenticated/precificacao")({
  head: () => ({
    meta: [
      { title: "Gestão de Precificação Dinâmica | Orlando Rent Car Analytics" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  // ?aba= deixa a aba no link (dá para mandar o link e o voltar do navegador volta para a aba anterior).
  validateSearch: (s: Record<string, unknown>): { aba?: Section } =>
    typeof s["aba"] === "string" && (SECOES as readonly string[]).includes(s["aba"])
      ? { aba: s["aba"] as Section }
      : {},
  // Só ao entrar na página: trocar de aba muda só o ?aba= ("stay") e não precisa refazer a checagem de acesso.
  beforeLoad: ({ cause, context }) =>
    cause === "stay" ? undefined : guardPricingPage(context.user),
  component: PricingHub,
});

export type Report = {
  id: string;
  generated_at: string;
  period_start: string;
  period_end: string;
  html: string;
};

// O estudo de precificação segue no código, mas fica oculto do menu até ser reativado aqui.
const SHOW_ESTUDO = false;
// A aba "Ocupação esperada" está oculta por enquanto.
const SHOW_OCUPACAO_ESPERADA = false;

const SECOES = [
  "prioridades",
  "resultados",
  "ocupacao",
  "gestao",
  "faixa-preco",
  "mesa",
  "competitividade",
  "demanda",
  "regras",
  "documentacao",
  "estudo",
] as const;
type Section = (typeof SECOES)[number];
const NAV: PricingNavItem<Section>[] = [
  { key: "prioridades", label: "Prioridades", icon: ListChecks, grupo: "Decidir" },
  { key: "resultados", label: "Resultados", icon: ClipboardCheck, grupo: "Decidir" },
  ...(SHOW_OCUPACAO_ESPERADA
    ? [
        {
          key: "ocupacao" as const,
          label: "Ocupação esperada",
          icon: CalendarRange,
          grupo: "Entender",
        },
      ]
    : []),
  { key: "gestao", label: "Gestão de Ocupação", icon: CalendarDays, grupo: "Entender" },
  { key: "faixa-preco", label: "Faixa de preço", icon: DollarSign, grupo: "Entender" },
  { key: "mesa", label: "Mesa e pátio", icon: Coins, grupo: "Entender" },
  { key: "competitividade", label: "Competitividade", icon: Swords, grupo: "Entender" },
  { key: "demanda", label: "Demanda & Preço", icon: TrendingUp, grupo: "Entender" },
  { key: "regras", label: "Regras", icon: SlidersHorizontal, grupo: "Ajustar" },
  { key: "documentacao", label: "Documentação", icon: BookOpen, grupo: "Ajustar" },
  ...(SHOW_ESTUDO
    ? [{ key: "estudo" as const, label: "Estudo", icon: FileText, grupo: "Entender" }]
    : []),
];

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

// Iframe sem scripts: o pai lê a altura do conteúdo (allow-same-origin) e acompanha mudanças de largura e de itens recolhidos.
function TabFrame({ css, tab }: { css: string; tab: PricingTab }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [observer, setObserver] = useState<ResizeObserver | null>(null);

  useEffect(() => () => observer?.disconnect(), [observer]);

  const aoCarregar = () => {
    const f = ref.current;
    const doc = f?.contentDocument;
    if (!f || !doc) return;
    const ajusta = () => {
      f.style.height = `${doc.documentElement.scrollHeight + 8}px`;
    };
    ajusta();
    observer?.disconnect();
    const ro = new ResizeObserver(ajusta);
    ro.observe(doc.documentElement);
    setObserver(ro);
    doc.addEventListener("toggle", ajusta, true);
  };

  return (
    <div className="space-y-2">
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => alternaTodos(ref.current, true)}>
          <ChevronsUpDown className="mr-1 size-4" /> Expandir tudo
        </Button>
        <Button variant="outline" size="sm" onClick={() => alternaTodos(ref.current, false)}>
          <ChevronsDownUp className="mr-1 size-4" /> Recolher tudo
        </Button>
      </div>
      <iframe
        ref={ref}
        title={tab.title}
        sandbox="allow-same-origin"
        srcDoc={pricingTabDocument(css, tab)}
        onLoad={aoCarregar}
        className="min-h-[60vh] w-full border-0 bg-background sm:rounded-xl sm:border sm:border-border"
      />
    </div>
  );
}

function alternaTodos(frame: HTMLIFrameElement | null, abrir: boolean) {
  frame?.contentDocument?.querySelectorAll("details.item").forEach((d) => {
    (d as HTMLDetailsElement).open = abrir;
  });
}

function PricingHub() {
  const report = useQuery({
    queryKey: ["pricing-study-report"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("pricing_study_report")
        .select("id,generated_at,period_start,period_end,html")
        .order("generated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data as Report | null;
    },
  });
  return (
    <PricingHubView
      data={report.data ?? null}
      isLoading={report.isLoading}
      hasError={!!report.error}
    />
  );
}

export function PricingHubView({
  data,
  isLoading,
  hasError,
}: {
  data: Report | null;
  isLoading: boolean;
  hasError: boolean;
}) {
  const parsed = useMemo(() => (data ? splitPricingReport(data.html) : null), [data]);
  const [aba, setAba] = useState<string | null>(null);
  const ativa = aba ?? parsed?.tabs[0]?.id ?? "";

  // Período de retirada compartilhado entre Prioridades e Gestão de Ocupação. Enquanto ninguém escolhe (null), cada aba abre no
  // seu padrão: a Prioridades de hoje até a última data da base de ocupação; a Gestão na janela de ação (D-8 a D-60).
  const [range, setRange] = useState<Range | null>(null);
  const pace = usePace().data?.payload;
  const rangeGestao = range ?? defaultRange(todayIso());
  const rangeFila = range ?? (pace ? { from: pace.hoje, to: pace.ate } : rangeGestao);
  // A Competitividade lê o período como UMA locação (retirada → devolução): tem o seu, de 7 diárias.
  const [rangeComp, setRangeComp] = useState<Range>(() => semanaRange(todayIso()));
  const ultimaAtualizacao = useUltimaAtualizacaoPrecificacao();
  const { aba: abaUrl } = Route.useSearch();
  const navigate = Route.useNavigate();
  const secao: Section = abaUrl && NAV.some((n) => n.key === abaUrl) ? abaUrl : "prioridades";
  // Cada troca de aba vira uma entrada no histórico do navegador.
  const setSecao = (s: Section) => void navigate({ search: { aba: s } });
  // Trocar de aba começa do topo (antes mantinha a rolagem da aba anterior).
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [secao]);
  // Link "Conferir já" da aba Dinheiro na mesa: abre a Prioridades nessa categoria e período (e, na volta de um "por quê?",
  // com o detalhe da data aberto).
  const [catPrioridades, setCatPrioridades] = useState<{
    cat: string | null;
    n: number;
    sel?: string;
  } | null>(null);
  // "Por quê?" de um pilar: a aba de apoio abre filtrada na data × categoria; `volta` guarda o período e a categoria da fila.
  const [foco, setFoco] = useState<
    (FocoDecisao & { n: number; volta: { range: Range | null; cat: string | null } }) | null
  >(null);
  // Links "Ver nas Prioridades" das abas de apoio: período e categoria (null = todas).
  const abrirPrioridades = (cat: string | null, r: Range) => {
    setFoco(null);
    setRange(r);
    setCatPrioridades((c) => ({ cat, n: (c?.n ?? 0) + 1 }));
    setSecao("prioridades");
  };
  const abrirPorque = (
    pilar: PilarNome,
    d: { date: string; category: string },
    cat: string | null,
  ) => {
    const alvo = ABA_DO_PILAR[pilar].secao as Section;
    setFoco((f) => ({ ...d, pilar, n: (f?.n ?? 0) + 1, volta: { range, cat } }));
    // A Gestão lê o período compartilhado com a fila: abre no mês da data (a volta devolve o período da fila).
    if (alvo === "gestao") setRange(mesDaData(d.date, todayIso()));
    if (alvo === "competitividade") setRangeComp({ from: d.date, to: addDays(d.date, 7) });
    setSecao(alvo);
  };
  // Volta à fila como estava (período, categoria) com o detalhe da data aberto.
  const restaurarFila = () => {
    if (!foco) return;
    setRange(foco.volta.range);
    setCatPrioridades((c) => ({
      cat: foco.volta.cat,
      n: (c?.n ?? 0) + 1,
      sel: `${foco.date}|${foco.category}`,
    }));
    setFoco(null);
  };
  const voltarDecisao = () => {
    restaurarFila();
    setSecao("prioridades");
  };
  // Botão voltar do navegador: chegar na fila com um "por quê?" aberto também restaura o detalhe.
  useEffect(() => {
    if (secao === "prioridades" && foco) restaurarFila();
    // Saiu da aba do "por quê?" para outra (menu): o caminho de volta deixa de valer.
    else if (foco && secao !== ABA_DO_PILAR[foco.pilar].secao) setFoco(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secao]);
  const focoAqui = foco && ABA_DO_PILAR[foco.pilar].secao === secao ? foco : null;

  return (
    <div className="flex min-h-screen flex-col bg-background lg:flex-row">
      <PrecificacaoSidebar items={NAV} active={secao} onSelect={setSecao} />
      {/* clip (não hidden): hidden vira uma área de rolagem e quebraria o índice fixo da Documentação. */}
      <main className="min-w-0 flex-1 overflow-x-clip">
        <header
          className="flex flex-wrap items-end justify-between gap-4 border-b border-border px-4 py-4 sm:px-6 sm:py-5"
          style={{ background: "var(--gradient-brand)" }}
        >
          {/* min-w-0 + flex-1: subtítulo longo quebra a linha em vez de empurrar o Sincronizar para baixo. */}
          <div className="min-w-0 flex-1 basis-80">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold text-foreground">
                Gestão de Precificação Dinâmica
              </h1>
              <ComoAvaliamos secao={secao} />
            </div>
            <p className="text-sm text-foreground/70">
              {secao === "estudo" && data
                ? `Estudo: período ${dataBR(data.period_start)} a ${dataBR(data.period_end)} · gerado em ${new Date(data.generated_at).toLocaleDateString("pt-BR")}.`
                : secao === "demanda"
                  ? "Orlando: demanda de brasileiros (NTTO) × nossas locações e preço."
                  : secao === "prioridades"
                    ? "O que decidir hoje, cruzando ocupação, nosso histórico de preço e mercado."
                    : secao === "documentacao"
                      ? "A lógica por trás de cada sugestão: critérios, contas e o que ainda não fecha."
                      : secao === "regras"
                        ? "Os números que a decisão usa: degraus, mínimos e piso por categoria. Mudou aqui, muda em todas as abas."
                        : secao === "resultados"
                          ? "O que entrou de reserva depois de cada preço que você mudou, e o que ficou para trás."
                          : secao === "mesa"
                            ? "Os dois lados do erro de preço no passado (vender barato demais e ficar com carro parado) e se estão se repetindo agora."
                            : secao === "faixa-preco"
                              ? "Nossa diária por época: que faixa de preço rendeu mais faturamento por veículo."
                              : secao === "competitividade"
                                ? "Nossa tarifa de tabela contra os preços coletados dos concorrentes."
                                : secao === "gestao"
                                  ? "Ocupação atual contra a esperada: o melhor dos 2 últimos anos na mesma semana e antecedência (meta, não previsão)."
                                  : "Ocupação atual e esperada por categoria, data a data."}
            </p>
          </div>
          <div className="shrink-0">
            <SyncButton fn={syncPricing} ultimaAtualizacao={ultimaAtualizacao} />
          </div>
        </header>
        <div className="mx-auto w-full max-w-6xl space-y-3 px-2 py-3 sm:space-y-4 sm:p-6">
          {focoAqui ? (
            <Card className="flex flex-wrap items-center justify-between gap-2 border-primary/40 bg-primary/5 p-3 text-sm">
              <span>
                Por quê? <b>{focoAqui.pilar}</b> da decisão de <b>{focoAqui.category}</b> em{" "}
                <b>{focoAqui.date.split("-").reverse().join("/")}</b>: esta aba abriu nessa data e
                categoria.
              </span>
              <Button size="sm" variant="outline" onClick={voltarDecisao}>
                ← Voltar para a decisão
              </Button>
            </Card>
          ) : null}
          {secao === "prioridades" ? (
            <Prioridades
              key={catPrioridades?.n ?? 0}
              range={rangeFila}
              onRangeChange={setRange}
              categoriaInicial={catPrioridades?.cat ?? null}
              detalheInicial={catPrioridades?.sel ?? null}
              onPorque={abrirPorque}
            />
          ) : secao === "resultados" ? (
            <ResultadoDecisoes onAbrirPrioridades={abrirPrioridades} />
          ) : secao === "regras" ? (
            <RegrasPrecificacao />
          ) : secao === "documentacao" ? (
            <Documentacao onAbrirAba={setSecao} />
          ) : secao === "ocupacao" ? (
            <OcupacaoEsperada />
          ) : secao === "gestao" ? (
            <GestaoOcupacao
              key={focoAqui?.n ?? 0}
              range={rangeGestao}
              onRangeChange={setRange}
              onAbrirPrioridades={abrirPrioridades}
              foco={focoAqui}
            />
          ) : secao === "faixa-preco" ? (
            <FaixaPrecoEpoca
              key={focoAqui?.n ?? 0}
              onAbrirPrioridades={abrirPrioridades}
              foco={focoAqui}
            />
          ) : secao === "mesa" ? (
            <DinheiroNaMesa onAbrirPrioridades={abrirPrioridades} />
          ) : secao === "competitividade" ? (
            <Competitividade
              key={focoAqui?.n ?? 0}
              range={rangeComp}
              onRangeChange={setRangeComp}
              onAbrirPrioridades={abrirPrioridades}
              foco={focoAqui}
            />
          ) : secao === "demanda" ? (
            <DemandaPreco
              key={focoAqui?.n ?? 0}
              onAbrirPrioridades={abrirPrioridades}
              foco={focoAqui}
            />
          ) : (
            <>
              {isLoading ? (
                <Card className="p-6 text-sm text-muted-foreground">Carregando relatório…</Card>
              ) : hasError ? (
                <Card className="p-6 text-sm text-destructive">
                  Não foi possível carregar o relatório.
                </Card>
              ) : !parsed || parsed.tabs.length === 0 ? (
                <Card className="p-6 text-sm text-muted-foreground">
                  Nenhum relatório publicado ainda. Rode o comando publicar em scripts/precificacao.
                </Card>
              ) : (
                <Tabs value={ativa} onValueChange={setAba} className="space-y-4">
                  <TabsList className="h-auto w-full flex-nowrap justify-start gap-1 overflow-x-auto [&>*]:shrink-0">
                    {parsed.tabs.map((t) => (
                      <TabsTrigger key={t.id} value={t.id}>
                        {t.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  {parsed.tabs.map((t) => (
                    <TabsContent key={t.id} value={t.id} className="mt-0">
                      <TabFrame css={parsed.css} tab={t} />
                    </TabsContent>
                  ))}
                </Tabs>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
