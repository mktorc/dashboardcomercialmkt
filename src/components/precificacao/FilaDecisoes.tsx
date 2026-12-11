import { useState } from "react";
import { ABA_DO_PILAR, type AbrirPorque } from "@/components/precificacao/foco";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useServerFn } from "@tanstack/react-start";
import { aplicarPrecoNoHq, type ResultadoPreco } from "@/lib/hq-precos.functions";
import { AlertTriangle, ArrowDown, ArrowUp, Info, Megaphone, Minus, Plane } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
  DICA_REVISAR,
  GRUPOS,
  GRUPO_TXT,
  RULE_VERSION,
  carrosDiaTxt,
  dataCurta,
  decidirHoje,
  dinheiro,
  frases,
  grupoDe,
  proximaAbertura,
  avisos,
  motivoVerificar,
  movimentoPct,
  explicarConfianca,
  difFaixaPct,
  blocosPilares,
  cabecalho,
  contexto,
  etiquetaAcao,
  COR_BARRA,
  ETIQUETA_BLOCO,
  type BlocoPilar,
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
  nivelDe,
  pilarDemanda,
  COM_ACAO,
} from "@/lib/decisao";

const GRUPO_TOM: Record<GrupoAcao, string> = {
  baixar: "text-sky-700 dark:text-sky-300",
  subir: "text-emerald-700 dark:text-emerald-300",
  "acao-comercial": "text-amber-700 dark:text-amber-300",
  verificar: "text-muted-foreground",
  manter: "text-muted-foreground",
};
const FEITO_TXT = { aceitou: "vou aplicar", ajustou: "outro preço", ignorou: "não vou mexer" };

/* ───────────────────────── cards do topo ───────────────────────── */

export function ResumoDecisoes({ r, moeda }: { r: ResumoDia; moeda: string }) {
  const por = r.paraDecidirPor;
  const div = [
    por.baixar && `${por.baixar} baixar`,
    por.subir && `${por.subir} subir`,
    por["acao-comercial"] && `${por["acao-comercial"]} revisar canais`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <TooltipProvider delayDuration={150}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-3">
          <div className="text-xs text-muted-foreground">Para decidir agora</div>
          <div className="text-2xl font-semibold tabular-nums">{r.paraDecidir}</div>
          <div className="text-xs text-muted-foreground">
            {div || "nenhuma em Agora/Última chance"}
            {r.aindaCedo ? ` · +${r.aindaCedo} ainda cedo` : ""}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-xs text-muted-foreground">Carros faltando</div>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="w-fit cursor-help text-2xl font-semibold tabular-nums">
                {carrosDiaTxt(r.carrosAbaixoDia)} carros/dia · {r.datasAbaixo}{" "}
                {r.datasAbaixo === 1 ? "dia" : "dias"}
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs">
              Faltam em média {carrosDiaTxt(r.carrosAbaixoDia)} carros por dia em {r.datasAbaixo}{" "}
              dias que ainda dá para recuperar (Agora e Última chance), comparado com o que
              costumava estar reservado nesta mesma antecedência; cada dia × categoria conta
              separado.
            </TooltipContent>
          </Tooltip>
          <div className="text-xs text-muted-foreground">abaixo do esperado, na janela de ação</div>
        </Card>
        <Card className="p-3">
          <div className="text-xs text-muted-foreground">Receita em risco</div>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="w-fit cursor-help text-2xl font-semibold tabular-nums text-red-700 dark:text-red-300">
                {dinheiro(r.receitaRisco, moeda)}
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs">
              Quanto deixamos de faturar se os carros que faltam nesses dias não forem vendidos:
              carros abaixo do esperado × tarifa de hoje, só nas decisões de agora (Baixar e Revisar
              canais). Contando também as datas ainda cedo: {dinheiro(r.receitaRiscoTotal, moeda)}.
            </TooltipContent>
          </Tooltip>
          <div className="text-xs text-muted-foreground">
            se os carros que faltam não forem vendidos
          </div>
          {r.receitaPotencial > 0 ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="mt-1 w-fit cursor-help text-xs text-emerald-600 dark:text-emerald-400">
                  + {dinheiro(r.receitaPotencial, moeda)} se aplicar as subidas sugeridas
                </div>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs text-xs">
                Ganho extra ao subir o preço nas datas que estão vendendo acima do esperado: carros
                acima do esperado × (preço sugerido − preço de hoje). É pequeno porque cada sugestão
                sobe só um passo de cada vez (5% a 10%, conforme a antecedência).
                {r.receitaPotencialTotal > r.receitaPotencial
                  ? ` Contando as datas ainda cedo: ${dinheiro(r.receitaPotencialTotal, moeda)}.`
                  : ""}
              </TooltipContent>
            </Tooltip>
          ) : null}
        </Card>
      </div>
    </TooltipProvider>
  );
}

