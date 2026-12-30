import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { type AbrirPorque } from "@/components/precificacao/foco";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  BarraMeta,
  CorpoDecisao,
  TituloDecisao,
  VotosCurtos,
} from "@/components/precificacao/LeituraDecisao";
import { BarraAcoes } from "@/components/precificacao/ChipsAcao";
import { Segmented } from "@/components/dashboard/Segmented";
import { lerDecisao } from "@/lib/leitura-decisao";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useServerFn } from "@tanstack/react-start";
import {
  aplicarPrecoNoHq,
  diariasDoCartao,
  lerDiariasHq,
  type ResultadoPreco,
} from "@/lib/hq-precos.functions";
import { itensDaLeitura, MAX_DATAS, type DiariaHq } from "@/lib/hq-precos";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Info,
  Megaphone,
  Minus,
  Plane,
  X,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { supabase } from "@/integrations/supabase/client";
import { avisoMinimo, type MinimoLinha } from "@/lib/dinheiro-mesa";
import {
  ajustarBloco,
  construirPerfil,
  type DecisaoRegistrada,
  lerPadrao,
  ordenarPorPadrao,
  tipoDoBloco,
  type AjustePreco,
  type Leitura,
  type DecisaoFeita,
  decisaoDoBloco,
  DECISAO_VALE_DIAS,
} from "@/lib/padrao-aceite";
import {
  SeuPadrao,
  usePadraoAceite,
  useRecarregarPadrao,
} from "@/components/precificacao/SeuPadrao";

/** Categoria × mês que está repetindo o padrão de esgotar cedo, com o texto do aviso. */
export type Repetindo = { category: string; mes: number; texto: string; datas: string[] };
import {
  BASE_TXT,
  JANELA_BORDA,
  JANELA_DICA,
  JANELA_TXT,
  capturaEm,
  type CapturaDecisao,
} from "@/lib/captura-categoria";
import {
  sugestaoTxt,
  DECISAO_PADRAO,
  GRUPOS,
  GRUPO_TXT,
  RULE_VERSION,
  carrosDiaTxt,
  dataCurta,
  decidirHoje,
  dinheiro,
  grupoDe,
  proximaAbertura,
  avisos,
  movimentoPct,
  pctDe,
  etiquetaAcao,
  type IconeAcao,
  linhaCompacta,
  separarFila,
  type Bloco,
  type Decisao,
  type GrupoAcao,
  type ResumoDia,
  NIVEL_DECISAO_DICA,
  NIVEL_DECISAO_TXT,
  agruparBlocos,
  NIVEL_TXT as NIVEL_CONF_TXT,
  nivelDe,
  COM_ACAO,
} from "@/lib/decisao";

const GRUPO_TOM: Record<GrupoAcao, string> = {
  baixar: "text-info",
  subir: "text-success",
  "acao-comercial": "text-warning",
  verificar: "text-muted-foreground",
  manter: "text-muted-foreground",
};
const FEITO_TXT = {
  aceitou: "sugestão aceita",
  ajustou: "outro preço",
  ignorou: "não mexer",
};

/* ───────────────────────── cards do topo ───────────────────────── */