/* ───────────────────────── detalhes de tooltip ───────────────────────── */

const OCC_TXT = {
  abaixo: "abaixo da meta de hoje",
  dentro: "na meta de hoje",
  acima: "acima da meta de hoje",
};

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
  critica: { t: "Crítica", c: "text-red-600 dark:text-red-400" },
  atencao: { t: "Atenção", c: "text-orange-600 dark:text-orange-400" },
  monitorar: { t: "Monitorar", c: "text-amber-600 dark:text-amber-400" },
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
        className="text-xs font-medium text-primary hover:underline"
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
                  <td className={x.occ === "abaixo" ? "text-red-600 dark:text-red-400" : ""}>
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

function detalheOcupacao(d: Decisao) {
  return `Ocupação ${d.occ ? OCC_TXT[d.occ] : "—"}${d.gapPp != null ? ` (${d.gapPp > 0 ? "+" : ""}${d.gapPp.toFixed(0)} p.p.)` : ""}. Tolerância: ±5 p.p. ou ±1 carro. Frota ${d.frota}, ${d.vagos} livres. Ritmo 14 dias: ${d.ritmoAtual ?? "—"} contra ${d.ritmoRef?.toFixed(1) ?? "—"} na referência.`;
}
function detalheHistorico(d: Decisao, cur: string) {
  const f = d.hist.faixa;
  if (!f)
    return "Sem histórico suficiente: nenhuma faixa de diária com pelo menos 5 dias de amostra no mês nem na sazonalidade.";
  const ep = d.hist.rotulo ?? "nesta época";
  const pct = d.tarifa != null ? difFaixaPct(d.tarifa, f) : null;
  const pos =
    pct == null
      ? ""
      : pct === 0
        ? " Sua tarifa de hoje está dentro dessa faixa: o histórico não pede para mexer."
        : ` Sua tarifa de hoje está ${Math.abs(Math.round(pct))}% ${pct > 0 ? "acima" : "abaixo"} dessa faixa.`;
  const fp = d.hist.faixaPaga;
  const fator = d.hist.fator;
  if (fp && fator)
    return `Nos dias de ${ep} de anos anteriores, quando a diária paga ficou entre ${dinheiro(fp.de, cur)} e ${Math.round(fp.ate)}, cada carro faturou mais no dia (${dinheiro(f.revVeic, cur)} por carro, em ${f.datas} dias). Hoje o cliente paga em média ${Math.round(fator * 100)}% da tarifa do site (descontos e canais), então essa faixa equivale a uma tarifa de ${dinheiro(f.de, cur)} a ${Math.round(f.ate)}.${pos} "Dentro" aceita 5% de folga.`;
  return `Nos dias de ${ep} de anos anteriores, quando a diária paga ficou entre ${dinheiro(f.de, cur)} e ${Math.round(f.ate)}, cada carro faturou mais no dia (${dinheiro(f.revVeic, cur)} por carro, em ${f.datas} dias).${pos} Compara a tarifa de tabela de hoje com a diária efetivamente paga no passado; "dentro" aceita 5% de folga.`;
}
function detalheMercado(d: Decisao, cur: string) {
  const m = d.mercado;
  if (d.sinalMerc === "sem-mercado") return "Nenhuma cotação válida de concorrente para esta data.";
  return `Mediana ${m.mediana != null ? dinheiro(m.mediana, cur) : "—"} com ${m.n} concorrente(s); coleta ${m.idadeDias == null ? "—" : m.idadeDias === 0 ? "de hoje" : `há ${m.idadeDias} dia(s)`}. Alinhado = ±5%.`;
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

/**
 * Aplicar no HQ (sugestão ou outro preço): confirmação com cada data (de → para); só muda a tarifa depois do clique em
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
  const itens = livre && fixo == null ? [] : itensParaHq(b, livre ? null : ajuste, inicio, fixo);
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
          fixo ?? r.aplicados[0]!.para,
          [`aplicado no HQ: ${r.aplicados.length} data(s)`, motivo].filter(Boolean).join(" · "),
          tarifaEm,
          original,
          ajuste,
        ).catch(() => undefined);
        toast.success(r.message);
        if (!r.falhas.length) {
          setAberto(false);
          onFeito(tomada);
        }
      } else toast.error(r.message);
    } catch (e) {
      toast.error(`Não foi possível aplicar no HQ: ${(e as Error).message}`);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Popover open={aberto} onOpenChange={(v) => (setAberto(v), v ? setResultado(null) : null)}>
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
              onChange={(e) => (setPreco(e.target.value), setResultado(null))}
            />
            <Input
              placeholder="Motivo (opcional)"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Muda a diária no Rate Calendar do HQ (vale para o site e para novas reservas). Antes de
          mudar, o sistema lê o HQ de novo: data com tarifa diferente da daqui ou mudança acima de
          30% fica de fora.
        </p>
        {itens.length ? (
          <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs tabular-nums">
            {itens.map((x) => {
              const f = resultado?.falhas.find((y) => y.date === x.date);
              const ok = resultado?.aplicados.some((y) => y.date === x.date);
              return (
                <li key={x.date}>
                  {dataCurta(x.date)}: {dinheiro(x.atual, moeda)} → <b>{dinheiro(x.novo, moeda)}</b>
                  {ok ? <span className="text-emerald-600"> ✓</span> : null}
                  {f ? <span className="text-destructive"> ✗ {f.motivo}</span> : null}
                </li>
              );
            })}
          </ul>
        ) : livre ? null : (
          <p className="text-xs text-muted-foreground">Nenhuma data para mudar.</p>
        )}
        {antes ? (
          <p className="text-[11px] text-amber-700 dark:text-amber-300">
            {antes} data{antes === 1 ? "" : "s"} antes de {dataCurta(inicio)} fica
            {antes === 1 ? "" : "m"} de fora: lá a tarifa é da temporada (Seasons) no HQ e mudar
            altera o período inteiro.
          </p>
        ) : null}
        {ajuste && !livre ? (
          <p className="text-[11px] text-indigo-600">Com o ajuste do seu padrão.</p>
        ) : null}
        {resultado ? (
          <p className={`text-xs ${resultado.ok ? "text-emerald-600" : "text-destructive"}`}>
            {resultado.message}
          </p>
        ) : (
          <Button
            size="sm"
            className="w-full"
            disabled={enviando || !itens.length}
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
  const inicioQ = useInicioCalendarioHq();
  const inicio = inicioQ.data ?? null;
  // "Vou aplicar" grava a ponta da sugestão mais próxima da tarifa atual (o movimento mais conservador).
  const aceitoPreco = b.sugMin == null ? null : grupoDe(b.acao) === "baixar" ? b.sugMax : b.sugMin;
  const go = async (t: Tomada, p: number | null, m: string | null) => {
    setEnviando(true);
    try {
      await salvar(b, t, p, m, tarifaEm, original, ajuste);
      onFeito(t);
      toast.success("Decisão registrada (nenhuma tarifa foi alterada).");
    } catch (e) {
      toast.error(`Não foi possível registrar: ${(e as Error).message}`);
    } finally {
      setEnviando(false);
    }
  };
  if (feito)
    return (
      <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
        ✓ {FEITO_TXT[feito]}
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
  const noHq =
    (g === "baixar" || g === "subir") &&
    inicio != null &&
    itensParaHq(b, ajuste, inicio).length > 0;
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
        <p className="text-[11px] text-muted-foreground">{NOTA_REGISTRO}</p>
      </PopoverContent>
    </Popover>
  );
  if (noHq)
    return (
      <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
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
    <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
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
          <p className="text-[11px] text-muted-foreground">{NOTA_REGISTRO}</p>
        </PopoverContent>
      </Popover>
      {naoMexer}
      {soTemporada ? (
        <span className="basis-full text-[11px] text-amber-700 dark:text-amber-300">
          Antes de {dataCurta(inicio)} a tarifa é da temporada no HQ (Seasons): mudar lá altera o
          período inteiro. Aqui só registra a decisão.
        </span>
      ) : null}
      {!ativo ? <span className="text-[11px] text-muted-foreground">em breve</span> : null}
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

function BlocoSinal({
  p,
  detalheTooltip,
  onPorque,
}: {
  p: BlocoPilar;
  detalheTooltip: string;
  /** "Por quê?": abre a aba que sustenta o pilar, já na data × categoria. */
  onPorque?: (() => void) | undefined;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="min-w-0 cursor-help space-y-0.5" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className={`size-2 shrink-0 rounded-full ${COR_BARRA[p.tom]}`} />
            {p.nome}
          </div>
          <div className="text-base font-semibold tabular-nums leading-tight">{p.valor}</div>
          <div className="truncate text-xs text-muted-foreground">{p.conclusao}</div>
          {onPorque ? (
            <button
              type="button"
              className="text-[11px] font-medium text-primary hover:underline"
              title={`Abrir ${ABA_DO_PILAR[p.nome].nome} nesta data e categoria`}
              onClick={(e) => {
                e.stopPropagation();
                onPorque();
              }}
            >
              por quê? →
            </button>
          ) : null}
        </div>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs">
        <p className="font-medium">
          {p.nome}: {ETIQUETA_BLOCO[p.tom].texto}
        </p>
        {p.detalhe ? <p>{p.detalhe}</p> : null}
        <p className="mt-1 text-muted-foreground">{detalheTooltip}</p>
      </TooltipContent>
    </Tooltip>
  );
}

/** Barra lateral do card pela janela de captura (antes a borda inteira, grossa, em todos os cards). */
const JANELA_BARRA: Record<string, string> = {
  agora: "bg-red-500",
  ultima: "bg-amber-500",
  cedo: "bg-sky-500/60",
  tarde: "bg-muted-foreground/30",
};

function Cartao({
  b,
  moeda,
  onOpen,
  ativo,
  tarifaEm,
  feito,
  onFeito,
  minimos,
  repetindo,
  original,
  ajuste,
  leitura,
  promo,
  infoDia,
  onPorque,
}: {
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
  onFeito: (t: Tomada) => void;
  minimos: MinimoLinha[];
  repetindo: Repetindo[];
}) {
  const d = b.itens.reduce((a, x) => (x.lead < a.lead ? x : a));
  const f = frases(b, moeda);
  const av0 = avisos(d);
  const minimo = avisoMinimo(minimos, d.category, d.date, d.lead, d.tarifa);
  // Só nas datas que estão acima do ritmo normal (as mesmas que recebem Subir pelo padrão).
  const rep = repetindo.find(
    (r) =>
      r.category === d.category && r.mes === Number(d.date.slice(5, 7)) && r.datas.includes(d.date),
  );
  const alerta = b.itens.find((x) => x.alertaDentro)?.alertaDentro;
  const extras = [
    ...(alerta ? [alerta] : []),
    ...(rep ? [rep.texto] : []),
    ...(minimo ? [minimo.texto] : []),
  ];
  const av = extras.length ? { ...av0, principais: [...av0.principais, ...extras] } : av0;
  const cab = cabecalho(b);
  const acao = etiquetaAcao(b, moeda);
  const Icone = ICONE[acao.icone];
  const [po, pm, ph] = blocosPilares(b, moeda);
  const borda = b.janela ? JANELA_BORDA[b.janela] : "border-border";
  const totalTxt = `Total do bloco: ${b.carros > 0 ? "+" : ""}${b.carros} carro-dias${b.receitaRisco ? ` · ${dinheiro(b.receitaRisco, moeda)} em risco` : ""}${b.receitaPotencial ? ` · ${dinheiro(b.receitaPotencial, moeda)} potencial` : ""}.`;
  const confTxt = f.confianca.split(":")[0]!;
  const explicacao = explicarConfianca(d);
  const etiqueta = (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm font-medium ${acao.cor}`}
    >
      <Icone className="size-4" />
      {acao.texto}
    </span>
  );
  const grupo = grupoDe(b.acao);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(d)}
      onKeyDown={(e) => e.key === "Enter" && onOpen(d)}
      className="relative cursor-pointer overflow-hidden rounded-xl border border-border bg-card/60 p-4 pl-5 text-sm transition-colors hover:bg-muted/40"
    >
      <span
        className={`absolute inset-y-0 left-0 w-1 ${b.janela ? JANELA_BARRA[b.janela] : "bg-border"}`}
      />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">{cab.titulo}</span>
            <span className="text-xs text-muted-foreground">{cab.sub}</span>
          </div>
          {acao.icone === "canais" || acao.icone === "verificar" ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-help" onClick={(e) => e.stopPropagation()}>
                  {etiqueta}
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs text-xs">
                {acao.icone === "canais" ? DICA_REVISAR : motivoVerificar(b).oQueFazer}
              </TooltipContent>
            </Tooltip>
          ) : (
            etiqueta
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {promo.length ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  className="inline-flex cursor-help items-center gap-1 rounded border border-sky-500/50 px-1.5 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Plane className="size-3" /> promoção aérea · {promo.length}{" "}
                  {promo.length === 1 ? "data" : "datas"}
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs text-xs">
                Passagem para Orlando/Miami em promoção com ida em{" "}
                {promo.map((x) => dataCurta(x)).join(", ")}: espere mais procura nessas datas.
                {grupo === "baixar"
                  ? " Antes de baixar, vale segurar alguns dias e ver se a procura chega."
                  : grupo === "subir"
                    ? " Reforça a subida."
                    : ""}
              </TooltipContent>
            </Tooltip>
          ) : null}
          {b.janela ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  className={`shrink-0 cursor-help rounded border px-1.5 py-0.5 text-[11px] font-medium ${borda}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  {JANELA_TXT[b.janela]}
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs text-xs">{JANELA_DICA[b.janela]}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3 rounded-lg bg-muted/30 p-3">
        <BlocoSinal
          p={po}
          detalheTooltip={`${detalheOcupacao(d)} ${totalTxt}`}
          onPorque={onPorque && (() => onPorque(po.nome, d))}
        />
        <BlocoSinal
          p={pm}
          detalheTooltip={detalheMercado(d, moeda)}
          onPorque={onPorque && (() => onPorque(pm.nome, d))}
        />
        <BlocoSinal
          p={ph}
          detalheTooltip={detalheHistorico(d, moeda)}
          onPorque={onPorque && (() => onPorque(ph.nome, d))}
        />
      </div>
      {leitura || ajuste ? (
        <div className="mt-2 space-y-0.5 text-xs text-indigo-700 dark:text-indigo-300">
          {leitura ? (
            <p className={leitura.tendencia === "ignora" ? "font-medium" : ""}>
              Seu padrão: {leitura.texto}
            </p>
          ) : null}
          {ajuste ? (
            <p>
              {ajuste.texto}
              {sugestaoTxt(original, moeda)
                ? ` Sugestão da regra (a que as outras abas mostram): ${sugestaoTxt(original, moeda)}.`
                : ""}
            </p>
          ) : null}
        </div>
      ) : null}
      {b.captura ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <p
              className="mt-2 w-fit cursor-help text-xs text-muted-foreground"
              onClick={(e) => e.stopPropagation()}
            >
              {contexto(b, moeda)}
            </p>
          </TooltipTrigger>
          <TooltipContent className="text-xs">
            <MiniCurva c={b.captura} lead={b.itens[0]!.lead} />
            <div>
              Curva da categoria ({BASE_TXT[b.captura.base]}, {b.captura.datas} datas encerradas).
            </div>
          </TooltipContent>
        </Tooltip>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">{contexto(b, moeda)}</p>
      )}
      <DiaADia b={b} infoDia={infoDia} onOpen={onOpen} />
      <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-help font-medium" onClick={(e) => e.stopPropagation()}>
                {confTxt}
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs">
              <p className="font-medium">{explicacao.resumo}</p>
              {explicacao.linhas.map((l) => (
                <p key={l}>{l}</p>
              ))}
              <p className="mt-1 text-muted-foreground">
                Confiança mede só se os sinais concordam; problemas de dados aparecem nos avisos em
                âmbar.
              </p>
            </TooltipContent>
          </Tooltip>
          {av.principais.length ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  className="cursor-help text-amber-600 dark:text-amber-400"
                  onClick={(e) => e.stopPropagation()}
                >
                  · ⚠ {av.principais.join(" · ")}
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs text-xs">
                Qualidade dos dados (não muda a confiança).
                {av.permanentes.length ? ` Também: ${av.permanentes.join(", ")}.` : ""}
              </TooltipContent>
            </Tooltip>
          ) : null}
        </div>
        <div className="self-end md:self-auto">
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
        </div>
      </div>
    </div>
  );
}