/** A resposta do dia: quantas decisões, quanto dinheiro depende delas e, ao lado, o calendário que filtra a fila. */
export function ResumoDecisoes({
  r,
  moeda,
  decididas,
  porCategoria,
  onCategoria,
  children,
}: {
  r: ResumoDia;
  moeda: string;
  /** Quantas decisões de hoje já foram tomadas (estão em "Já decididas"). */
  decididas: number;
  /** Dinheiro em jogo nas decisões de hoje, por categoria, da maior para a menor. */
  porCategoria: { category: string; valor: number; n: number }[];
  onCategoria: (category: string) => void;
  children: React.ReactNode;
}) {
  const acoes = (["baixar", "subir", "acao-comercial"] as const)
    .map((g) => ({ g, n: r.paraDecidirPor[g] }))
    .filter((x) => x.n > 0);
  return (
    <TooltipProvider delayDuration={150}>
      <Card className="grid gap-x-10 gap-y-5 p-4 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-4">
          <p className="text-2xl font-semibold">
            {r.paraDecidir
              ? `${r.paraDecidir} ${r.paraDecidir === 1 ? "decisão" : "decisões"} para hoje`
              : decididas
                ? "Tudo decidido por hoje"
                : "Nada para decidir hoje"}
            {decididas ? (
              <span className="ml-3 text-sm font-normal text-success">
                <Check className="mr-1 inline size-4 align-text-bottom" aria-hidden />
                {decididas} já {decididas === 1 ? "decidida" : "decididas"}
              </span>
            ) : null}
          </p>
          {acoes.length ? (
            <div className="max-w-md">
              <BarraAcoes acoes={acoes} />
            </div>
          ) : null}
          <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-3">
            <Numero
              rotulo="Em risco"
              valor={dinheiro(r.receitaRisco, moeda)}
              tom="text-destructive"
              dica={
                <>
                  Quanto deixamos de faturar se os carros que faltam nesses dias não forem vendidos:
                  carros abaixo do esperado × tarifa de hoje, só nas decisões de agora (Baixar e
                  Revisar canais). Contando também as datas ainda cedo:{" "}
                  {dinheiro(r.receitaRiscoTotal, moeda)}.
                </>
              }
            />
            <Numero
              rotulo="Carros faltando"
              valor={`${carrosDiaTxt(r.carrosAbaixoDia)} por dia`}
              dica={
                <>
                  Média em {r.datasAbaixo} dias que ainda dá para recuperar, comparado com o que
                  costumava estar reservado nesta mesma antecedência; cada dia × categoria conta
                  separado.
                </>
              }
            />
            <Numero
              rotulo="Se subir onde sugerido"
              valor={`+ ${dinheiro(r.receitaPotencial, moeda)}`}
              tom="text-success"
              dica={
                <>
                  Ganho extra ao subir o preço: carros acima do esperado × (preço sugerido − preço
                  de hoje). É pequeno porque cada sugestão sobe só um passo de cada vez (no máximo
                  25%).
                  {r.receitaPotencialTotal > r.receitaPotencial
                    ? ` Contando as datas ainda cedo: ${dinheiro(r.receitaPotencialTotal, moeda)}.`
                    : ""}
                </>
              }
            />
          </dl>
          {porCategoria.length ? (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">
                {porCategoria.length > 1
                  ? "Onde está o dinheiro em jogo: clique para filtrar"
                  : "Dinheiro em jogo: clique para voltar a todas"}
              </p>
              <ul>
                {porCategoria.map((c) => (
                  <li key={c.category}>
                    <button
                      type="button"
                      onClick={() => onCategoria(c.category)}
                      className="grid w-full grid-cols-[9.5rem_1fr_4.5rem] items-center gap-3 rounded py-0.5 text-left text-sm hover:bg-muted/50"
                      title={`${c.n} ${c.n === 1 ? "decisão" : "decisões"} hoje`}
                    >
                      <span className="truncate">{c.category}</span>
                      <span className="h-2 overflow-hidden rounded-full bg-muted/50">
                        <span
                          className="block h-full rounded-full bg-link/70"
                          style={{ width: `${(c.valor / porCategoria[0]!.valor) * 100}%` }}
                        />
                      </span>
                      <span className="text-right tabular-nums">{dinheiro(c.valor, moeda)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        {children}
      </Card>
    </TooltipProvider>
  );
}

function Numero({
  rotulo,
  valor,
  dica,
  tom = "",
}: {
  rotulo: string;
  valor: string;
  dica: React.ReactNode;
  tom?: string;
}) {
  return (
    <div>
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
        {rotulo}
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label={`O que é: ${rotulo}`}>
              <Info className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs text-xs">{dica}</TooltipContent>
        </Tooltip>
      </dt>
      <dd className={`text-lg font-semibold tabular-nums ${tom}`}>{valor}</dd>
    </div>
  );
}

/* ───────────────────────── detalhes de tooltip ───────────────────────── */

/** Leitura de uma data para o "ver dia a dia" do bloco: nível e vizinhança vêm da própria decisão; ocupação e percentil, da Gestão. */
export type InfoDia = {
  atual: number | null;
  esperada: number | null;
  gap: number | null;
  /** Carros vendidos × frota hoje e na mesma data/antecedência dos anos anteriores. */
  hoje?: { vendidos: number; frota: number } | null;
  anos?: { ano: string; vendidos: number; frota: number }[];
};

const NIVEL_TXT: Record<string, { t: string; c: string }> = {
  critica: { t: "Crítica", c: "text-destructive" },
  atencao: { t: "Atenção", c: "text-warning" },
  monitorar: { t: "Monitorar", c: "text-warning" },
  ok: { t: "Nada a fazer", c: "text-muted-foreground" },
  "sem-dados": { t: "Sem dados", c: "text-muted-foreground" },
};
const pctTxt = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);

/** Lista as datas do bloco, uma por linha; clicar abre o detalhe da data. */
function DiaADia({
  b,
  infoDia,
  onOpen,
}: {
  b: Bloco;
  infoDia?: ((category: string, date: string) => InfoDia | undefined) | undefined;
  onOpen: (d: Decisao) => void;
}) {
  const [aberto, setAberto] = useState(false);
  if (b.itens.length < 2) return null;
  return (
    <div className="mt-2" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="text-xs font-medium text-link hover:underline"
        onClick={() => setAberto((a) => !a)}
      >
        {aberto ? "Esconder dia a dia" : `Ver dia a dia (${b.itens.length} datas)`}
      </button>
      {aberto ? (
        <table className="mt-2 w-full text-xs tabular-nums">
          <thead className="text-muted-foreground">
            <tr className="text-left">
              <th className="py-1 font-normal">Data</th>
              <th className="font-normal">Tarifa hoje</th>
              <th className="font-normal">Vendido hoje</th>
              <th className="font-normal" title="Quanto costuma estar vendido nesta antecedência">
                Meta hoje
              </th>
              <th
                className="font-normal"
                title="Carros vendidos a menos (−) ou a mais (+) que a meta de hoje"
              >
                Diferença
              </th>
              <th
                className="font-normal"
                title="Carros vendidos nesta mesma data, com a mesma antecedência de hoje, em cada ano anterior"
              >
                Anos anteriores (vendidos)
              </th>
              <th
                className="font-normal"
                title="Das datas ao redor (2 dias antes e 2 depois), quantas também estão vendendo abaixo do esperado"
              >
                Dias ao redor fracos
              </th>
              <th className="font-normal">Nível</th>
            </tr>
          </thead>
          <tbody>
            {b.itens.map((x) => {
              const i = infoDia?.(x.category, x.date);
              const nv = NIVEL_TXT[nivelDe(x)]!;
              return (
                <tr
                  key={x.date}
                  className="cursor-pointer border-t border-border hover:bg-muted/50"
                  onClick={() => onOpen(x)}
                >
                  <td className="py-1">
                    {x.date.slice(8, 10)}/{x.date.slice(5, 7)}{" "}
                    <span className="text-muted-foreground">D-{x.lead}</span>
                  </td>
                  <td>{x.tarifa == null ? "—" : dinheiro(x.tarifa)}</td>
                  <td>
                    {pctTxt(i?.atual ?? null)}
                    {i?.hoje ? (
                      <span className="text-muted-foreground">
                        {" "}
                        ({i.hoje.vendidos}/{i.hoje.frota})
                      </span>
                    ) : null}
                  </td>
                  <td>{pctTxt(i?.esperada ?? null)}</td>
                  <td className={x.occ === "abaixo" ? "text-destructive" : ""}>
                    {x.gapCarros == null
                      ? "—"
                      : `${x.gapCarros > 0 ? "+" : ""}${Math.round(x.gapCarros)} ${Math.abs(Math.round(x.gapCarros)) === 1 ? "carro" : "carros"}`}
                    {i?.gap == null ? null : (
                      <span className="text-muted-foreground">
                        {" "}
                        ({i.gap > 0 ? "+" : ""}
                        {i.gap.toFixed(0)} p.p.)
                      </span>
                    )}
                  </td>
                  <td>
                    {i?.anos?.length
                      ? i.anos.map((a) => `${a.ano}: ${a.vendidos}/${a.frota}`).join(" · ")
                      : "—"}
                  </td>
                  <td>{x.viz == null ? "—" : `${x.viz.abaixo} de ${x.viz.n}`}</td>
                  <td className={nv.c}>
                    {nv.t}
                    {x.isolado ? " · dia isolado" : ""}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

/** Curva de captura em miniatura, com a antecedência atual marcada. */
function MiniCurva({ c, lead }: { c: CapturaDecisao; lead: number }) {
  const W = 220;
  const H = 70;
  const maxL = Math.max(180, lead);
  const x = (L: number) => W - (Math.min(L, maxL) / maxL) * W;
  const y = (v: number) => H - v * H;
  const pts = Array.from({ length: 46 }, (_, i) => (maxL * i) / 45)
    .map((L) => `${x(L).toFixed(1)},${y(capturaEm(c, L)).toFixed(1)}`)
    .join(" ");
  return (
    <svg
      width={W}
      height={H + 14}
      className="text-foreground"
      role="img"
      aria-label="Curva de captura"
    >
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" />
      <line x1={x(lead)} x2={x(lead)} y1={0} y2={H} stroke="rgb(239 68 68)" strokeDasharray="3 2" />
      <circle cx={x(lead)} cy={y(c.atual)} r="3" fill="rgb(239 68 68)" />
      <text x={0} y={H + 12} fontSize="9" fill="currentColor">
        D-{maxL}
      </text>
      <text x={W - 20} y={H + 12} fontSize="9" fill="currentColor">
        D-0
      </text>
      <text
        x={Math.min(Math.max(x(lead) - 14, 0), W - 40)}
        y={10}
        fontSize="9"
        fill="rgb(239 68 68)"
      >
        hoje D-{lead}
      </text>
    </svg>
  );
}

const AJUDA_CONFIANCA =
  "Mede só se os sinais concordam com a ação: alta quando ocupação, mercado e histórico apontam para ela; média quando um é neutro ou falta; baixa quando um contradiz. Problemas de dados (coleta antiga, equivalência, sazonalidade, evento) aparecem como avisos em âmbar.";

/* ───────────────────────── registro ───────────────────────── */

/**
 * Liga os botões "Vou aplicar", "Outro preço" e "Não vou mexer" (gravam em pricing_decisions).
 * Mude para true depois de rodar drizzle/migrations/0060_pricing_decisions.sql no Supabase.
 * Desligado, os botões aparecem desabilitados com "em breve".
 */
export const REGISTRO_DECISOES_ATIVO = true;

// pricing_decisions ainda não está nos tipos gerados do Supabase (migração 0060).
type TabelaSolta = {
  select: (c: string, o: object) => { limit: (n: number) => Promise<{ error: unknown }> };
  insert: (row: object) => Promise<{ error: { message: string } | null }>;
};
const tabela = {
  from: (t: string) => (supabase as unknown as { from: (t: string) => TabelaSolta }).from(t),
};

/** A tabela existe e é legível? Enquanto a migração 0060 não roda, os botões ficam desabilitados ("em breve"). */
function useRegistroDisponivel() {
  return useQuery({
    queryKey: ["pricing-decisions-disponivel"],
    enabled: REGISTRO_DECISOES_ATIVO,
    queryFn: async () => {
      const { error } = await tabela
        .from("pricing_decisions")
        .select("id", { head: true, count: "exact" })
        .limit(1);
      return !error;
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

type Tomada = "aceitou" | "ajustou" | "ignorou";

async function salvar(
  b: Bloco,
  decisao: Tomada,
  preco: number | null,
  motivo: string | null,
  tarifaEm: string | null,
  original: Bloco = b,
  ajuste: AjustePreco | null = null,
) {
  const d = b.itens.reduce((a, x) => (x.lead < a.lead ? x : a));
  const row = {
    pickup_date_start: b.de,
    pickup_date_end: b.ate,
    category: b.category,
    lead_days: b.lead,
    occ_signal: d.occ,
    hist_signal: d.sinalHist,
    market_signal: d.sinalMerc,
    signals: {
      datas: b.itens.map((x) => ({
        date: x.date,
        lead: x.lead,
        occ: x.occ,
        gapPp: x.gapPp,
        gapCarros: x.gapCarros,
        ritmo: x.ritmo,
        ritmoAtual: x.ritmoAtual,
        ritmoRef: x.ritmoRef,
        hist: x.sinalHist,
        faixa: x.hist.faixa,
        histFonte: x.hist.fonte,
        evento: x.evento,
        mercado: x.sinalMerc,
        mediana: x.mercado.mediana,
        pct: x.mercado.pct,
        concorrentes: x.mercado.n,
        idadeColeta: x.mercado.idadeDias,
        tarifa: x.tarifa,
        sugerido: x.sugerido ? [x.sugerido.min, x.sugerido.max] : null,
        confianca: x.confianca,
        urgencia: x.urgencia,
        captura: x.captura
          ? {
              base: x.captura.base,
              datas: x.captura.datas,
              atual: x.captura.atual,
              falta: x.captura.falta,
              prox14: x.captura.prox14,
              janela: x.captura.janela,
              abre: x.captura.abre,
            }
          : null,
      })),
      janela: b.janela,
      carros: b.carros,
      receita: b.receita,
      urgencia: b.urgencia,
      config: DECISAO_PADRAO,
      janelaTipo: b.janela,
      ajustePadrao: ajuste ? { razao: ajuste.razao, sugerido: [b.sugMin, b.sugMax] } : null,
    },
    recommended_action: b.acao,
    confidence: b.confianca,
    rule_version: RULE_VERSION,
    current_rate: d.tarifa,
    tariff_snapshot_at: tarifaEm,
    // Sugestão original da regra (sem o ajuste do padrão), para o aprendizado não se realimentar.
    suggested_min: original.sugMin,
    suggested_max: original.sugMax,
    decision: decisao,
    applied_price: preco,
    reason: motivo || null,
  };
  const { error } = await tabela.from("pricing_decisions").insert(row);
  if (error) throw error;
}

const NOTA_REGISTRO = "Só registra a decisão; não altera tarifas.";

/** Primeiro dia do Rate Calendar do HQ (antes dele, a tarifa é da temporada no Seasons e muda o período inteiro). */
function useInicioCalendarioHq() {
  return useQuery({
    queryKey: ["hq-rate-calendar-inicio"],
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data } = await (supabase as unknown as SupabaseClient)
        .from("our_rate_snapshots")
        .select("pickup_date")
        .eq("source", "hq_rate_calendar")
        .order("pickup_date", { ascending: true })
        .limit(1);
      return ((data ?? []) as { pickup_date: string }[])[0]?.pickup_date ?? null;
    },
  });
}

/**
 * Datas do bloco que dá para mudar no calendário do HQ (a partir de `inicio`), com a tarifa de hoje e a nova: a sugestão da
 * regra de cada data (com o ajuste do padrão, se houver) ou um preço fixo ("Outro preço").
 */
export function itensParaHq(
  b: Bloco,
  ajuste: AjustePreco | null,
  inicio: string | null,
  precoFixo: number | null = null,
) {
  if (!inicio) return [];
  return b.itens
    .filter(
      (x) => x.date >= inicio && x.tarifa != null && (precoFixo != null || x.sugerido != null),
    )
    .map((x) => ({
      date: x.date,
      atual: x.tarifa!,
      novo: precoFixo ?? Math.round(x.sugerido!.min * (ajuste?.razao ?? 1)),
    }))
    .filter((x) => x.novo > 0 && x.novo !== Math.round(x.atual));
}

/** "Vou aplicar" grava a ponta da sugestão mais próxima da tarifa atual (o movimento mais conservador). */
const precoAceito = (b: Bloco) =>
  b.sugMin == null ? null : grupoDe(b.acao) === "baixar" ? b.sugMax : b.sugMin;

/** Baixar/Subir com alguma data no Rate Calendar: dá para mudar a tarifa no HQ daqui. */
const mudaNoHq = (b: Bloco, ajuste: AjustePreco | null, inicio: string | null): inicio is string =>
  ["baixar", "subir"].includes(grupoDe(b.acao)) && itensParaHq(b, ajuste, inicio).length > 0;

/** Datas do bloco a ler no HQ antes de confirmar. */
const datasNoHq = (b: Bloco, inicio: string, livre = false) =>
  b.itens.filter((x) => x.date >= inicio && x.tarifa != null && (livre || pctDe(x) != null));

/**
 * Aplicar no HQ (sugestão ou outro preço): ao abrir, lê a diária de cada dia no HQ e aplica nela o % da sugestão (a tarifa do
 * painel é a média de 7 diárias, não serve de base para mudar um dia); confirmação com cada data (de → para); só muda a tarifa depois do clique em
 * confirmar, e já registra a decisão (Seu padrão e Resultados).
 */
function AplicarHq({
  b,
  original,
  ajuste,
  tarifaEm,
  moeda,
  onFeito,
  inicio,
  rotulo,
  livre = false,
}: {
  b: Bloco;
  original: Bloco;
  ajuste: AjustePreco | null;
  tarifaEm: string | null;
  moeda: string;
  onFeito: (t: Tomada) => void;
  inicio: string;
  rotulo: string;
  /** "Outro preço": o usuário digita a diária, a mesma para todas as datas. */
  livre?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [preco, setPreco] = useState("");
  const [motivo, setMotivo] = useState("");
  const [resultado, setResultado] = useState<ResultadoPreco | null>(null);
  const aplicar = useServerFn(aplicarPrecoNoHq);
  const fixo = livre ? (Number(preco) > 0 ? Number(preco) : null) : null;
  const lerHq = useServerFn(lerDiariasHq);
  const datas = datasNoHq(b, inicio, livre);
  const leitura = useMutation({
    mutationFn: () =>
      lerHq({
        data: {
          category: b.category,
          itens: datas.map((x) => ({ date: x.date, tarifa: x.tarifa! })),
        },
      }),
  });
  const { itens, fora } = itensDaLeitura(
    leitura.data ?? [],
    new Map(b.itens.map((x) => [x.date, pctDe(x)])),
    ajuste?.razao,
    livre ? { preco: fixo } : null,
  );
  const antes = b.itens.filter((x) => x.date < inicio).length;
  const tomada: Tomada = livre || ajuste ? "ajustou" : "aceitou";
  const confirmar = async () => {
    setEnviando(true);
    try {
      const r = await aplicar({ data: { category: b.category, itens } });
      setResultado(r);
      if (r.aplicados.length) {
        await salvar(
          b,
          tomada,
          // Sugestão: grava na base do painel (média de 7 diárias), a mesma de suggested_min/max que o Seu padrão compara.
          fixo ?? precoAceito(b),
          [`aplicado no HQ: ${r.aplicados.length} data(s)`, motivo].filter(Boolean).join(" · "),
          tarifaEm,
          original,
          ajuste,
        ).catch(() => undefined);
        toast.success(r.message);
      } else toast.error(r.message);
    } catch (e) {
      toast.error(`Não foi possível aplicar no HQ: ${(e as Error).message}`);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Popover
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        // Fica aberto depois de aplicar para dar tempo de mandar o aviso ao time; o cartão sai ao fechar.
        if (!v && resultado?.aplicados.length && !resultado.falhas.length) onFeito(tomada);
        if (v) {
          setResultado(null);
          leitura.mutate();
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant={livre ? "outline" : "default"}
          title="Muda a tarifa no calendário do HQ, depois de confirmar"
        >
          {rotulo}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-2 text-sm" onClick={(e) => e.stopPropagation()}>
        <p className="font-semibold">Mudar a tarifa no HQ · {b.category}</p>
        {livre ? (
          <>
            <label className="block text-xs text-muted-foreground">
              Nova diária (a mesma para todas as datas)
            </label>
            <Input
              type="number"
              min={1}
              value={preco}
              onChange={(e) => {
                setPreco(e.target.value);
                if (resultado) {
                  setResultado(null);
                  leitura.mutate();
                }
              }}
            />
            <Input
              placeholder="Motivo (opcional)"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Muda a diária no Rate Calendar do HQ (vale para o site e para novas reservas). Os valores
          são a diária de cada dia no HQ, lida agora; a tarifa do cartão é a média de 7 diárias.
          Mudança acima de 30% fica de fora.
        </p>
        {leitura.isPending ? (
          <p className="text-xs text-muted-foreground">Lendo as diárias no HQ…</p>
        ) : leitura.isError ? (
          <p className="text-xs text-destructive">
            Não foi possível ler o HQ: {leitura.error.message}
          </p>
        ) : itens.length ? (
          <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs tabular-nums">
            {itens.map((x) => {
              const f = resultado?.falhas.find((y) => y.date === x.date);
              const ok = resultado?.aplicados.some((y) => y.date === x.date);
              return (
                <li key={x.date}>
                  {dataCurta(x.date)}: {dinheiro(x.atual, moeda)} → <b>{dinheiro(x.novo, moeda)}</b>
                  {ok ? (
                    <Check
                      className="ml-1 inline size-3.5 align-text-bottom text-success"
                      aria-label="feito"
                    />
                  ) : null}
                  {f ? (
                    <span className="text-destructive">
                      {" "}
                      <X className="inline size-3.5 align-text-bottom" aria-hidden /> {f.motivo}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : livre ? null : (
          <p className="text-xs text-muted-foreground">Nenhuma data para mudar.</p>
        )}
        {!leitura.isPending && fora.length ? (
          <ul className="max-h-24 space-y-0.5 overflow-y-auto text-xs text-warning">
            {fora.map((x) => (
              <li key={x.date}>
                {dataCurta(x.date)} fica de fora: {x.motivo}
              </li>
            ))}
          </ul>
        ) : null}
        {antes ? (
          <p className="text-xs text-warning">
            {antes} data{antes === 1 ? "" : "s"} antes de {dataCurta(inicio)} fica
            {antes === 1 ? "" : "m"} de fora: lá a tarifa é da temporada (Seasons) no HQ e mudar
            altera o período inteiro.
          </p>
        ) : null}
        {ajuste && !livre ? <p className="text-xs text-info">Com o ajuste do seu padrão.</p> : null}
        {resultado ? (
          <>
            <p className={`text-xs ${resultado.ok ? "text-success" : "text-destructive"}`}>
              {resultado.message}
            </p>
            {resultado.aplicados.length ? (
              <AvisoTime texto={avisoMudanca(b.category, resultado.aplicados, moeda, motivo)} />
            ) : null}
          </>
        ) : (
          <Button
            size="sm"
            className="w-full"
            disabled={enviando || leitura.isPending || leitura.isError || !itens.length}
            onClick={() => void confirmar()}
          >
            {enviando
              ? "Aplicando…"
              : `Confirmar e mudar ${itens.length} data${itens.length === 1 ? "" : "s"} no HQ`}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Mensagem padrão para o grupo do time no WhatsApp depois de mudar a tarifa no HQ. */
function avisoMudanca(
  categoria: string,
  aplicados: ResultadoPreco["aplicados"],
  moeda: string,
  motivo: string,
) {
  return [
    `*⚠️ AVISO: MUDANÇA DE PREÇO · ${categoria}*`,
    "",
    "Nova diária no HQ:",
    ...aplicados.map(
      (x) => `• ${dataCurta(x.date)}: ${dinheiro(x.de, moeda)} → *${dinheiro(x.para, moeda)}*`,
    ),
    ...(motivo.trim() ? ["", `Motivo: ${motivo.trim()}`] : []),
    "",
    "Já vale para o site e para novas reservas.",
  ].join("\n");
}

type ItemLote = { b: Bloco; original: Bloco; ajuste: AjustePreco | null };
const fatias = <T,>(l: T[]) =>
  Array.from({ length: Math.ceil(l.length / MAX_DATAS) }, (_, i) =>
    l.slice(i * MAX_DATAS, (i + 1) * MAX_DATAS),
  );

/**
 * Várias decisões de uma vez: lê o HQ, mostra todas as datas (de → para) e, com uma confirmação, aplica uma decisão por vez
 * (mesmas travas e registro do botão de cada linha). O que não muda no HQ (temporada, canais, manter) só é registrado.
 */
function AplicarVarias({
  lote,
  inicio,
  tarifaEm,
  moeda,
  onFechar,
}: {
  lote: ItemLote[];
  inicio: string;
  tarifaEm: string | null;
  moeda: string;
  onFechar: (mexeu: boolean) => void;
}) {
  const [abertoEm] = useState(() => Date.now());
  const [enviando, setEnviando] = useState(false);
  const [terminou, setTerminou] = useState(false);
  const [res, setRes] = useState<Record<string, { ok: boolean; texto: string }>>({});
  const [aplicados, setAplicados] = useState<Record<string, ResultadoPreco["aplicados"]>>({});
  const ler = useServerFn(lerDiariasHq);
  const aplicar = useServerFn(aplicarPrecoNoHq);
  // Lida uma vez ao abrir: os valores confirmados são os que estão na tela.
  const leitura = useQuery({
    queryKey: ["hq-lote", abertoEm],
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const porCategoria = new Map<string, { date: string; tarifa: number }[]>();
      for (const { b, ajuste } of lote)
        if (mudaNoHq(b, ajuste, inicio))
          porCategoria.set(b.category, [
            ...(porCategoria.get(b.category) ?? []),
            ...datasNoHq(b, inicio).map((x) => ({ date: x.date, tarifa: x.tarifa! })),
          ]);
      const lidas = new Map<string, DiariaHq>();
      for (const [category, datas] of porCategoria)
        for (const itens of fatias(datas))
          for (const x of await ler({ data: { category, itens } }))
            lidas.set(`${category}|${x.date}`, x);
      return lidas;
    },
  });
  const linhas = lote.map((x) => {
    const { b, ajuste } = x;
    const noHq = mudaNoHq(b, ajuste, inicio);
    const lidas = noHq
      ? datasNoHq(b, inicio).flatMap((d) => leitura.data?.get(`${b.category}|${d.date}`) ?? [])
      : [];
    return {
      ...x,
      noHq,
      antes: noHq ? b.itens.filter((d) => d.date < inicio).length : 0,
      ...itensDaLeitura(lidas, new Map(b.itens.map((d) => [d.date, pctDe(d)])), ajuste?.razao),
    };
  });
  const nHq = linhas.reduce((n, l) => n + l.itens.length, 0);
  const nRegistro = linhas.filter((l) => !l.noHq).length;
  const confirmar = async () => {
    setEnviando(true);
    for (const l of linhas) {
      const { b, original, ajuste } = l;
      const marcar = (ok: boolean, texto: string) =>
        setRes((r) => ({ ...r, [b.key]: { ok, texto } }));
      if (!l.noHq) {
        try {
          await salvar(b, "aceitou", precoAceito(b), null, tarifaEm, original, ajuste);
          marcar(true, "Decisão registrada");
        } catch (e) {
          marcar(false, `Não foi registrada: ${(e as Error).message}`);
        }
        continue;
      }
      if (!l.itens.length) continue;
      const feitas: ResultadoPreco["aplicados"] = [];
      const falhas: ResultadoPreco["falhas"] = [];
      let mensagem = "";
      let caiu: string | null = null;
      try {
        for (const itens of fatias(l.itens)) {
          const r = await aplicar({ data: { category: b.category, itens } });
          feitas.push(...r.aplicados);
          falhas.push(...r.falhas);
          mensagem = r.message;
        }
      } catch (e) {
        caiu = (e as Error).message;
      }
      let semRegistro = "";
      if (feitas.length) {
        setAplicados((a) => ({ ...a, [b.category]: [...(a[b.category] ?? []), ...feitas] }));
        await salvar(
          b,
          ajuste ? "ajustou" : "aceitou",
          precoAceito(b),
          `aplicado no HQ: ${feitas.length} data(s)`,
          tarifaEm,
          original,
          ajuste,
        ).catch(() => {
          semRegistro = ". O preço mudou, mas a decisão não foi registrada";
        });
      }
      // Sem resposta não dá para saber o que o HQ gravou: para aqui, sem seguir para as próximas.
      if (caiu != null) {
        marcar(
          false,
          `Sem resposta (${caiu}): confira no HQ. As decisões seguintes não foram aplicadas`,
        );
        break;
      }
      marcar(
        feitas.length > 0 && !falhas.length && !semRegistro,
        feitas.length
          ? `${feitas.length} data${feitas.length === 1 ? "" : "s"} no HQ${falhas.map((f) => `; ${dataCurta(f.date)}: ${f.motivo}`).join("")}${semRegistro}`
          : mensagem,
      );
    }
    setEnviando(false);
    setTerminou(true);
  };
  return (
    <Dialog open onOpenChange={(v) => !v && !enviando && onFechar(terminou)}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Aplicar {lote.length} {lote.length === 1 ? "decisão" : "decisões"}
          </DialogTitle>
          <DialogDescription>
            A diária de cada dia no HQ, lida agora, e a nova. Vale para o site e para novas
            reservas. Mudança acima de 30% fica de fora.
          </DialogDescription>
        </DialogHeader>
        {leitura.isPending ? (
          <p className="text-sm text-muted-foreground">Lendo as diárias no HQ…</p>
        ) : leitura.isError ? (
          <p className="text-sm text-destructive">
            Não foi possível ler o HQ: {leitura.error.message}. Nada foi alterado.
          </p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {linhas.map((l) => {
              const r = res[l.b.key];
              return (
                <li key={l.b.key} className="space-y-1 py-2">
                  <p className="font-medium">
                    {l.b.category} · {dataCurta(l.b.de)}
                    {l.b.ate === l.b.de ? "" : ` a ${dataCurta(l.b.ate)}`} ·{" "}
                    {GRUPO_TXT[grupoDe(l.b.acao)]}
                  </p>
                  {l.noHq ? (
                    <>
                      <p className="text-xs tabular-nums">
                        {l.itens.length
                          ? l.itens.map((x, i) => (
                              <span key={x.date} className="inline-block pr-3">
                                {dataCurta(x.date)}: {dinheiro(x.atual, moeda)} →{" "}
                                <b>{dinheiro(x.novo, moeda)}</b>
                                {i < l.itens.length - 1 ? ";" : ""}
                              </span>
                            ))
                          : "Nenhuma data para mudar: esta decisão continua na fila."}
                      </p>
                      {l.fora.map((x) => (
                        <p key={x.date} className="text-xs text-warning">
                          {dataCurta(x.date)} fica de fora: {x.motivo}
                        </p>
                      ))}
                      {l.antes ? (
                        <p className="text-xs text-warning">
                          {l.antes} data{l.antes === 1 ? "" : "s"} antes de {dataCurta(inicio)} de
                          fora: tarifa de temporada.
                        </p>
                      ) : null}
                      {l.ajuste ? (
                        <p className="text-xs text-info">Com o ajuste do seu padrão.</p>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {["baixar", "subir"].includes(grupoDe(l.b.acao))
                        ? "Só registra e sai da fila: a tarifa de temporada você muda direto no HQ."
                        : "Só registra que você vai seguir a recomendação."}
                    </p>
                  )}
                  {r ? (
                    <p className={`text-xs ${r.ok ? "text-success" : "text-destructive"}`}>
                      {r.texto}.
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {terminou ? (
          <>
            {Object.keys(aplicados).length ? (
              <AvisoTime
                texto={Object.entries(aplicados)
                  .map(([c, l]) =>
                    avisoMudanca(
                      c,
                      [...l].sort((x, y) => x.date.localeCompare(y.date)),
                      moeda,
                      "",
                    ),
                  )
                  .join("\n\n")}
              />
            ) : null}
            <Button variant="outline" onClick={() => onFechar(true)}>
              Concluir
            </Button>
          </>
        ) : (
          <Button
            disabled={enviando || !leitura.isSuccess || nHq + nRegistro === 0}
            onClick={() => void confirmar()}
          >
            {enviando
              ? `Aplicando ${Object.keys(res).length + 1} de ${lote.length}… não feche a página`
              : [
                  nHq ? `Confirmar e mudar ${nHq} data${nHq === 1 ? "" : "s"} no HQ` : "Confirmar",
                  nRegistro ? `registrar ${nRegistro}` : "",
                ]
                  .filter(Boolean)
                  .join(" e ")}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AvisoTime({ texto }: { texto: string }) {
  return (
    <div className="space-y-1.5 border-t pt-2">
      <p className="text-xs font-medium">Aviso para o time</p>
      <textarea
        readOnly
        value={texto}
        rows={6}
        className="w-full resize-none rounded-md border bg-muted/40 p-2 text-xs"
        aria-label="Texto do aviso para o time"
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          onClick={() =>
            void navigator.clipboard
              .writeText(texto)
              .then(() => toast.success("Aviso copiado."))
              .catch(() => toast.error("Não consegui copiar; selecione o texto."))
          }
        >
          Copiar
        </Button>
        <Button size="sm" className="flex-1" asChild>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(texto)}`}
            target="_blank"
            rel="noreferrer"
          >
            Abrir no WhatsApp
          </a>
        </Button>
      </div>
    </div>
  );
}

function Acoes({
  b,
  original,
  ajuste,
  ativo,
  tarifaEm,
  feito,
  onFeito,
  moeda,
}: {
  b: Bloco;
  original: Bloco;
  ajuste: AjustePreco | null;
  ativo: boolean;
  tarifaEm: string | null;
  feito: Tomada | undefined;
  onFeito: (t: Tomada) => void;
  moeda: string;
}) {
  const [preco, setPreco] = useState("");
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [refazer, setRefazer] = useState(false);
  const [aviso, setAviso] = useState<{ t: Tomada; texto: string } | null>(null);
  const inicioQ = useInicioCalendarioHq();
  const inicio = inicioQ.data ?? null;
  const aceitoPreco = precoAceito(b);
  const go = async (t: Tomada, p: number | null, m: string | null) => {
    setEnviando(true);
    try {
      await salvar(b, t, p, m, tarifaEm, original, ajuste);
      toast.success("Decisão registrada (nenhuma tarifa foi alterada).");
      // Vou aplicar / Outro preço: mostra o aviso para o time antes de o cartão sair da fila.
      const datas =
        t === "ignorou"
          ? []
          : itensParaHq(
              b,
              t === "aceitou" ? ajuste : null,
              "0000-00-00",
              t === "ajustou" ? p : null,
            );
      if (datas.length)
        setAviso({
          t,
          texto: avisoMudanca(
            b.category,
            datas.map((x) => ({ date: x.date, de: x.atual, para: x.novo })),
            moeda,
            m ?? "",
          ),
        });
      else onFeito(t);
    } catch (e) {
      toast.error(`Não foi possível registrar: ${(e as Error).message}`);
    } finally {
      setEnviando(false);
    }
  };
  if (aviso)
    return (
      <div className="w-72 space-y-2" onClick={(e) => e.stopPropagation()}>
        <AvisoTime texto={aviso.texto} />
        <Button size="sm" variant="ghost" className="w-full" onClick={() => onFeito(aviso.t)}>
          Concluir
        </Button>
      </div>
    );
  if (feito && !refazer)
    return (
      <span className="inline-flex items-center gap-3 text-xs">
        <span className="inline-flex items-center gap-1 font-medium text-success">
          <Check className="size-3.5" aria-hidden />
          {FEITO_TXT[feito]}
        </span>
        <button
          type="button"
          className="font-medium text-link hover:underline"
          onClick={() => setRefazer(true)}
        >
          Decidir de novo
        </button>
      </span>
    );
  const off = !ativo || enviando;
  const dica = (t: string) =>
    ativo ? `${t} ${NOTA_REGISTRO}` : "Em breve: o registro de decisões ainda não foi ligado.";
  const mov = movimentoPct(b);
  const sug =
    b.sugMin != null
      ? `${mov != null && mov < 0 ? "−" : "+"}${Math.abs(Math.round(mov ?? 0))}%`
      : null;
  // Baixar/Subir com alguma data no Rate Calendar: os botões já mudam a tarifa no HQ (e registram a decisão).
  const g = grupoDe(b.acao);
  const noHq = mudaNoHq(b, ajuste, inicio);
  const soTemporada = inicio != null && (g === "baixar" || g === "subir") && !noHq;
  const naoMexer = (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={off}
          title={dica("Registra que você não vai mexer, com motivo opcional.")}
          className="text-xs text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50"
        >
          Não vou mexer
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 space-y-2">
        <Input
          placeholder="Motivo (opcional)"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
        <Button
          size="sm"
          className="w-full"
          disabled={enviando}
          onClick={() => go("ignorou", null, motivo)}
        >
          Registrar
        </Button>
        <p className="text-xs text-muted-foreground">{NOTA_REGISTRO}</p>
      </PopoverContent>
    </Popover>
  );
  if (noHq)
    return (
      <div
        className="flex flex-wrap items-center justify-end gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <AplicarHq
          b={b}
          original={original}
          ajuste={ajuste}
          tarifaEm={tarifaEm}
          moeda={moeda}
          onFeito={onFeito}
          inicio={inicio}
          rotulo={sug ? `Aplicar no HQ ${sug}` : "Aplicar no HQ"}
        />
        <AplicarHq
          b={b}
          original={original}
          ajuste={ajuste}
          tarifaEm={tarifaEm}
          moeda={moeda}
          onFeito={onFeito}
          inicio={inicio}
          rotulo="Outro preço no HQ"
          livre
        />
        {naoMexer}
      </div>
    );
  return (
    <div
      className="flex flex-wrap items-center justify-end gap-2"
      onClick={(e) => e.stopPropagation()}
    >
      {soTemporada ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="inline-flex cursor-help items-center gap-1 text-xs text-warning"
            >
              <Info className="size-3.5" aria-hidden /> Tarifa de temporada: só registra
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs text-xs">
            Antes de {dataCurta(inicio)} a tarifa é da temporada no HQ (Seasons): mudar lá altera o
            período inteiro. Aqui só registra a decisão.
          </TooltipContent>
        </Tooltip>
      ) : null}
      <Button
        size="sm"
        disabled={off}
        title={dica(
          aceitoPreco != null
            ? `Registra que você vai aplicar ${sug ?? "a sugestão"} sobre a tarifa de hoje.`
            : "Registra que você vai seguir a recomendação.",
        )}
        onClick={() => go("aceitou", aceitoPreco, null)}
      >
        {sug ? `Vou aplicar ${sug}` : "Vou seguir"}
      </Button>
      <Popover>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" disabled={off} title={dica("Registra outro preço.")}>
            Outro preço
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-56 space-y-2">
          <label className="block text-xs text-muted-foreground">Preço aplicado (diária)</label>
          <Input type="number" min={1} value={preco} onChange={(e) => setPreco(e.target.value)} />
          <Input
            placeholder="Motivo (opcional)"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
          <Button
            size="sm"
            className="w-full"
            disabled={!(Number(preco) > 0) || enviando}
            onClick={() => go("ajustou", Number(preco), motivo)}
          >
            Registrar
          </Button>
          <p className="text-xs text-muted-foreground">{NOTA_REGISTRO}</p>
        </PopoverContent>
      </Popover>
      {naoMexer}
      {!ativo ? <span className="text-xs text-muted-foreground">em breve</span> : null}
    </div>
  );
}

/* ───────────────────────── fila ───────────────────────── */

const ICONE: Record<IconeAcao, typeof ArrowDown> = {
  baixar: ArrowDown,
  subir: ArrowUp,
  canais: Megaphone,
  verificar: AlertTriangle,
  manter: Minus,
};

/** Ponto do card pela janela de captura (antes a borda inteira, grossa, em todos os cards). */
const JANELA_BARRA: Record<string, string> = {
  agora: "bg-destructive",
  ultima: "bg-warning",
  cedo: "bg-info/60",
  tarde: "bg-muted-foreground/30",
};

const COLUNAS =
  "grid grid-cols-2 items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(10rem,1.5fr)_minmax(9rem,1.1fr)_minmax(7rem,1fr)_12rem_5.5rem_1rem]";
/** Seção da Documentação que explica cada ação. */
const DOC_DA_ACAO: Record<GrupoAcao, string> = {
  baixar: "desconto",
  subir: "aumento",
  "acao-comercial": "baixar",
  verificar: "decisao",
  manter: "decisao",
};

/** Uma decisão da fila: a linha resume, o clique abre a conta e os botões. */
const diaDe = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

/** De onde vem a tarifa do cartão e, quando for diferente, a diária do próprio dia no HQ (lida ao abrir o cartão). */
function DiariaNoHq({ b, moeda }: { b: Bloco; moeda: string }) {
  const ler = useServerFn(diariasDoCartao);
  const itens = b.itens.filter((x) => x.tarifa != null);
  const datas = itens.map((x) => x.date);
  const q = useQuery({
    queryKey: ["hq-diaria-do-dia", b.category, datas],
    queryFn: () => ler({ data: { category: b.category, datas } }),
    enabled: datas.length > 0,
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (!datas.length) return null;
  const hq = new Map(q.data?.map((x) => [x.date, x.hq]));
  const difere = itens.some((x) => {
    const v = hq.get(x.date);
    return v != null && Math.round(v) !== Math.round(x.tarifa!);
  });
  // Dias seguidos com a mesma diária viram um trecho só.
  const trechos: { de: string; ate: string; v: number | null }[] = [];
  for (const d of datas) {
    const v = hq.get(d) ?? null;
    const u = trechos.at(-1);
    if (u && u.v === v && Date.parse(d) - Date.parse(u.ate) === 86400000) u.ate = d;
    else trechos.push({ de: d, ate: d, v });
  }
  return (
    <p className="text-xs tabular-nums text-muted-foreground">
      Tarifa do cartão: média de 7 diárias a partir da retirada.
      {q.isPending ? " Lendo a diária do dia no HQ…" : null}
      {q.isError ? " Não deu para ler a diária do dia no HQ agora." : null}
      {difere ? (
        <>
          {" "}
          Diária do dia no HQ:{" "}
          <span className="text-foreground">
            {trechos
              .map(
                (t) =>
                  `${t.de === t.ate ? dataCurta(t.de) : `${dataCurta(t.de)} a ${dataCurta(t.ate)}`} ${t.v == null ? "sem leitura" : dinheiro(t.v, moeda)}`,
              )
              .join(" · ")}
          </span>
        </>
      ) : null}
    </p>
  );
}

function Linha({
  b,
  aberta,
  onAbrir,
  moeda,
  onOpen,
  ativo,
  tarifaEm,
  feito,
  registro,
  onFeito,
  minimos,
  repetindo,
  original,
  ajuste,
  leitura,
  promo,
  infoDia,
  onPorque,
  marcada,
  onMarcar,
}: {
  /** Seleção para aplicar várias de uma vez; sem onMarcar, a linha não tem caixa. */
  marcada: boolean;
  onMarcar?: ((v: boolean) => void) | undefined;
  aberta: boolean;
  onAbrir: () => void;
  onPorque?: AbrirPorque | undefined;
  infoDia?: ((category: string, date: string) => InfoDia | undefined) | undefined;
  /** Datas do bloco com passagem aérea em promoção (data de ida). */
  promo: string[];
  b: Bloco;
  original: Bloco;
  ajuste: AjustePreco | null;
  leitura: Leitura | null;
  moeda: string;
  onOpen: (d: Decisao) => void;
  ativo: boolean;
  tarifaEm: string | null;
  feito: Tomada | undefined;
  /** A decisão gravada que cobre o bloco (lista "Já decididas"). */
  registro: DecisaoFeita | null;
  onFeito: (t: Tomada) => void;
  minimos: MinimoLinha[];
  repetindo: Repetindo[];
}) {
  const d = b.itens.reduce((a, x) => (x.lead < a.lead ? x : a));
  const l = lerDecisao(b, moeda);
  const minimo = avisoMinimo(minimos, d.category, d.date, d.lead, d.tarifa);
  // Só nas datas que estão acima do ritmo normal (as mesmas que recebem Subir pelo padrão).
  const rep = repetindo.find(
    (r) =>
      r.category === d.category && r.mes === Number(d.date.slice(5, 7)) && r.datas.includes(d.date),
  );
  const notas = [b.itens.find((x) => x.alertaDentro)?.alertaDentro, rep?.texto, minimo?.texto];
  const av = avisosVisiveis(d);
  const grupo = grupoDe(b.acao);
  const IconeAcao = ICONE[grupo === "acao-comercial" ? "canais" : grupo];
  return (
    <div className="border-b border-border last:border-0">
      <div onClick={onAbrir} className={`cursor-pointer py-3 text-sm hover:bg-muted/40 ${COLUNAS}`}>
        <div className="col-span-2 flex min-w-0 items-start gap-1 md:col-span-1">
          {onMarcar ? (
            <label className="-my-2 cursor-pointer p-2" onClick={(e) => e.stopPropagation()}>
              <Checkbox
                className="block"
                checked={marcada}
                onCheckedChange={(v) => onMarcar(v === true)}
                aria-label={`Selecionar ${b.category}, ${dataCurta(b.de)} a ${dataCurta(b.ate)}`}
              />
            </label>
          ) : null}
          <div className="min-w-0">
            <button
              type="button"
              aria-expanded={aberta}
              className="flex items-center gap-2 text-left font-medium"
            >
              <span
                className={`size-2 shrink-0 rounded-full ${b.janela ? JANELA_BARRA[b.janela] : "bg-border"}`}
                title={b.janela ? JANELA_TXT[b.janela] : undefined}
              />
              {b.category}
            </button>
            <div className="pl-4 text-xs text-muted-foreground">
              {b.de === b.ate ? dataCurta(b.de) : `${dataCurta(b.de)} a ${dataCurta(b.ate)}`} ·{" "}
              {b.lead === 1 ? "falta 1 dia" : `faltam ${b.lead} dias`}
            </div>
          </div>
        </div>
        <div className="min-w-0">
          <div className={`flex items-center gap-1.5 font-semibold ${GRUPO_TOM[grupo]}`}>
            <IconeAcao className="size-4 shrink-0" aria-hidden />
            {grupo === "acao-comercial" ? "Revisar canais" : l.titulo}
          </div>
          <div
            className="text-xs tabular-nums text-muted-foreground"
            title="Média de 7 diárias a partir da retirada. Abra para ver a diária do dia no HQ."
          >
            {l.para ? (
              <>
                {l.de} → <b className="text-foreground">{l.para}</b>
              </>
            ) : (
              <>
                {l.de}
                {grupo === "acao-comercial" ? ", sem mexer no preço" : ""}
              </>
            )}
          </div>
        </div>
        <BarraMeta m={l.meta} />
        <VotosCurtos l={l} />
        <div className="text-right tabular-nums md:text-right">
          {feito ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
              <Check className="size-3.5" aria-hidden />
              {registro ? diaDe(registro.decided_at) : FEITO_TXT[feito]}
            </span>
          ) : (
            <span className="font-medium">{b.emJogo >= 0.5 ? dinheiro(b.emJogo, moeda) : "—"}</span>
          )}
        </div>
        <ChevronDown
          aria-hidden
          className={`hidden size-4 text-muted-foreground transition-transform md:block ${aberta ? "rotate-180" : ""}`}
        />
      </div>
      {aberta ? (
        <div className="space-y-3 border-t border-border bg-muted/20 px-4 py-4 text-sm">
          {registro ? (
            <p className="text-success">
              Decidido em {diaDe(registro.decided_at)}
              {registro.user_email ? ` por ${registro.user_email.split("@")[0]}` : ""}:{" "}
              {FEITO_TXT[registro.decision]}
              {registro.applied_price != null
                ? `, ${dinheiro(Number(registro.applied_price), moeda)}`
                : ""}
              .{" "}
              <span className="text-muted-foreground">
                Volta para a fila em {DECISAO_VALE_DIAS} dias, ou antes se a sugestão mudar de ação.
              </span>
            </p>
          ) : null}
          {l.jogo ? (
            <p className="tabular-nums">
              <b>{l.jogo.titulo}</b>
              <span className="text-muted-foreground">: {l.jogo.parte}.</span>
              {l.alem ? <span className="text-warning"> O que fazer: {l.alem}.</span> : null}
            </p>
          ) : null}
          <DiariaNoHq b={b} moeda={moeda} />
          <CorpoDecisao
            l={l}
            moeda={moeda}
            onPorque={onPorque ? (pilar) => onPorque(pilar, d) : undefined}
            aviso={av.length ? `Dados: ${av.join(" · ")}` : undefined}
            acoes={
              <Acoes
                b={b}
                original={original}
                ajuste={ajuste}
                ativo={ativo}
                tarifaEm={tarifaEm}
                feito={feito}
                onFeito={onFeito}
                moeda={moeda}
              />
            }
          >
            <Confianca d={d} />
            {promo.length ? (
              <p>
                Passagem para Orlando ou Miami em promoção em{" "}
                {promo.map((x) => dataCurta(x)).join(", ")}: pode haver mais procura.
              </p>
            ) : null}
            {notas.filter(Boolean).map((n) => (
              <p key={n}>{n}</p>
            ))}
            {leitura ? <p>Seu padrão: {leitura.texto}</p> : null}
            {b.captura ? (
              <div className="text-muted-foreground">
                <MiniCurva c={b.captura} lead={b.itens[0]!.lead} />
                Quanto das reservas costuma já ter entrado em cada antecedência (
                {BASE_TXT[b.captura.base]}, {b.captura.datas} datas encerradas).
              </div>
            ) : null}
            <DiaADia b={b} infoDia={infoDia} onOpen={onOpen} />
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              <button
                type="button"
                className="font-medium text-link hover:underline"
                onClick={() => onOpen(d)}
              >
                Abrir {dataCurta(d.date)} completa
              </button>
              <Link
                to="/precificacao"
                search={{ aba: "documentacao" }}
                hash={DOC_DA_ACAO[grupo]}
                className="font-medium text-link hover:underline"
              >
                Como a fila chega nisso
              </Link>
            </p>
          </CorpoDecisao>
          {ajuste ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {ajuste.texto}
              {sugestaoTxt(original, moeda)
                ? ` Sugestão da regra (a que as outras abas mostram): ${sugestaoTxt(original, moeda)}.`
                : ""}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Avisos de dados que mudam de data a data. Sem o de equivalência: o pareamento pelo nome já garante a comparação. */
const avisosVisiveis = (d: Decisao) =>
  avisos(d).principais.filter((x) => !x.includes("equivalência"));

/** Os sinais sustentam a decisão? Pesa na ordem da fila, não na ação. Diz QUAL sinal falta ou discorda. */
function Confianca({ d }: { d: Decisao }) {
  const porque = d.confianca.motivos.filter((m) =>
    /contradiz|é neutro|^sem (mercado|histórico)/.test(m),
  );
  return (
    <p>
      <b>Confiança {NIVEL_CONF_TXT[d.confianca.nivel].toLowerCase()}</b>
      {porque.length
        ? `: ${porque.join("; ")}.`
        : d.confianca.nivel === "alta"
          ? ": os sinais sustentam a decisão."
          : "."}
    </p>
  );
}

const OCC_VIZ: Record<string, string> = {
  abaixo: "text-destructive",
  dentro: "",
  acima: "text-success",
};

/**
 * A decisão de uma data no detalhe: ação, nível, os 4 pilares, a confiança e a vizinhança.
 * Mesma conta e mesmos textos do cartão da fila (é a mesma Decisao, num bloco de um dia).
 */
export function DecisaoDaData({
  d,
  moeda,
  onPorque,
}: {
  d: Decisao;
  moeda: string;
  onPorque?: AbrirPorque | undefined;
}) {
  const b = agruparBlocos([d])[0]!;
  const l = lerDecisao(b, moeda);
  const nv = nivelDe(d);
  const av = avisosVisiveis(d);
  return (
    <TooltipProvider>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <TituloDecisao l={l} />
          <Tooltip>
            <TooltipTrigger asChild>
              <span className={`cursor-help text-xs font-medium ${NIVEL_TXT[nv]?.c ?? ""}`}>
                {NIVEL_DECISAO_TXT[nv]}
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs">{NIVEL_DECISAO_DICA[nv]}</TooltipContent>
          </Tooltip>
          {b.janela ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  className={`cursor-help rounded border px-1.5 py-0.5 text-xs font-medium ${JANELA_BORDA[b.janela]}`}
                >
                  {JANELA_TXT[b.janela]}
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs text-xs">{JANELA_DICA[b.janela]}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
        <CorpoDecisao
          key={`${d.date}|${d.category}`}
          l={l}
          moeda={moeda}
          aberto
          onPorque={onPorque ? (pilar) => onPorque(pilar, d) : undefined}
        >
          <Confianca d={d} />
        </CorpoDecisao>
        {av.length ? <p className="text-xs text-warning">Dados: {av.join(" · ")}</p> : null}
        {d.viz ? (
          <div className="text-xs">
            <span className="text-muted-foreground">Vizinhança (±{d.viz.raio} dias): </span>
            {[...d.viz.datas, { date: d.date, occ: d.occ, gapPp: d.gapPp }]
              .sort((x, y) => (x.date < y.date ? -1 : 1))
              .map((v, i, arr) => (
                <span
                  key={v.date}
                  className={`tabular-nums ${v.occ ? OCC_VIZ[v.occ] : "text-muted-foreground"} ${v.date === d.date ? "font-semibold" : ""}`}
                >
                  {dataCurta(v.date)}{" "}
                  {v.gapPp == null ? "—" : `${v.gapPp > 0 ? "+" : ""}${Math.round(v.gapPp)}`}
                  {i < arr.length - 1 ? " · " : ""}
                </span>
              ))}
            <span className="text-muted-foreground">
              {" "}
              p.p. Dos {d.viz.n} dias ao redor, {d.viz.abaixo} também estão vendendo abaixo do
              esperado
              {d.occ === "abaixo"
                ? d.viz.ruim
                  ? ": o período todo está fraco, por isso pede ação."
                  : ": só este dia está fraco, então não vale mexer no preço por ele."
                : "."}
            </span>
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Sugestão para avaliação: nenhuma tarifa é alterada automaticamente.
        </p>
      </div>
    </TooltipProvider>
  );
}

/**
 * "Na fila": a decisão das Prioridades para uma data, categoria a categoria, para as abas de apoio (Gestão, Faixa de preço)
 * mostrarem a MESMA ação em vez de concluir algo sozinhas.
 */
export function NaFila({
  ds,
  moeda,
  onAbrir,
  vazio = "Sem decisão na fila para esta data (sem esperada de ocupação para comparar).",
}: {
  ds: Decisao[];
  moeda: string;
  onAbrir?: ((d: Decisao) => void) | undefined;
  vazio?: string;
}) {
  const ord = [...ds].sort(
    (a, b) =>
      (COM_ACAO(b.acao) ? 1 : 0) - (COM_ACAO(a.acao) ? 1 : 0) ||
      a.category.localeCompare(b.category),
  );
  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3 text-sm">
      <div className="text-xs font-medium text-muted-foreground">Na fila das Prioridades</div>
      {ord.length ? (
        ord.map((d) => {
          const acao = etiquetaAcao(agruparBlocos([d])[0]!, moeda);
          const Icone = ICONE[acao.icone];
          const nv = nivelDe(d);
          return (
            <div key={`${d.date}|${d.category}`} className="flex flex-wrap items-center gap-2">
              {ord.length > 1 ? <span className="w-36 truncate text-xs">{d.category}</span> : null}
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium ${acao.cor}`}
              >
                <Icone className="size-3.5" />
                {acao.texto}
              </span>
              <span className={`text-xs ${NIVEL_TXT[nv]?.c ?? ""}`}>{NIVEL_DECISAO_TXT[nv]}</span>
              {onAbrir ? (
                <button
                  type="button"
                  className="ml-auto text-xs font-medium text-link hover:underline"
                  onClick={() => onAbrir(d)}
                >
                  Ver nas Prioridades →
                </button>
              ) : null}
            </div>
          );
        })
      ) : (
        <p className="text-xs text-muted-foreground">{vazio}</p>
      )}
    </div>
  );
}

/** Uma linha para "Ainda cedo" e "Janela passou": sem preço e sem botões. */
function LinhaCompacta({ b, onOpen }: { b: Bloco; onOpen: (d: Decisao) => void }) {
  const d = b.itens.reduce((a, x) => (x.lead < a.lead ? x : a));
  return (
    <button
      type="button"
      onClick={() => onOpen(d)}
      className="block w-full truncate rounded px-2 py-1.5 text-left text-xs hover:bg-muted/50"
      title={linhaCompacta(b)}
    >
      {linhaCompacta(b)}
    </button>
  );
}

const PAGINA = 10;

/** As listas da fila: a do dia, uma por ação e as que estão fora da janela. */
type ListaFila = "hoje" | GrupoAcao | "cedo" | "passou" | "decididas";
const LISTAS: ListaFila[] = ["hoje", ...GRUPOS, "cedo", "passou", "decididas"];
const LISTA_TXT: Record<ListaFila, string> = {
  hoje: "Hoje",
  ...GRUPO_TXT,
  "acao-comercial": "Revisar canais",
  cedo: "Ainda cedo",
  passou: "Já passou",
  decididas: "Já decididas",
};

export function FilaDecisoes({
  blocos,
  moeda,
  onOpen,
  tarifaEm,
  filtroAtivo,
  onLimparFiltro,
  minimos = [],
  repetindo = [],
  promoDatas = new Set<string>(),
  infoDia,
  onPorque,
  inferidos = [],
}: {
  /** Decisões inferidas da tarifa (aba Resultados): o padrão aprende também sem clique. */
  inferidos?: DecisaoRegistrada[];
  /** "Por quê?" de cada pilar do card: abre a aba de apoio filtrada. */
  onPorque?: AbrirPorque | undefined;
  /** Nível e ocupação de cada data (Prioridades), para o "ver dia a dia". */
  infoDia?: ((category: string, date: string) => InfoDia | undefined) | undefined;
  /** Datas de ida com passagem aérea em promoção (Promoções aéreas). */
  promoDatas?: Set<string>;
  blocos: Bloco[];
  moeda: string;
  onOpen: (d: Decisao) => void;
  tarifaEm: string | null;
  minimos?: MinimoLinha[];
  repetindo?: Repetindo[];
  filtroAtivo: string | null;
  onLimparFiltro: () => void;
}) {
  const reg = useRegistroDisponivel();
  const [feitos, setFeitos] = useState<Record<string, Tomada>>({});
  const [lista, setLista] = useState<ListaFila>("hoje");
  const [limite, setLimite] = useState(PAGINA);
  // undefined = ninguém mexeu ainda: a primeira decisão vem aberta, para mostrar o que o clique faz.
  const [aberta, setAberta] = useState<string | null | undefined>(undefined);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [lote, setLote] = useState<ItemLote[] | null>(null);
  const inicioHq = useInicioCalendarioHq().data ?? null;
  const pad = usePadraoAceite();
  const recarregarPadrao = useRecarregarPadrao();
  // Cliques + o que a tarifa mostrou que foi seguido ou não (sem clique nenhum o padrão também aprende).
  const perfil = pad.data
    ? inferidos.length
      ? construirPerfil([...pad.data.registros, ...inferidos], pad.data.config)
      : pad.data.perfil
    : null;
  // Preço sugerido ajustado pelo padrão aprendido (o original fica guardado para o registro).
  const ajustados = new Map(
    blocos.map((b) => [b.key, perfil ? ajustarBloco(b, perfil) : { bloco: b, ajuste: null }]),
  );
  const blocosP = blocos.map((b) => ajustados.get(b.key)!.bloco);
  const originais = new Map(blocos.map((b) => [b.key, b]));
  const ordenar = (l: Bloco[]) => (perfil ? ordenarPorPadrao(l, perfil) : l);
  // O que já foi decidido sai das listas de ação até o resultado ser conferido.
  const feitas = new Map(
    blocosP.flatMap((b) => {
      const f = decisaoDoBloco(b, pad.data?.registros ?? []);
      return f ? [[b.key, f] as const] : [];
    }),
  );
  const pendentes = blocosP.filter((b) => !feitas.has(b.key));
  const fila0 = separarFila(pendentes);
  const listas: Record<ListaFila, Bloco[]> = {
    hoje: ordenar(decidirHoje(pendentes, pendentes.length)),
    ...(Object.fromEntries(
      Object.entries(fila0.porGrupo).map(([g, l]) => [g, ordenar(l)]),
    ) as typeof fila0.porGrupo),
    cedo: fila0.cedo,
    passou: fila0.passou,
    decididas: blocosP
      .filter((b) => feitas.has(b.key))
      .sort((a, b) => feitas.get(b.key)!.decided_at.localeCompare(feitas.get(a.key)!.decided_at)),
  };
  const comItens = LISTAS.filter((k) => k === "hoje" || listas[k].length);
  // Com um dia escolhido no calendário, "Hoje" pode ficar vazia: mostra a primeira lista que tem esse dia.
  const atual =
    listas[lista].length || (lista === "hoje" && !filtroAtivo)
      ? lista
      : (comItens.find((k) => listas[k].length) ?? "hoje");
  const blocosDaLista = listas[atual];
  const abre = proximaAbertura(blocos);
  const compacta = atual === "cedo" || atual === "passou";
  const chaveAberta = aberta === undefined ? blocosDaLista[0]?.key : aberta;
  const podeMarcar =
    REGISTRO_DECISOES_ATIVO && !!reg.data && inicioHq != null && atual !== "decididas";
  // Só o que está na tela: trocar de lista ou de filtro nunca aplica algo que você não vê.
  const visiveis = blocosDaLista.slice(0, limite).filter((b) => !feitos[b.key]);
  const selecionadas = podeMarcar && !compacta ? visiveis.filter((b) => marcadas.has(b.key)) : [];
  const linha = (b: Bloco) => (
    <Linha
      key={b.key}
      marcada={marcadas.has(b.key)}
      onMarcar={
        podeMarcar && !feitos[b.key]
          ? (v) =>
              setMarcadas((m) => {
                const n = new Set(m);
                if (v) n.add(b.key);
                else n.delete(b.key);
                return n;
              })
          : undefined
      }
      b={b}
      aberta={chaveAberta === b.key}
      onAbrir={() => setAberta(chaveAberta === b.key ? null : b.key)}
      original={originais.get(b.key) ?? b}
      ajuste={ajustados.get(b.key)?.ajuste ?? null}
      leitura={perfil ? lerPadrao(perfil, tipoDoBloco(b)) : null}
      moeda={moeda}
      onOpen={onOpen}
      ativo={REGISTRO_DECISOES_ATIVO && !!reg.data}
      tarifaEm={tarifaEm}
      feito={feitos[b.key] ?? feitas.get(b.key)?.decision}
      registro={feitas.get(b.key) ?? null}
      onFeito={(t) => {
        setFeitos((f) => ({ ...f, [b.key]: t }));
        // Relida do banco, a decisão vai para "Já decididas" e a próxima da lista abre sozinha.
        void recarregarPadrao().then(() => {
          setFeitos(({ [b.key]: _, ...resto }) => resto);
          setAberta(undefined);
        });
      }}
      minimos={minimos}
      repetindo={repetindo}
      promo={b.itens.map((x) => x.date).filter((x) => promoDatas.has(x))}
      infoDia={infoDia}
      onPorque={onPorque}
    />
  );
  // Base da curva de captura usada em cada categoria (pode variar por mês).
  const bases = new Map<string, Set<string>>();
  for (const b of blocos) {
    const s = bases.get(b.category) ?? new Set<string>();
    s.add(b.captura ? BASE_TXT[b.captura.base] : "sem curva");
    bases.set(b.category, s);
  }
  return (
    <TooltipProvider delayDuration={150}>
      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h2 className="font-semibold">Fila de decisões</h2>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info
                  className="size-4 cursor-help text-muted-foreground"
                  aria-label="Sobre a fila"
                />
              </TooltipTrigger>
              <TooltipContent className="max-w-md space-y-1.5 text-xs">
                <p>
                  Ponto vermelho = janela Agora; âmbar = Última chance. “Em jogo” é a parte que
                  depende das vendas dos próximos 14 dias. As setas mostram o que cada sinal pede;
                  âmbar discorda da decisão.
                </p>
                <p>
                  Ordem: primeiro onde mais dinheiro depende das vendas dos próximos 14 dias; quando
                  um sinal falta ou contradiz os outros, a decisão desce.
                </p>
                <p>
                  Datas consecutivas da mesma categoria com a mesma ação e a mesma janela formam um
                  bloco. Regra {RULE_VERSION}. Nenhuma tarifa é alterada automaticamente.
                </p>
                {bases.size ? (
                  <p>
                    Base da curva de captura:{" "}
                    {[...bases]
                      .sort(([a], [b]) => (a < b ? -1 : 1))
                      .map(([c, st]) => `${c}: ${[...st].join(" / ")}`)
                      .join(" · ")}
                    .
                  </p>
                ) : null}
              </TooltipContent>
            </Tooltip>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {filtroAtivo ? (
              <>
                <button
                  type="button"
                  onClick={onLimparFiltro}
                  className="inline-flex items-center gap-1 rounded-full bg-primary/30 px-2 py-0.5 text-foreground"
                >
                  Só {filtroAtivo} <X className="size-3" aria-label="Limpar filtro" />
                </button>
              </>
            ) : null}
          </div>
        </div>
        {blocos.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma data com sinal de ocupação neste recorte.
          </p>
        ) : (
          <div className="space-y-3">
            <Segmented
              label="Qual lista da fila"
              value={atual}
              onChange={(v) => (
                setLista(v),
                setLimite(PAGINA),
                setAberta(null),
                setMarcadas(new Set())
              )}
              options={comItens.map((k) => ({
                value: k,
                label: `${LISTA_TXT[k]} ${listas[k].length}`,
              }))}
            />
            {!blocosDaLista.length ? (
              <p className="rounded border border-dashed border-border p-3 text-sm text-muted-foreground">
                Nada na janela de ação agora.
                {abre ? ` A próxima janela abre em ${dataCurta(abre)}.` : ""}
              </p>
            ) : compacta ? (
              <div>
                {blocosDaLista.slice(0, limite).map((b) => (
                  <LinhaCompacta key={b.key} b={b} onOpen={onOpen} />
                ))}
              </div>
            ) : (
              <div>
                <div
                  className={`hidden border-b border-border pb-1 text-xs text-muted-foreground md:grid ${COLUNAS}`}
                >
                  {podeMarcar ? (
                    <label className="flex cursor-pointer items-center gap-2 pl-2">
                      <Checkbox
                        checked={
                          selecionadas.length === 0
                            ? false
                            : selecionadas.length === visiveis.length || "indeterminate"
                        }
                        onCheckedChange={(v) =>
                          setMarcadas(new Set(v === true ? visiveis.map((b) => b.key) : []))
                        }
                        aria-label="Selecionar todas as que estão na tela"
                      />
                      Categoria e datas
                    </label>
                  ) : (
                    <span className="pl-4">Categoria e datas</span>
                  )}
                  <span>Decisão</span>
                  <span>Previsto</span>
                  <span>Sinais</span>
                  <span className="text-right">Em jogo</span>
                  <span />
                </div>
                {blocosDaLista.slice(0, limite).map(linha)}
              </div>
            )}
            {blocosDaLista.length > limite ? (
              <Button size="sm" variant="ghost" onClick={() => setLimite((n) => n + PAGINA)}>
                Mostrar mais {Math.min(PAGINA, blocosDaLista.length - limite)} de{" "}
                {blocosDaLista.length - limite}
              </Button>
            ) : null}
          </div>
        )}
        {selecionadas.length ? (
          <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background p-3 shadow-md">
            <span className="text-sm font-medium">
              {selecionadas.length} selecionada{selecionadas.length === 1 ? "" : "s"}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setMarcadas(new Set())}>
                Limpar
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  setLote(
                    selecionadas.map((b) => ({
                      b,
                      original: originais.get(b.key) ?? b,
                      ajuste: ajustados.get(b.key)?.ajuste ?? null,
                    })),
                  )
                }
              >
                Conferir e aplicar
              </Button>
            </div>
          </div>
        ) : null}
        {lote && inicioHq ? (
          <AplicarVarias
            lote={lote}
            inicio={inicioHq}
            tarifaEm={tarifaEm}
            moeda={moeda}
            onFechar={(mexeu) => {
              setLote(null);
              if (!mexeu) return;
              setMarcadas(new Set());
              void recarregarPadrao().then(() => setAberta(undefined));
            }}
          />
        ) : null}
        {pad.data && REGISTRO_DECISOES_ATIVO ? (
          <SeuPadrao
            key={JSON.stringify(pad.data.config)}
            perfil={perfil ?? pad.data.perfil}
            inferidos={inferidos.length}
            config={pad.data.config}
            podeSalvar={pad.data.podeSalvar}
          />
        ) : null}
      </Card>
    </TooltipProvider>
  );
}