const DICA_DEMANDA =
  "Reservas da categoria no mês contra as do mesmo mês do ano anterior até a mesma data (aba Demanda & Preço). Não muda a ação, só a confiança.";
const OCC_VIZ: Record<string, string> = {
  abaixo: "text-red-600 dark:text-red-400",
  dentro: "",
  acima: "text-emerald-600 dark:text-emerald-400",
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
  const acao = etiquetaAcao(b, moeda);
  const Icone = ICONE[acao.icone];
  const [po, pm, ph] = blocosPilares(b, moeda);
  const pd = pilarDemanda(d);
  const nv = nivelDe(d);
  const exp = explicarConfianca(d);
  // Sem alerta de equivalência: o pareamento pelo nome já garante a comparação.
  const av = avisos(d).principais.filter((x) => !x.includes("equivalência"));
  return (
    <TooltipProvider>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm font-medium ${acao.cor}`}
          >
            <Icone className="size-4" />
            {acao.texto}
          </span>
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
                  className={`cursor-help rounded border px-1.5 py-0.5 text-[11px] font-medium ${JANELA_BORDA[b.janela]}`}
                >
                  {JANELA_TXT[b.janela]}
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs text-xs">{JANELA_DICA[b.janela]}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">{contexto(b, moeda)}</p>
        {d.acao === "acao-comercial" ? (
          <p className="text-xs text-muted-foreground">{DICA_REVISAR}</p>
        ) : d.acao === "verificar" ? (
          <p className="text-xs text-muted-foreground">{motivoVerificar(b).oQueFazer}</p>
        ) : null}
        <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/30 p-3">
          {[
            { p: po, t: detalheOcupacao(d) },
            { p: pm, t: detalheMercado(d, moeda) },
            { p: ph, t: detalheHistorico(d, moeda) },
            { p: pd, t: DICA_DEMANDA },
          ].map(({ p, t }) => (
            <BlocoSinal
              key={p.nome}
              p={p}
              detalheTooltip={t}
              onPorque={onPorque && (() => onPorque(p.nome, d))}
            />
          ))}
        </div>
        <div className="space-y-0.5 text-xs">
          <p className="font-medium">{exp.resumo}</p>
          {exp.linhas.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
        {av.length ? (
          <p className="text-xs text-amber-600 dark:text-amber-400">⚠ {av.join(" · ")}</p>
        ) : null}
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
                  className="ml-auto text-xs font-medium text-primary hover:underline"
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

const PAGINA = 15;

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
  const [abertos, setAbertos] = useState<Record<string, number>>({});
  const [nHoje, setNHoje] = useState(10);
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
  const hoje = ordenar(decidirHoje(blocosP, blocosP.length)).slice(0, nHoje);
  const fila0 = separarFila(blocosP);
  const fila = {
    ...fila0,
    porGrupo: Object.fromEntries(
      Object.entries(fila0.porGrupo).map(([g, l]) => [g, ordenar(l)]),
    ) as typeof fila0.porGrupo,
  };
  const abre = proximaAbertura(blocos);
  const cartao = (b: Bloco) => (
    <Cartao
      key={b.key}
      b={b}
      original={originais.get(b.key) ?? b}
      ajuste={ajustados.get(b.key)?.ajuste ?? null}
      leitura={perfil ? lerPadrao(perfil, tipoDoBloco(b)) : null}
      moeda={moeda}
      onOpen={onOpen}
      ativo={REGISTRO_DECISOES_ATIVO && !!reg.data}
      tarifaEm={tarifaEm}
      feito={feitos[b.key]}
      onFeito={(t) => {
        setFeitos((f) => ({ ...f, [b.key]: t }));
        void recarregarPadrao();
      }}
      minimos={minimos}
      repetindo={repetindo}
      promo={b.itens.map((x) => x.date).filter((x) => promoDatas.has(x))}
      infoDia={infoDia}
      onPorque={onPorque}
    />
  );
  const compacta = (b: Bloco) => <LinhaCompacta key={b.key} b={b} onOpen={onOpen} />;
  const grupo = (
    key: string,
    titulo: React.ReactNode,
    lista: Bloco[],
    render: (b: Bloco) => React.ReactNode,
    tom = "",
    pagina = PAGINA,
  ) => {
    if (!lista.length) return null;
    const lim = abertos[key] ?? 0;
    return (
      <section key={key} className="space-y-3 border-t border-border pt-3">
        <button
          type="button"
          className={`flex w-full items-center gap-1 text-left text-sm font-semibold ${tom}`}
          onClick={() => setAbertos((a) => ({ ...a, [key]: lim ? 0 : pagina }))}
        >
          <span>{lim ? "▾" : "▸"}</span>
          {titulo} <span className="font-normal text-muted-foreground">({lista.length})</span>
        </button>
        {lim ? <div className="space-y-3">{lista.slice(0, lim).map(render)}</div> : null}
        {lim && lista.length > lim ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setAbertos((a) => ({ ...a, [key]: lim + pagina }))}
          >
            Mostrar mais {Math.min(pagina, lista.length - lim)} de {lista.length - lim}
          </Button>
        ) : null}
      </section>
    );
  };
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
            <h2 className="text-lg font-semibold">Fila de decisões</h2>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info
                  className="size-4 cursor-help text-muted-foreground"
                  aria-label="Sobre a fila"
                />
              </TooltipTrigger>
              <TooltipContent className="max-w-md space-y-1.5 text-xs">
                <p>
                  Borda vermelha = janela Agora; âmbar = Última chance. Grupos de ação só com Agora
                  e Última chance; Cedo e Tarde ficam nos grupos de baixo, sem botões.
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
                <span>Filtro: {filtroAtivo}</span>
                <Button size="sm" variant="outline" onClick={onLimparFiltro}>
                  Limpar filtro
                </Button>
              </>
            ) : null}
            <span>{blocos.length} blocos</span>
          </div>
        </div>
        {pad.data && REGISTRO_DECISOES_ATIVO ? (
          <SeuPadrao
            key={JSON.stringify(pad.data.config)}
            perfil={perfil ?? pad.data.perfil}
            inferidos={inferidos.length}
            config={pad.data.config}
            podeSalvar={pad.data.podeSalvar}
          />
        ) : null}
        {blocos.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma data com sinal de ocupação neste recorte.
          </p>
        ) : (
          <>
            <section className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Decidir hoje</h3>
                  <p className="text-xs text-muted-foreground">
                    Na ordem do nível (Crítica antes de Atenção; sinais que se contradizem descem um
                    degrau). No mesmo nível, primeiro a receita por dia que o preço ainda mexe nos
                    próximos 14 dias, pelo perfil de compra de cada categoria
                  </p>
                </div>
                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                  Mostrar
                  <Input
                    type="number"
                    min={1}
                    max={50}
                    value={nHoje}
                    onChange={(e) =>
                      setNHoje(Math.max(1, Math.min(50, Number(e.target.value) || 10)))
                    }
                    className="h-7 w-16"
                  />
                </label>
              </div>
              {hoje.length ? (
                hoje.map(cartao)
              ) : (
                <p className="rounded border border-dashed border-border p-3 text-sm text-muted-foreground">
                  Nada na janela de ação agora.
                  {abre ? ` A próxima janela abre em ${dataCurta(abre)}.` : ""}
                </p>
              )}
            </section>
            {GRUPOS.map((g) => grupo(g, GRUPO_TXT[g], fila.porGrupo[g], cartao, GRUPO_TOM[g]))}
            {grupo(
              "cedo",
              <>
                Ainda cedo
                {abre ? (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    · primeira janela abre em {dataCurta(abre)}
                  </span>
                ) : null}
              </>,
              fila.cedo,
              compacta,
              "",
              40,
            )}
            {grupo("passou", "Janela passou", fila.passou, compacta, "text-muted-foreground", 40)}
          </>
        )}
      </Card>
    </TooltipProvider>
  );
}
