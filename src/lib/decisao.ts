/**
 * Decisão de preço da aba Prioridades: cruza ocupação (Gestão de Ocupação), histórico de preço (Faixa de preço) e mercado
 * (Competitividade). Só funções puras; os sinais brutos vêm dos cálculos dessas abas (sinalOcupacao/quadranteDia,
 * pontosEpoca/faixasPreco, marketOf/positionOf/equivalenceAlert). Nada aqui altera tarifa.
 */
import { positionOf, equivalenceAlert } from "./competitiveness-view";
import { BASE_TXT, JANELA_TXT, type CapturaDecisao, type Janela } from "./captura-categoria";
import {
  analisarNoRitmo,
  FATOR_PAGO_PADRAO,
  tarifaSubir,
  textoMeta,
  textoNoRitmo,
  textoSubir,
  type MetaFaturamento,
  type NoRitmo,
} from "./meta-faturamento";
import { faixasPreco, type PontoEpoca, type SinalOcupacao, type SinalRitmo } from "./preco-analise";

/** Versão da regra gravada com cada decisão (mude ao alterar a tabela de ações ou os parâmetros padrão). */
export const RULE_VERSION = "2026-12-30.3"; // 12-30.3: ano com frota menor que um terço da de hoje não serve de melhor ano nem de previsão; sem nenhum ano comparável, Verificar dados. 12-30.2: nossa tarifa passa a ser a diária do próprio dia no HQ (era a média de 7 diárias da cotação do site). 12-30.1: Subir além do degrau só com pelo menos 1 carro inteiro faltando (menor conta entre % da frota e nº de carros do ano parecido) e sem passar de 30% acima do mercado confiável; degraus de 10% e 15% pedem 2 e 3 carros a mais. 12-12.4: uma quantidade só de carros por entrar (a do previsto, ano mais parecido) também no dinheiro em jogo; a média das datas encerradas só diz quando; desconto e limite calculados pelo grupo de dias seguidos que pedem baixar. 12-12.3: ocupação no ritmo com faturamento previsto abaixo da meta → Subir até 8% rumo à diária do melhor ano, só quando a falta vem da diária (mesma quantidade de carros, sem mercado nem histórico pedindo baixar). 12-12.2: o desconto não passa do ponto em que a meta ainda é possível (vendendo todos os carros livres); sem desconto que caiba, Revisar canais. 12-12.1: fila e nível pelo dinheiro em jogo nos próximos 14 dias (distância da meta, limitada aos carros que ainda dá para vender); Subir conta só o aumento; ações e preços sugeridos iguais. 12-11.7: meta de faturamento (passar o melhor ano por veículo) com previsão pela curva mais parecida; ocupação à frente → Subir 8/10/15%; atrás mas faturamento no alvo → Manter. 12-11.6: faixa histórica convertida para a tarifa do site (pago ≈ 85–90% da tarifa), atraso forte com nós abaixo do mercado fica em Revisar canais, confiança baixa reduz a urgência, "Decidir hoje" na ordem do nível. 12-11.5: sem cascata (5 dias), piso de preço, carros mínimos nos degraus, % inteiro por bloco, regras editáveis. 12-11.4: mudança mínima 5% (era US$ 5). 12-11.3: degraus 8/10/15% pelo atraso, pickup reforça, subir 15% a 30 p.p. acima, época por categoria, mínimo US$ 5, firmeza do subir pela captura. 12-11.2: 30 p.p.+ abaixo → Baixar pelo menos 15% (Revisar canais também). 12-11.1: 15 p.p.+ abaixo do esperado solta as travas "já esgotou cedo" e "época que lota". 12-10.3: mercado com preferDirect (site direto antes do comparador), igual à Competitividade

export type DecisaoConfig = {
  /** Mercado "alinhado": ± % contra a mediana. */
  mercadoPct: number;
  /** Ocupação dentro da esperada mas pendendo para baixo: a partir deste % acima da mediana do mercado, o preço não passa em branco. */
  mercadoMuitoPct: number;
  /** Histórico "dentro": faixa ótima ampliada em ± % nas bordas. */
  histMargemPct: number;
  /** Faixa de diária (US$) e mínimo de datas para a faixa ótima (iguais aos padrões da aba Faixa de preço). */
  histLargura: number;
  histMinDatas: number;
  /** Passo máximo por vez (% da tarifa atual) e firmeza por antecedência. */
  passoMaxPct: number;
  firmezaLonge: number;
  firmezaMedia: number;
  firmezaPerto: number;
  leadLonge: number;
  leadPerto: number;
  /** "Baixar pouco": até este %. */
  baixarPoucoPct: number;
  /** Mudança mínima (US$) para Subir/Baixar; abaixo disso a decisão vira Manter. */
  minMudanca: number;
  /** Mudança mínima (% da tarifa) para Subir/Baixar; abaixo disso vira Manter (substitui o mínimo em US$). */
  minMudancaPct?: number;
  /** Qualidade dos dados: abaixo disso a confiança é baixa. */
  minConcorrentes: number;
  idadeMaxDias: number;
  frotaMin: number;
  /** Com 1 ou 2 concorrentes, diferença (±%) a partir da qual pedimos para conferir a equivalência da oferta. */
  difPoucosPct: number;
  /** Urgência: antecedência e carros em jogo. */
  /** Dinheiro em jogo (US$ nos próximos 14 dias, já com o peso da confiança) a partir do qual é Crítica / Atenção normal. */
  jogoAlto: number;
  jogoMedio: number;
  /** Pickup da categoria no mês vs ano anterior (aba Demanda & Preço): "acima"/"abaixo" a partir de ± esta fração. */
  pickupTol: number;
  /** Travas do passado ("já esgotou cedo", "época que lota") soltam a partir deste atraso (p.p.). */
  travaAtrasoPp?: number;
  /** Degraus do Baixar: atraso (p.p.), carros mínimos e piso (%). */
  baixarMedioPp?: number;
  baixarMedioPct?: number;
  baixarMedioCarros?: number;
  baixarFortePp?: number;
  baixarFortePct?: number;
  baixarForteCarros?: number;
  /** Subir forte: folga (p.p.), carros mínimos e piso (%). */
  subirFortePp?: number;
  subirFortePct?: number;
  subirForteCarros?: number;
  /** Pickup da categoria nesta fração do ano anterior ou menos: Baixar sobe um degrau. */
  pickupMuitoAtras?: number;
  /** Preço mínimo (US$) por categoria: Baixar nunca passa dele. */
  pisos?: Record<string, number>;
};

export const DECISAO_PADRAO: DecisaoConfig = {
  mercadoPct: 5,
  mercadoMuitoPct: 30,
  histMargemPct: 5,
  histLargura: 5,
  histMinDatas: 5,
  passoMaxPct: 10,
  firmezaLonge: 0.5,
  firmezaMedia: 0.75,
  firmezaPerto: 1,
  leadLonge: 60,
  leadPerto: 15,
  baixarPoucoPct: 8,
  minMudanca: 5,
  minMudancaPct: 5,
  minConcorrentes: 3,
  idadeMaxDias: 3,
  frotaMin: 30,
  difPoucosPct: 20,
  jogoAlto: 150,
  jogoMedio: 30,
  pickupTol: 0.1,
  travaAtrasoPp: 15,
  baixarMedioPp: 15,
  baixarMedioPct: 10,
  baixarMedioCarros: 2,
  baixarFortePp: 30,
  baixarFortePct: 15,
  baixarForteCarros: 3,
  subirFortePp: 30,
  subirFortePct: 15,
  subirForteCarros: 3,
  pickupMuitoAtras: 0.6,
  pisos: {},
};

/** Configuração completa: o que vier gravado (aba Regras) sobre o padrão do código. */
export const regrasDe = (cfg: Partial<DecisaoConfig> | null | undefined): Required<DecisaoConfig> =>
  ({ ...DECISAO_PADRAO, ...(cfg ?? {}) }) as Required<DecisaoConfig>;

export type Nivel = "alta" | "media" | "baixa";
export const NIVEL_TXT: Record<Nivel, string> = { alta: "Alta", media: "Média", baixa: "Baixa" };
const NIVEIS: Nivel[] = ["baixa", "media", "alta"];
export const baixarNivel = (n: Nivel, vezes = 1): Nivel =>
  NIVEIS[Math.max(0, NIVEIS.indexOf(n) - vezes)]!;
export const maiorNivel = (...ns: Nivel[]): Nivel =>
  NIVEIS[Math.max(...ns.map((n) => NIVEIS.indexOf(n)))]!;
export const menorNivel = (...ns: Nivel[]): Nivel =>
  NIVEIS[Math.min(...ns.map((n) => NIVEIS.indexOf(n)))]!;

/* ───────────────────────── sinais ───────────────────────── */

export type SinalOcc = "abaixo" | "dentro" | "acima";
export const sinalOcc = (s: SinalOcupacao): SinalOcc => (s === "no-ritmo" ? "dentro" : s);

export type SinalHist = "acima" | "dentro" | "abaixo" | "sem-historico";
export type SinalMerc = "acima" | "alinhado" | "abaixo" | "sem-mercado";

export type FaixaOtima = { de: number; ate: number; datas: number; revVeic: number };
export type HistEscolha = {
  faixa: FaixaOtima | null;
  fonte: "mes" | "sazonalidade" | null;
  /** Época usada na frase ("janeiro", "sazonalidade Alta"). */
  rotulo?: string | undefined;
  /**
   * Diária paga ÷ tarifa do site da categoria (datas futuras já vendidas). A faixa histórica é de diária PAGA; `faixa` já vem
   * dividida por este fator (na mesma base da tarifa) e `faixaPaga` guarda a original, a que a aba Faixa de preço mostra.
   */
  fator?: number | undefined;
  faixaPaga?: FaixaOtima | undefined;
};

/** Faixa ótima (maior fat./veículo médio, com amostra mínima): primeiro no mês da retirada; senão, na sazonalidade. */
export function faixaOtima(
  pontosMes: PontoEpoca[],
  pontosSaz: PontoEpoca[],
  cfg: DecisaoConfig = DECISAO_PADRAO,
): HistEscolha {
  const pick = (pts: PontoEpoca[]): FaixaOtima | null => {
    const f = faixasPreco(pts, { largura: cfg.histLargura, minDatas: cfg.histMinDatas }).find(
      (x) => x.destaque,
    );
    return f ? { de: f.de, ate: f.ate, datas: f.datas, revVeic: f.revVeicMedio } : null;
  };
  const mes = pick(pontosMes);
  if (mes) return { faixa: mes, fonte: "mes" };
  const saz = pick(pontosSaz);
  if (saz) return { faixa: saz, fonte: "sazonalidade" };
  return { faixa: null, fonte: null };
}

/** Faixa "dentro" do histórico: da borda inferior −margem% à superior +margem%. */
export const faixaDentro = (
  f: { de: number; ate: number },
  cfg: DecisaoConfig = DECISAO_PADRAO,
) => ({
  de: f.de * (1 - cfg.histMargemPct / 100),
  ate: f.ate * (1 + cfg.histMargemPct / 100),
});

export function sinalHistorico(
  tarifa: number | null,
  faixa: { de: number; ate: number } | null,
  cfg: DecisaoConfig = DECISAO_PADRAO,
): SinalHist {
  if (tarifa == null || !faixa) return "sem-historico";
  const d = faixaDentro(faixa, cfg);
  return tarifa > d.ate ? "acima" : tarifa < d.de ? "abaixo" : "dentro";
}

/** Nossa tarifa contra a mediana (pct positivo = nós mais caros); ± mercadoPct = alinhado. */
export function sinalMercado(pct: number | null, cfg: DecisaoConfig = DECISAO_PADRAO): SinalMerc {
  return (
    positionOf(pct, { close: cfg.mercadoPct, significant: Math.max(cfg.mercadoPct, 10) }) ??
    "sem-mercado"
  );
}

export type MercadoQualidade = { n: number; idadeDias: number | null; pct: number | null };
/** Motivos de dados fracos no mercado (cada um torna a confiança baixa). */
export function problemasMercado(
  m: MercadoQualidade,
  cfg: DecisaoConfig = DECISAO_PADRAO,
): string[] {
  const out: string[] = [];
  if (m.n < cfg.minConcorrentes) out.push(`só ${m.n} concorrente${m.n === 1 ? "" : "s"}`);
  if (equivalenceAlert(m.pct, m.n)) out.push("alerta de equivalência no mercado");
  if (m.idadeDias != null && m.idadeDias > cfg.idadeMaxDias)
    out.push(`coleta de mercado de ${m.idadeDias} dias atrás`);
  return out;
}

/* ───────────────────────── regra de ação ───────────────────────── */

export type Acao =
  | "baixar"
  | "baixar-mediana"
  | "baixar-pouco"
  | "acao-comercial"
  | "manter"
  | "subir"
  | "subir-pouco"
  | "verificar";

export const ACAO_TXT: Record<Acao, string> = {
  baixar: "Baixar",
  "baixar-mediana": "Baixar até a mediana",
  "baixar-pouco": "Baixar pouco (até 8%)",
  "acao-comercial": "Revisar canais e demanda",
  manter: "Manter",
  subir: "Subir",
  "subir-pouco": "Subir pouco",
  verificar: "Verificar dados",
};

export const DICA_REVISAR =
  "A ocupação está baixa, mas o preço já está igual ou abaixo do mercado e do nosso melhor histórico. Baixar mais tende a só perder receita. Verifique se o carro está visível e disponível nos canais (site, agências, parceiros), se há restrição travando a venda e se vale uma campanha.";

export type GrupoAcao = "baixar" | "subir" | "acao-comercial" | "verificar" | "manter";
export const GRUPOS: GrupoAcao[] = ["baixar", "subir", "acao-comercial", "verificar", "manter"];
export const GRUPO_TXT: Record<GrupoAcao, string> = {
  baixar: "Baixar",
  subir: "Subir",
  "acao-comercial": "Revisar canais e demanda",
  verificar: "Verificar dados",
  manter: "Manter",
};
export const grupoDe = (a: Acao): GrupoAcao =>
  a.startsWith("baixar") ? "baixar" : a.startsWith("subir") ? "subir" : (a as GrupoAcao);

export type Regra = { acao: Acao; forca: Nivel; umPilar: boolean };

/**
 * Tabela de ações. Sem mercado e sem histórico = Verificar dados (ocupação fora da esperada). Com só um dos dois, o que falta entra
 * como neutro (mercado alinhado / histórico dentro) e `umPilar` reduz a confiança. `forca` = teto de confiança da própria regra.
 */
export function regraAcao(o: SinalOcc, m: SinalMerc, h: SinalHist): Regra {
  if (o === "dentro") return { acao: "manter", forca: "alta", umPilar: false };
  const semM = m === "sem-mercado";
  const semH = h === "sem-historico";
  if (semM && semH) return { acao: "verificar", forca: "baixa", umPilar: false };
  const mm = semM ? "alinhado" : m;
  const hh = semH ? "dentro" : h;
  const umPilar = semM || semH;
  const r = (acao: Acao, forca: Nivel): Regra => ({ acao, forca, umPilar });
  if (o === "abaixo") {
    if (mm === "acima") {
      if (hh === "acima") return r("baixar", "alta");
      if (hh === "dentro") return r("baixar-mediana", "media");
      return r("baixar-pouco", "baixa");
    }
    if (mm === "alinhado")
      return hh === "acima" ? r("baixar-pouco", "media") : r("acao-comercial", "alta");
    return hh === "acima" ? r("acao-comercial", "baixa") : r("acao-comercial", "alta");
  }
  // acima da esperada
  if (mm === "acima") return r("manter", "alta");
  if (mm === "abaixo") return hh === "abaixo" ? r("subir", "alta") : r("subir-pouco", "media");
  return hh === "acima" ? r("manter", "alta") : r("subir-pouco", "media");
}

/** Ações em que ritmo recente igual/acima da referência reduz confiança e urgência (ainda está vendendo). */
const SENSIVEL_RITMO = (a: Acao) => grupoDe(a) === "baixar" || a === "acao-comercial";
export const ritmoSegura = (a: Acao, ritmo: SinalRitmo | null) =>
  SENSIVEL_RITMO(a) && (ritmo === "igual" || ritmo === "acima");

/* ───────────────────────── pickup da categoria (4º pilar) ───────────────────────── */

/** Reservas da categoria no mês já feitas hoje vs as do mesmo mês do ano anterior até a mesma data (aba Demanda & Preço). */
export type PickupCategoria = { razao: number; otb: number; otbAnoAnterior: number };
export type SinalPickup = "acima" | "dentro" | "abaixo";

export function sinalPickup(
  p: PickupCategoria | null | undefined,
  cfg: DecisaoConfig = DECISAO_PADRAO,
): SinalPickup | null {
  if (!p || !Number.isFinite(p.razao)) return null;
  const tol = cfg.pickupTol ?? DECISAO_PADRAO.pickupTol; // configurações gravadas antes do 4º pilar
  if (p.razao >= 1 + tol) return "acima";
  if (p.razao <= 1 - tol) return "abaixo";
  return "dentro";
}

/** O pickup sustenta ou contradiz a ação? Baixar/revisar canais com a categoria vendendo acima do ano anterior contradiz; Subir com ela atrás também. */
export function evidenciaPickup(acao: Acao, s: SinalPickup | null): Evidencia {
  if (s == null || s === "dentro") return "neutro";
  const g = grupoDe(acao);
  if (g === "baixar" || g === "acao-comercial") return s === "acima" ? "contra" : "favor";
  if (g === "subir") return s === "acima" ? "favor" : "contra";
  return "neutro";
}

export const pickupTxt = (p: PickupCategoria) =>
  `${p.otb} reservas no mês vs ${p.otbAnoAnterior} na mesma data do ano anterior (${p.razao >= 1 ? "+" : ""}${Math.round((p.razao - 1) * 100)}%)`;

/* ───────────────────────── confiança ───────────────────────── */

export type Confianca = { nivel: Nivel; motivos: string[] };

const PILAR_TXT = {
  ocupacao: "a ocupação",
  mercado: "o mercado",
  historico: "o histórico",
} as const;

/**
 * Confiança = concordância dos sinais com a ação: alta quando os três sustentam; baixa quando algum contradiz; média quando algum é
 * neutro ou falta. Qualidade dos dados não entra aqui (vai para `avisos`). Verificar dados = baixa.
 */
export function confianca(d: Pick<Decisao, "acao" | "occ" | "sinalHist" | "sinalMerc">): Confianca {
  if (d.acao === "verificar")
    return { nivel: "baixa", motivos: ["faltam sinais de preço para decidir"] };
  const ev = evidencias(d);
  const falta = {
    ocupacao: d.occ == null,
    mercado: d.sinalMerc === "sem-mercado",
    historico: d.sinalHist === "sem-historico",
  };
  const pilares = ["ocupacao", "mercado", "historico"] as const;
  const contra = pilares.filter((p) => ev[p] === "contra");
  if (contra.length)
    return { nivel: "baixa", motivos: contra.map((p) => `${PILAR_TXT[p]} contradiz`) };
  const neutros = pilares.filter((p) => ev[p] !== "favor");
  if (neutros.length)
    return {
      nivel: "media",
      motivos: neutros.map((p) =>
        falta[p]
          ? p === "mercado"
            ? "sem mercado"
            : p === "historico"
              ? "sem histórico"
              : "sem ocupação"
          : `${PILAR_TXT[p]} é neutro`,
      ),
    };
  return { nivel: "alta", motivos: [] };
}

export type Avisos = { principais: string[]; permanentes: string[] };
/** Qualidade dos dados: avisos que mudam de data a data (linha âmbar) e os permanentes (só no tooltip). */
export function avisos(
  d: Pick<Decisao, "sinalMerc" | "mercado" | "hist" | "evento" | "frota" | "sinalHist"> &
    Partial<Pick<Decisao, "tarifaIdadeDias">>,
  cfg: DecisaoConfig = DECISAO_PADRAO,
): Avisos {
  const principais: string[] = [];
  const permanentes: string[] = [];
  const m = d.mercado;
  if (d.sinalMerc !== "sem-mercado") {
    if (m.idadeDias != null && m.idadeDias > cfg.idadeMaxDias)
      principais.push(`coleta de mercado há ${m.idadeDias} dias`);
    if (equivalenceAlert(m.pct, m.n)) principais.push("alerta de equivalência");
    if (m.n < cfg.minConcorrentes) permanentes.push(`só ${m.n} concorrente${m.n === 1 ? "" : "s"}`);
  }
  if (d.sinalHist !== "sem-historico" && d.hist.fonte === "sazonalidade")
    principais.push("histórico só pela sazonalidade");
  if (d.evento) principais.push("data de evento");
  if (d.tarifaIdadeDias != null && d.tarifaIdadeDias > cfg.idadeMaxDias)
    principais.push(`nossa tarifa lida há ${d.tarifaIdadeDias} dias: confira antes de aplicar o %`);
  if (d.frota < cfg.frotaMin) permanentes.push("frota pequena");
  return { principais, permanentes };
}

export const TEXTO_MUDANCA_PEQUENA = "mudança sugerida pequena demais";
export const TEXTO_PADRAO_NAO_BAIXAR = "este mês já esgotou cedo em anos anteriores: não baixar";
export const TEXTO_PADRAO_SUBIR =
  "este mês está repetindo o padrão de esgotar cedo: no passado, os últimos clientes pagaram mais";

/** Lição da aba Dinheiro na mesa aplicada à decisão (só meses que esgotaram cedo em 2+ anos). */
/** Quinzena do ano em que a frota inteira costuma lotar (aba Demanda & Preço, ocupação por quinzena). */
export type EpocaLota = { rotulo: string; ocupacao: number; diasLotados: number; dias: number };
/** A partir desta ocupação média da quinzena (anos anteriores) a época conta como "lota". */
export const EPOCA_LOTA_MIN = 0.9;
/** Data tantos p.p. abaixo do esperado: as travas do passado ("já esgotou cedo", "época que lota") não seguram Baixar. */
export const TRAVA_ATRASO_PP = 15; // padrão; a regra em vigor está em DecisaoConfig.travaAtrasoPp
/**
 * Degraus do Baixar pelo atraso da data: até 15 p.p. abaixo, passo de até 8% (rumo ao mercado/histórico); de 15 a 30 p.p., pelo
 * menos 10%; 30 p.p. ou mais, pelo menos 15% (mesmo já abaixo do mercado: Revisar canais vira Baixar).
 */
export const BAIXAR_MEDIO_PP = TRAVA_ATRASO_PP;
export const BAIXAR_MEDIO_PCT = 10;
export const BAIXAR_FORTE_PP = 30;
export const BAIXAR_FORTE_PCT = 15;
/** Ocupação 30 p.p.+ acima do esperado: Subir pelo menos 15%, exceto se já estamos muito acima do mercado. */
export const SUBIR_FORTE_PP = 30;
export const SUBIR_FORTE_PCT = 15;
/** Subir com a ocupação à frente do melhor ano: 8% até 15 p.p., 10% de 15 a 30 p.p., 15% (subirFortePct) a partir de 30 p.p. */
export const SUBIR_PASSO_PCT = 8;
export const SUBIR_MEDIO_PP = 15;
export const SUBIR_MEDIO_PCT = 10;
/** Carros a mais para o degrau do meio: em frota pequena, 1 carro já passa de 15 p.p. */
export const SUBIR_MEDIO_CARROS = 2;
/** Pickup da categoria no mês nesta fração do ano anterior ou menos: reforça o Baixar (sobe um degrau). */
export const PICKUP_MUITO_ATRAS = 0.6;
/** Piso do Baixar (%) pelo atraso e pelo pickup; null = sem piso (vale o passo normal rumo ao alvo). */
export function pisoBaixar(
  gapPp: number | null,
  pickupRazao: number | null,
  gapCarros: number | null = null,
  cfg0: Partial<DecisaoConfig> = DECISAO_PADRAO,
): number | null {
  const c = regrasDe(cfg0);
  const degraus = [0, c.baixarPoucoPct, c.baixarMedioPct, c.baixarFortePct];
  // Os p.p. só valem com carros de verdade: numa frota pequena, 30 p.p. pode ser um carro só.
  const carros = gapCarros == null ? Infinity : -gapCarros;
  let i =
    gapPp == null
      ? 0
      : gapPp <= -c.baixarFortePp && carros >= c.baixarForteCarros
        ? 3
        : gapPp <= -c.baixarMedioPp && carros >= c.baixarMedioCarros
          ? 2
          : 0;
  if (pickupRazao != null && pickupRazao <= c.pickupMuitoAtras) i = Math.min(3, Math.max(1, i + 1));
  return i ? degraus[i]! : null;
}
export const textoBaixarForte = (
  gapPp: number,
  pct: number,
  pickup: PickupCategoria | null,
  cfg0: Partial<DecisaoConfig> = DECISAO_PADRAO,
) =>
  `${Math.abs(Math.round(gapPp))} p.p. abaixo do esperado${pickup && pickup.razao <= regrasDe(cfg0).pickupMuitoAtras ? ` e a categoria ${Math.round((1 - pickup.razao) * 100)}% atrás do ano anterior no mês` : ""}: baixar pelo menos ${pct}%, um passo pequeno não muda a venda`;
export const textoAbaixoMercado = (gapPp: number, mercadoPct: number) =>
  `${Math.round(Math.abs(gapPp))} p.p. abaixo do esperado, mas já estamos ${Math.abs(Math.round(mercadoPct))}% abaixo do mercado: o preço não parece ser o problema, baixar mais tende a só perder receita`;
export const textoSubirForte = (gapPp: number, pct = SUBIR_FORTE_PCT) =>
  `${Math.round(gapPp)} p.p. acima do esperado: subir pelo menos ${pct}%, um passo pequeno deixa dinheiro na mesa`;
export const textoAguardando = (pct: number, em: string | null) =>
  `${pct < 0 ? "baixamos" : "subimos"} ${Math.abs(Math.round(pct))}%${em ? ` em ${em.slice(8, 10)}/${em.slice(5, 7)}` : " há poucos dias"}: aguardando a reação das reservas antes de mexer de novo`;
export const textoPiso = (piso: number, fonte: string) =>
  `parou no piso de US$ ${Math.round(piso)} (${fonte})`;
export const textoLimite = (pedido: number, pct: number, ano: string, dias = 1) =>
  `a regra pediria ${pedido}%, mas o desconto para em ${pct}%: com mais que isso, nem vendendo todos os carros livres${dias > 1 ? ` dos ${dias} dias` : ""} bate ${ano}`;
export const textoSemDesconto = (ano: string) =>
  `com qualquer desconto, nem vendendo todos os carros livres bate ${ano}; no preço de hoje ainda dá`;
export const textoTravaLiberada = (gapPp: number, motivo: string) =>
  `${motivo}, mas hoje está ${Math.abs(Math.round(gapPp))} p.p. abaixo do esperado: a trava de não baixar foi liberada`;
export const epocaTxt = (x: EpocaLota) =>
  `${x.rotulo} costuma lotar nesta categoria (${Math.round(x.ocupacao * 100)}% de ocupação, ${x.diasLotados} de ${x.dias} dias com a frota cheia nos anos anteriores)`;

export type PadraoMesa = { tipo: "repetindo"; subirPct: number } | { tipo: "nao-baixar" };

export const TEXTO_FROTA_PEQUENA =
  "nos anos anteriores a frota desta categoria era menor que um terço da de hoje: a comparação não vale; decidir pelo mercado";
export const TEXTO_SEM_HISTORICO =
  "sem venda desta categoria nesta época nos anos anteriores: não há meta para comparar; decidir pelo mercado";
export const TEXTO_VERIFICAR_EQUIV =
  "a recomendação depende de uma cotação possivelmente não equivalente; confira antes de decidir";

/* ───────────────────────── preço sugerido ───────────────────────── */

export const firmeza = (lead: number, cfg: DecisaoConfig = DECISAO_PADRAO) =>
  lead >= cfg.leadLonge
    ? cfg.firmezaLonge
    : lead >= cfg.leadPerto
      ? cfg.firmezaMedia
      : cfg.firmezaPerto;

export type Intervalo = { de: number; ate: number };
export type PrecoEntrada = {
  tarifa: number | null;
  acao: Acao;
  lead: number;
  mediana: number | null;
  faixa: { de: number; ate: number } | null;
  /** Confiança de cada pilar (para escolher sem interseção). */
  confMercado: Nivel;
  confHist: Nivel;
  /** Fração das reservas que ainda falta entrar (curva de captura da categoria); null usa a antecedência. */
  falta?: number | null;
};

/**
 * Firmeza do Subir: contínua pela curva de captura (falta muito entrar → metade do passo; quase tudo dentro → passo cheio), sem o
 * degrau de D-60/D-15. Sem curva, a antecedência.
 */
export const firmezaSubir = (
  lead: number,
  falta: number | null | undefined,
  cfg = DECISAO_PADRAO,
) =>
  falta == null
    ? firmeza(lead, cfg)
    : Math.min(
        1,
        Math.max(cfg.firmezaLonge, cfg.firmezaLonge + (1 - cfg.firmezaLonge) * (1 - falta)),
      );
export type PrecoSugerido = {
  min: number;
  max: number;
  alvo: Intervalo;
  /** Ponto de chegada (centro do alvo, ou a mediana em "Baixar até a mediana"). */
  centro: number;
  passoPct: number;
};

/** Alvo = (mediana ± mercadoPct) ∩ (faixa ótima ampliada); sem interseção, o pilar de maior confiança (empate: mercado). */
export function alvoPreco(
  mediana: number | null,
  faixa: { de: number; ate: number } | null,
  confMercado: Nivel,
  confHist: Nivel,
  cfg: DecisaoConfig = DECISAO_PADRAO,
): Intervalo | null {
  const M =
    mediana != null
      ? { de: mediana * (1 - cfg.mercadoPct / 100), ate: mediana * (1 + cfg.mercadoPct / 100) }
      : null;
  const H = faixa ? faixaDentro(faixa, cfg) : null;
  if (M && H) {
    const de = Math.max(M.de, H.de);
    const ate = Math.min(M.ate, H.ate);
    if (de <= ate) return { de, ate };
    return NIVEIS.indexOf(confHist) > NIVEIS.indexOf(confMercado) ? H : M;
  }
  return M ?? H;
}

/**
 * Faixa sugerida: a tarifa movida até a borda mais próxima e até a mais distante do alvo, cada movimento limitado ao passo
 * (passoMax × firmeza da antecedência; "Baixar até 5%" nunca passa de 5%). Só no sentido da ação; null quando não há o que mover
 * ou a ação não tem preço (Manter, Ação comercial, Verificar dados).
 */
export function precoSugerido(
  e: PrecoEntrada,
  cfg: DecisaoConfig = DECISAO_PADRAO,
): PrecoSugerido | null {
  const g = grupoDe(e.acao);
  if ((g !== "baixar" && g !== "subir") || e.tarifa == null || !(e.tarifa > 0)) return null;
  let alvo = alvoPreco(e.mediana, e.faixa, e.confMercado, e.confHist, cfg);
  if (!alvo) return null;
  if (e.acao === "baixar-mediana" && e.mediana != null)
    alvo = { de: Math.min(alvo.de, e.mediana), ate: Math.min(alvo.ate, e.mediana) };
  const t = e.tarifa;
  // Ponto de chegada: centro do alvo; "Baixar até a mediana" = a mediana; "Baixar até 5%" = tarifa − 5%.
  const lado = (c: number) => (g === "baixar" ? t - c : c - t);
  let centro =
    e.acao === "baixar-mediana" && e.mediana != null
      ? e.mediana
      : e.acao === "baixar-pouco"
        ? t * (1 - cfg.baixarPoucoPct / 100)
        : (alvo.de + alvo.ate) / 2;
  if (lado(centro) <= 0) {
    // Sem interseção, o pilar escolhido pode apontar ao contrário da ação: usa o outro, se ele aponta no sentido certo.
    const M =
      e.mediana != null
        ? {
            de: e.mediana * (1 - cfg.mercadoPct / 100),
            ate: e.mediana * (1 + cfg.mercadoPct / 100),
          }
        : null;
    const H = e.faixa ? faixaDentro(e.faixa, cfg) : null;
    const alt = [M, H]
      .filter((x): x is Intervalo => x != null)
      .map((x) => (x.de + x.ate) / 2)
      .find((c) => lado(c) > 0);
    if (alt == null) return null;
    centro = alt;
  }
  // Só no sentido da ação: o que ficaria do outro lado da tarifa sai.
  if (g === "baixar") alvo = { de: Math.min(alvo.de, t), ate: Math.min(alvo.ate, t) };
  else alvo = { de: Math.max(alvo.de, t), ate: Math.max(alvo.ate, t) };
  // Baixar: passo cheio (data abaixo do esperado não espera); "Baixar pouco" até baixarPoucoPct. Subir: firmeza pela captura.
  const passoPct =
    g === "baixar"
      ? e.acao === "baixar-pouco"
        ? cfg.baixarPoucoPct
        : cfg.passoMaxPct
      : cfg.passoMaxPct * firmezaSubir(e.lead, e.falta, cfg);
  const passo = (t * passoPct) / 100;
  const mover = (x: number) => t + Math.max(-passo, Math.min(passo, x - t));
  const b = Math.round(mover(centro));
  if (b === Math.round(t)) return null;
  // Um número só: até onde mover agora, em direção ao centro do alvo, limitado ao passo (min = max).
  return { min: b, max: b, alvo, centro, passoPct };
}

/* ───────────────────────── dinheiro em jogo ───────────────────────── */

/** Peso da confiança na ordem da fila: sinais que se contradizem valem metade. */
export const PESO_CONFIANCA: Record<Nivel, number> = { alta: 1, media: 0.8, baixa: 0.5 };

export type JogoEntrada = {
  acao: Acao;
  tarifa: number | null;
  sugerido: Pick<PrecoSugerido, "min"> | null;
  frota: number;
  vagos: number;
  gapCarros: number | null;
  meta?: MetaFaturamento | null | undefined;
  captura?: Pick<CapturaDecisao, "falta" | "prox14"> | null | undefined;
};

/** Carros que ainda dá para vender na data: o que costuma entrar até a retirada, sem passar dos carros livres. */
export const carrosPorVir = (e: Pick<JogoEntrada, "frota" | "vagos" | "captura" | "meta">) =>
  Math.min(Math.max(0, e.vagos), (e.meta?.entra ?? e.captura?.falta ?? 1) * e.frota);

/**
 * Dinheiro em jogo numa data (US$): quanto da distância até a meta ainda dá para buscar, e quanto disso se decide nos próximos 14
 * dias. Dinheiro com dinheiro, a mesma régua da decisão (passar o melhor ano em faturamento por veículo):
 *  - Baixar/Revisar canais: o que falta para a meta na frota toda, limitado ao que os carros que ainda dá para vender pagariam;
 *  - Subir: só o AUMENTO nos carros que ainda dá para vender (a tarifa inteira entraria de qualquer jeito);
 *  - vezes a parte das reservas restantes que costuma entrar nos próximos 14 dias: o que se perde deixando para depois.
 * Sem meta (evento sem base), usa os carros abaixo do esperado × diária paga.
 */
export function dinheiroEmJogo(e: JogoEntrada): number {
  if (!COM_ACAO(e.acao) || e.tarifa == null) return 0;
  const fator = e.meta ? e.meta.diariaPaga / e.tarifa : FATOR_PAGO_PADRAO;
  const previstos = carrosPorVir(e);
  // Baixar e Revisar canais buscam venda ALÉM do previsto: pelo menos um carro livre, mesmo quando nada mais costuma entrar.
  const porVir =
    grupoDe(e.acao) === "subir" ? previstos : Math.max(previstos, Math.min(1, e.vagos));
  const total =
    grupoDe(e.acao) === "subir"
      ? porVir * Math.max(0, (e.sugerido?.min ?? e.tarifa) - e.tarifa) * fator
      : Math.min(
          e.meta
            ? Math.max(0, e.meta.revMeta - e.meta.revPrevista) * e.frota
            : Math.max(0, -(e.gapCarros ?? 0)) * e.tarifa * fator,
          porVir * e.tarifa * fator,
        );
  const c = e.captura;
  const prazo = !c ? 1 : c.falta > 0 ? Math.min(1, c.prox14 / c.falta) : 0;
  return total * prazo;
}

/** Faturamento por carro por dia se TODOS os carros livres forem vendidos com a tarifa `t` (o teto do que a data ainda pode render). */
export const tetoVendendoTudo = (
  e: { frota: number; vagos: number; tarifa: number; meta: MetaFaturamento },
  t: number,
) => e.meta.revJa + (e.vagos / e.frota) * t * (e.meta.diariaPaga / e.tarifa);

/**
 * Maior desconto (um dos degraus da regra) com que a meta ainda é possível vendendo todos os carros livres. Só limita quando o
 * próprio desconto tira a meta do alcance: null = o pedido cabe, ou a meta já não dá nem no preço de hoje (o desconto só diminui a
 * diferença, como antes). 0 = nenhum degrau cabe.
 */
export function limiteDesconto(
  e: { frota: number; vagos: number; tarifa: number; meta: MetaFaturamento },
  pedidoTarifa: number,
  cfg: DecisaoConfig = DECISAO_PADRAO,
): number | null {
  const bate = (t: number) => tetoVendendoTudo(e, t) >= e.meta.revMeta;
  if (e.frota <= 0 || e.vagos <= 0 || bate(pedidoTarifa) || !bate(e.tarifa)) return null;
  const R = regrasDe(cfg);
  const pedido = (1 - pedidoTarifa / e.tarifa) * 100;
  const degraus = [R.baixarFortePct, R.baixarMedioPct, R.baixarPoucoPct, R.minMudancaPct]
    .filter((p) => p >= R.minMudancaPct && p < pedido)
    .sort((a, b) => b - a);
  return degraus.find((p) => bate(Math.round(e.tarifa * (1 - p / 100)))) ?? 0;
}

/** Um desconto só para dias seguidos: o % do grupo, o que a regra pediria sem o limite e os dias que entraram na conta. */
export type GrupoDesconto = {
  /** % final; 0 = nenhum desconto cabe (Revisar canais). */
  pct: number;
  pedido: number;
  limitado: boolean;
  de: string;
  ate: string;
  dias: number;
};

/** Quase esgotado (1 carro livre ou até 10% da frota): tem pouco a ganhar e muito a perder com desconto, fica fora do grupo. */
export const quaseEsgotado = (e: { frota: number; vagos: number }) =>
  e.vagos <= Math.max(1, e.frota * 0.1);

/** Dois dias seguidos podem dividir o mesmo desconto? Os dois pedem baixar, têm meta, e nenhum é diferente (feriado, esgotando). */
export const mesmoGrupo = (a: Decisao, b: Decisao) => {
  const ok = (d: Decisao) =>
    grupoDe(d.acao) === "baixar" &&
    !!d.meta &&
    !!d.sugerido &&
    d.tarifa != null &&
    !quaseEsgotado(d);
  return ok(a) && ok(b) && a.category === b.category && a.evento === b.evento;
};

/**
 * Desconto do grupo. Pedido = média do que cada dia pediria, pesada pelos carros livres. Limite = a soma: com esse desconto em todos
 * os dias e todos os carros livres vendidos, o grupo ainda bate a soma das metas? Senão, o maior degrau com que dá (ver limiteDesconto).
 * `ds` são as decisões ANTES do limite (entrada com `semLimite`).
 */
export function descontoDoGrupo(
  ds: Decisao[],
  cfg: DecisaoConfig = DECISAO_PADRAO,
): GrupoDesconto | null {
  const xs = ds.filter((d) => d.meta && d.sugerido && d.tarifa);
  const livres = xs.reduce((s, d) => s + d.vagos, 0);
  if (!xs.length || livres <= 0) return null;
  const R = regrasDe(cfg);
  const pedido = Math.round(
    xs.reduce((s, d) => s + d.vagos * (1 - d.sugerido!.min / d.tarifa!) * 100, 0) / livres,
  );
  const meta = xs.reduce((s, d) => s + d.meta!.revMeta * d.frota, 0);
  const bate = (p: number) =>
    xs.reduce(
      (s, d) =>
        s +
        d.frota *
          tetoVendendoTudo(
            { frota: d.frota, vagos: d.vagos, tarifa: d.tarifa!, meta: d.meta! },
            p ? Math.round(d.tarifa! * (1 - p / 100)) : d.tarifa!,
          ),
      0,
    ) >= meta;
  let pct = pedido;
  if (!bate(pedido) && bate(0))
    pct =
      [R.baixarFortePct, R.baixarMedioPct, R.baixarPoucoPct, R.minMudancaPct]
        .filter((p) => p >= R.minMudancaPct && p < pedido)
        .sort((a, b) => b - a)
        .find(bate) ?? 0;
  return {
    pct,
    pedido,
    limitado: pct !== pedido,
    de: xs[0]!.date,
    ate: xs[xs.length - 1]!.date,
    dias: xs.length,
  };
}

/** Nível pelo dinheiro em jogo (já com o peso da confiança): o mesmo número que ordena a fila. */
export const nivelDoJogo = (v: number, cfg: DecisaoConfig = DECISAO_PADRAO): Nivel =>
  v >= (cfg.jogoAlto ?? DECISAO_PADRAO.jogoAlto)
    ? "alta"
    : v >= (cfg.jogoMedio ?? DECISAO_PADRAO.jogoMedio)
      ? "media"
      : "baixa";

/** Ordem da fila: urgência, antecedência (mais perto primeiro), carros em jogo e receita em jogo. */
export const porUrgencia = (
  a: { urgencia: Nivel; lead: number; carros: number; receita: number },
  b: { urgencia: Nivel; lead: number; carros: number; receita: number },
) =>
  NIVEIS.indexOf(b.urgencia) - NIVEIS.indexOf(a.urgencia) ||
  a.lead - b.lead ||
  Math.abs(b.carros) - Math.abs(a.carros) ||
  b.receita - a.receita;

/* ───────────────────────── decisão por data × categoria e blocos ───────────────────────── */

export type DecisaoEntrada = {
  date: string;
  category: string;
  lead: number;
  frota: number;
  vagos: number;
  tarifa: number | null;
  occ: SinalOcc | null;
  gapPp: number | null;
  gapCarros: number | null;
  ritmo: SinalRitmo | null;
  ritmoAtual: number | null;
  ritmoRef: number | null;
  /** Ano de referência do ritmo (ex.: "2025"). */
  ritmoAno?: string | null;
  hist: HistEscolha;
  evento: boolean;
  mercado: MercadoQualidade & { mediana: number | null };
  /** Perfil de captura da categoria na antecedência atual; null sem curva com amostra. */
  captura?: CapturaDecisao | null;
  /** Lição da aba Dinheiro na mesa para esta categoria × mês (só quando o mês esgotou cedo em 2+ anos). */
  padrao?: PadraoMesa | null;
  /** Pickup da categoria no mês vs ano anterior (aba Demanda & Preço); null sem base suficiente. */
  pickupCat?: PickupCategoria | null;
  /** Quinzena da data, quando a frota costuma lotar nela (ocupação média ≥ EPOCA_LOTA_MIN); null fora disso. */
  epoca?: EpocaLota | null;
  /** Datas vizinhas (±N dias, mesma categoria) com o MESMO sinal de ocupação da decisão; null com menos de 2 vizinhas com sinal. */
  viz?: VizDecisao | null;
  /** Nossa tarifa mudou 5%+ nos últimos dias (% e quando): segura outra mudança no mesmo sentido. */
  mudancaRecente?: { pct: number; em: string | null } | null;
  /** Nenhum ano anterior com frota comparável (ver REF_FROTA_MIN). */
  frotaPequena?: boolean;
  /** Há quantos dias a nossa tarifa foi lida. */
  tarifaIdadeDias?: number | null;
  /** Piso de preço da data (o maior entre o da categoria e o mínimo histórico da época). */
  pisoPreco?: { valor: number; fonte: string } | null;
  /** Os anos anteriores não faturaram nada nesta época (categoria nova ou parada): sem meta, a ocupação esperada não vale. */
  semHistorico?: boolean;
  /** Meta de faturamento da data (passar o melhor ano) e a previsão pela curva mais parecida; null sem base (evento, sem tarifa). */
  meta?: MetaFaturamento | null;
  /** Primeira passada do grupo: decide sem o limite do desconto (ver descontoDoGrupo). */
  semLimite?: boolean;
  /** Desconto já calculado para os dias seguidos: vale no lugar do desconto e do limite desta data sozinha. */
  grupo?: GrupoDesconto | null;
};

/** Vizinhança de uma data: o sinal de ocupação (mesma régua da ação) das datas ao redor e se a janela toda está abaixo. */
export type VizDecisao = {
  raio: number;
  /** Vizinhas com sinal e quantas estão abaixo do esperado. */
  n: number;
  abaixo: number;
  /** Janela ruim: fração das vizinhas abaixo ≥ a configurada. */
  ruim: boolean;
  datas: { date: string; occ: SinalOcc | null; gapPp: number | null }[];
};

export const textoIsolado = (v: Pick<VizDecisao, "abaixo" | "n" | "raio">) =>
  `dia isolado: só ${v.abaixo} de ${v.n} datas vizinhas (±${v.raio} dias) abaixo do esperado; acompanhar, sem mexer no preço por um dia só`;

export type Decisao = DecisaoEntrada & {
  sinalHist: SinalHist;
  sinalMerc: SinalMerc;
  regra: Regra;
  acao: Acao;
  confianca: Confianca;
  /** Texto quando a ação virou Verificar dados pela exceção de equivalência. */
  verificarMotivo: string | null;
  /** Texto quando Subir/Baixar virou Manter porque a mudança sugerida era pequena demais. */
  manterMotivo: string | null;
  /** Texto quando a ação veio da lição do passado (mês repetindo o padrão de esgotar cedo). */
  padraoMotivo: string | null;
  /** Texto quando a época que lota mudou a ação (Baixar → Manter, ou Manter → Subir pouco). */
  epocaMotivo?: string | null;
  /** 30 p.p.+ abaixo do esperado: Baixar forte (mesmo já abaixo do mercado). */
  forteMotivo?: string | null;
  /** Baixar parou no piso de preço. */
  pisoMotivo?: string | null;
  /** O desconto foi limitado (ou virou Revisar canais) para a meta continuar possível. */
  limiteMotivo?: string | null;
  /** Menor desconto que o atraso pede (degrau da regra, %), antes do limite e do piso. */
  degrauPct?: number | null;
  /** Meta de faturamento: previsão até a data contra o faturamento por veículo do melhor ano. */
  metaMotivo?: string | null;
  /** No ritmo do melhor ano, mas com o faturamento previsto abaixo dele: por que sobe, ou por que não. */
  noRitmo?: (NoRitmo & { texto: string }) | null;
  /** Mudança recente no mesmo sentido: Manter até ela agir. */
  aguardandoMotivo?: string | null;
  /** 15 p.p.+ abaixo: a trava "já esgotou cedo"/"época que lota" foi liberada. */
  travaLiberada?: string | null;
  /** Ocupação dentro da esperada mas pendendo para baixo e muito acima do mercado (vira Baixar pouco ou Manter com alerta). */
  alertaDentro?: string | null;
  /** Abaixo do esperado sozinha (as vizinhas não): Baixar/Revisar canais virou Manter. */
  isolado: boolean;
  /** Pickup da categoria no mês (4º pilar): sinal e se sustenta ou contradiz a ação. */
  sinalPickup: SinalPickup | null;
  evPickup: Evidencia;
  sugerido: PrecoSugerido | null;
  carros: number;
  /** Baixar/Ação comercial: carro-dias abaixo da esperada × tarifa atual. */
  receitaRisco: number;
  /** Subir: carro-dias acima da esperada × (tarifa sugerida mais conservadora − tarifa atual). */
  receitaPotencial: number;
  /** Risco + potencial (desempate da fila). */
  receita: number;
  /** Dinheiro em jogo nos próximos 14 dias (US$, ver dinheiroEmJogo) e o mesmo com o peso da confiança (ordem da fila). */
  emJogo: number;
  prioridade: number;
  urgencia: Nivel;
};

/** Ações que contam nos totais (carro-dias em jogo). */
export const COM_ACAO = (a: Acao) => {
  const g = grupoDe(a);
  return g === "baixar" || g === "subir" || g === "acao-comercial";
};

/** Nível de uma data = o quão urgente é a ação dela (o mesmo número na fila, no dia a dia e no detalhe). */
export type NivelDecisao = "critica" | "atencao" | "monitorar" | "ok" | "sem-dados";
export const NIVEL_DECISAO_TXT: Record<NivelDecisao, string> = {
  critica: "Crítica",
  atencao: "Atenção",
  monitorar: "Monitorar",
  ok: "Nada a fazer",
  "sem-dados": "Sem dados",
};
export const NIVEL_DECISAO_DICA: Record<NivelDecisao, string> = {
  critica:
    "Ação de preço ou de canais com muito dinheiro em jogo nos próximos 14 dias: longe da meta, carros livres e reservas entrando agora.",
  atencao: "Ação de preço ou de canais para decidir agora, com menos dinheiro em jogo.",
  monitorar:
    "Sem ação agora: ainda cedo para agir, janela de captura já passou, dados para conferir, ou ocupação abaixo que não pede mexer no preço (dia isolado, mês que esgota cedo, época que lota).",
  ok: "Ocupação no esperado e preço coerente: nada a fazer.",
  "sem-dados": "Sem benchmark de ocupação para esta data: nenhuma decisão.",
};
/** Ação com muito dinheiro em jogo (urgência alta) = Crítica; outra ação = Atenção (ainda cedo ou janela passada = Monitorar); Verificar e Manter com sinal fraco = Monitorar. */
export function nivelDe(d: Decisao | null | undefined): NivelDecisao {
  if (!d) return "sem-dados";
  if (COM_ACAO(d.acao)) {
    // Ainda cedo ou janela passada: a fila também não pede decidir agora (vão para as listas compactas).
    if (d.captura?.janela === "cedo" || d.captura?.janela === "tarde") return "monitorar";
    return d.urgencia === "alta" ? "critica" : "atencao";
  }
  if (d.acao === "verificar") return "monitorar";
  return d.isolado || d.occ === "abaixo" || d.alertaDentro ? "monitorar" : "ok";
}

/** Receita em risco e potencial de uma data (ver Decisao). */
export function receitas(
  acao: Acao,
  gapCarros: number,
  tarifa: number | null,
  sugerido: Pick<PrecoSugerido, "min" | "max"> | null,
): { risco: number; potencial: number } {
  const g = grupoDe(acao);
  const t = tarifa ?? 0;
  if (g === "baixar" || g === "acao-comercial")
    return { risco: Math.max(0, -gapCarros) * t, potencial: 0 };
  if (g === "subir" && sugerido && tarifa != null)
    return { risco: 0, potencial: Math.max(0, gapCarros) * Math.max(0, sugerido.min - tarifa) };
  return { risco: 0, potencial: 0 };
}

/** Decisão de uma data × categoria. Sem sinal de ocupação, null (fica fora da fila). */
export function decidir(e: DecisaoEntrada, cfg: DecisaoConfig = DECISAO_PADRAO): Decisao | null {
  if (e.occ == null) return null;
  const sinalHist = sinalHistorico(e.tarifa, e.hist.faixa, cfg);
  const sinalMerc = e.tarifa == null ? "sem-mercado" : sinalMercado(e.mercado.pct, cfg);
  let regra = regraAcao(e.occ, sinalMerc, sinalHist);
  // Dentro da esperada, mas pendendo para baixo (carros a menos) e muito acima do mercado: com o histórico também acima,
  // Baixar pouco (rumo ao topo da faixa histórica); com o histórico sustentando o preço, Manter com alerta.
  let alertaDentro: string | null = null;
  if (
    e.occ === "dentro" &&
    (e.gapCarros ?? 0) < 0 &&
    sinalMerc === "acima" &&
    e.mercado.pct != null &&
    e.mercado.pct >= cfg.mercadoMuitoPct &&
    !problemasMercado(e.mercado, cfg).length
  ) {
    alertaDentro = `${Math.round(e.mercado.pct)}% acima do mercado com ocupação pendendo para baixo (${e.gapCarros} carro-dias)`;
    if (sinalHist === "acima") regra = { acao: "baixar-pouco", forca: "media", umPilar: false };
  }
  // Exceção: Baixar/Subir sustentado só pelo mercado (o histórico não sustenta) com alerta de equivalência → Verificar dados.
  let verificarMotivo: string | null = null;
  const gr = grupoDe(regra.acao);
  if (gr === "baixar" || gr === "subir") {
    const ev = evidencias({ acao: regra.acao, occ: e.occ, sinalHist, sinalMerc });
    if (
      ev.mercado === "favor" &&
      ev.historico !== "favor" &&
      equivalenceAlert(e.mercado.pct, e.mercado.n)
    ) {
      regra = { acao: "verificar", forca: "baixa", umPilar: regra.umPilar };
      verificarMotivo = TEXTO_VERIFICAR_EQUIV;
    }
  }
  // Só há anos com frota muito menor (1 carro com 1 reserva é "100%"): nem o ritmo nem a meta servem de base.
  if (e.frotaPequena && e.vagos > 0) {
    verificarMotivo = TEXTO_FROTA_PEQUENA;
    regra = { acao: "verificar", forca: "baixa", umPilar: regra.umPilar };
  }
  // Sem faturamento nos anos anteriores (categoria nova ou parada nesta época): o "esperado" é zero e qualquer venda parece
  // "acima". Sem meta não há base para Subir/Baixar: Verificar, decidindo pelo mercado.
  if (e.semHistorico && !e.meta && e.tarifa != null) {
    const g0 = grupoDe(regra.acao);
    if (g0 === "subir" || g0 === "baixar" || regra.acao === "acao-comercial") {
      verificarMotivo = TEXTO_SEM_HISTORICO;
      regra = { acao: "verificar", forca: "baixa", umPilar: regra.umPilar };
    }
  }

  const confMercado: Nivel =
    sinalMerc === "sem-mercado"
      ? "baixa"
      : problemasMercado(e.mercado, cfg).length
        ? "baixa"
        : "alta";
  const confHist: Nivel =
    sinalHist === "sem-historico"
      ? "baixa"
      : e.hist.fonte === "mes" && !e.evento
        ? "alta"
        : "media";
  let sugerido = precoSugerido(
    {
      tarifa: e.tarifa,
      acao: regra.acao,
      lead: e.lead,
      mediana: e.mercado.mediana,
      faixa: e.hist.faixa,
      confMercado,
      confHist,
      falta: e.captura?.falta ?? null,
    },
    cfg,
  );
  // Lição do passado (aba Dinheiro na mesa): as duas abas não podem se contradizer.
  let manterMotivo: string | null = null;
  let padraoMotivo: string | null = null;
  // Muito atrás do esperado: o passado não segura o preço (vale para "já esgotou cedo" e "época que lota").
  const R = regrasDe(cfg);
  const atrasado = e.gapPp != null && e.gapPp <= -R.travaAtrasoPp;
  let travaLiberada: string | null = null;
  // Meta de faturamento (passar o faturamento por veículo do melhor ano), o quadro de 4 casos:
  //  ocupação à frente do melhor ano → Subir (faturando acima ou não: a demanda aguenta preço maior);
  //  ocupação atrás, mas o faturamento previsto passa ou fica no alvo → Manter (o preço compensa);
  //  ocupação atrás e o faturamento previsto não chega → segue a regra do Baixar (travas, degraus, piso);
  //  ocupação no ritmo e o faturamento previsto não chega → Subir um pouco, se a falta vem da diária (ver analisarNoRitmo).
  let metaMotivo: string | null = null;
  let subirPelaMeta = false;
  let noRitmo: Decisao["noRitmo"] = null;
  if (e.meta && e.tarifa != null && !verificarMotivo) {
    metaMotivo = textoMeta(e.meta);
    if (e.occ === "acima" && e.vagos <= 0) {
      // Já esgotada: não há carro para vender, subir não muda nada.
      regra = { acao: "manter", forca: "media", umPilar: regra.umPilar };
      sugerido = null;
      manterMotivo = "data esgotada: sem carro livre, subir o preço não muda nada";
      subirPelaMeta = true; // a meta já decidiu: nenhuma regra de subir (forte, padrão) volta a subir
    } else if (e.occ === "acima") {
      subirPelaMeta = true;
      const aMais = e.gapCarros ?? Infinity;
      const pct =
        e.gapPp != null && e.gapPp >= R.subirFortePp && aMais >= R.subirForteCarros
          ? R.subirFortePct
          : e.gapPp != null && e.gapPp >= SUBIR_MEDIO_PP && aMais >= SUBIR_MEDIO_CARROS
            ? SUBIR_MEDIO_PCT
            : SUBIR_PASSO_PCT;
      const mediana =
        sinalMerc !== "sem-mercado" && !problemasMercado(e.mercado, cfg).length
          ? e.mercado.mediana
          : null;
      const ts = tarifaSubir(
        e.meta,
        e.tarifa,
        pct,
        mediana,
        mediana != null ? mediana * (1 + cfg.mercadoMuitoPct / 100) : null,
      );
      const v = ts.valor;
      regra = { acao: "subir", forca: "media", umPilar: regra.umPilar };
      sugerido = { min: v, max: v, alvo: { de: v, ate: v }, centro: v, passoPct: ts.pct };
      metaMotivo = `${textoSubir(e.meta, e.tarifa, ts)}. ${metaMotivo}`;
    } else if (e.occ === "abaixo" && e.meta.sinal !== "abaixo") {
      regra = { acao: "manter", forca: "media", umPilar: regra.umPilar };
      sugerido = null;
      manterMotivo = `abaixo do esperado em ocupação, mas o preço compensa. ${metaMotivo}`;
    } else if (e.occ === "dentro" && regra.acao === "manter") {
      const r = analisarNoRitmo(e.meta, {
        tarifa: e.tarifa,
        vagos: e.vagos,
        passoPct: SUBIR_PASSO_PCT,
        minPct: cfg.minMudancaPct ?? DECISAO_PADRAO.minMudancaPct!,
        maisCaroQueMercado: sinalMerc === "acima",
        acimaDoHistorico: sinalHist === "acima",
      });
      if (r) noRitmo = { ...r, texto: textoNoRitmo(e.meta, r) };
      if (r?.caso === "subir") {
        // Dólar cheio para baixo: não passa do passo nem da diária do melhor ano.
        const v = Math.floor(e.tarifa * (1 + r.pct / 100));
        regra = { acao: "subir-pouco", forca: "media", umPilar: regra.umPilar };
        sugerido = { min: v, max: v, alvo: { de: v, ate: v }, centro: v, passoPct: r.pct };
        metaMotivo = `${noRitmo!.texto}. ${metaMotivo}`;
      }
    }
  }
  const gp = grupoDe(regra.acao);
  if (e.padrao && e.tarifa != null && !verificarMotivo) {
    const t = e.tarifa;
    if (e.padrao.tipo === "repetindo" && subirPelaMeta) {
      // O Subir da meta já decidiu o tamanho (inclui a procura acima da frota); a lição do padrão não muda o valor.
    } else if (e.padrao.tipo === "repetindo") {
      const alvo = Math.round(t * (1 + e.padrao.subirPct / 100));
      if (gp === "subir" || gp === "manter") {
        // Subir pelo menos o % do padrão (nunca menos do que a regra já pedia).
        const v = sugerido && gp === "subir" ? Math.max(sugerido.min, alvo) : alvo;
        regra = {
          acao: gp === "subir" ? regra.acao : "subir",
          forca: "media",
          umPilar: regra.umPilar,
        };
        sugerido = {
          min: v,
          max: v,
          alvo: { de: v, ate: v },
          centro: v,
          passoPct: e.padrao.subirPct,
        };
        padraoMotivo = TEXTO_PADRAO_SUBIR;
      } else if (gp === "baixar" || regra.acao === "acao-comercial") {
        regra = { acao: "manter", forca: "media", umPilar: regra.umPilar };
        sugerido = null;
        manterMotivo = TEXTO_PADRAO_NAO_BAIXAR;
      }
    } else if (gp === "baixar" && atrasado) {
      travaLiberada = textoTravaLiberada(e.gapPp!, "este mês já esgotou cedo em anos anteriores");
    } else if (gp === "baixar") {
      // Mês que já esgotou cedo (no ritmo ou acelerado sem prêmio): não baixar.
      regra = { acao: "manter", forca: "media", umPilar: regra.umPilar };
      sugerido = null;
      manterMotivo =
        e.gapPp != null && e.gapPp < 0
          ? `${Math.round(-e.gapPp)} p.p. abaixo do esperado, mas este mês já esgotou cedo: só baixa a partir de ${R.travaAtrasoPp} p.p.`
          : TEXTO_PADRAO_NAO_BAIXAR;
    }
  }
  // Época que lota (a frota inteira costuma ficar cheia nesta quinzena): não baixar; no esperado, pender para subir pouco.
  let epocaMotivo: string | null = null;
  if (e.epoca && e.epoca.ocupacao >= EPOCA_LOTA_MIN && e.tarifa != null && !verificarMotivo) {
    const ge = grupoDe(regra.acao);
    if (ge === "baixar" && !manterMotivo && atrasado) {
      travaLiberada ??= textoTravaLiberada(e.gapPp!, epocaTxt(e.epoca));
    } else if (ge === "baixar" && !manterMotivo) {
      regra = { acao: "manter", forca: "media", umPilar: regra.umPilar };
      sugerido = null;
      epocaMotivo = `${epocaTxt(e.epoca)}: não baixar, a ocupação ainda tende a subir`;
      manterMotivo = epocaMotivo;
    } else if (
      regra.acao === "manter" &&
      !manterMotivo &&
      !padraoMotivo &&
      e.occ === "dentro" &&
      (e.gapCarros ?? 0) >= 0 &&
      sinalMerc !== "acima" &&
      sinalHist !== "acima"
    ) {
      const s2 = precoSugerido(
        {
          tarifa: e.tarifa,
          acao: "subir-pouco",
          lead: e.lead,
          mediana: e.mercado.mediana,
          faixa: e.hist.faixa,
          confMercado,
          confHist,
          falta: e.captura?.falta ?? null,
        },
        cfg,
      );
      if (s2 && Math.abs(s2.min - e.tarifa) >= cfg.minMudanca) {
        regra = { acao: "subir-pouco", forca: "media", umPilar: regra.umPilar };
        sugerido = s2;
        epocaMotivo = `${epocaTxt(e.epoca)} e a ocupação está no esperado: dá para subir um pouco`;
      }
    }
  }
  // Vizinhança: data abaixo do esperado sozinha (as vizinhas no esperado ou acima) não pede Baixar nem Revisar canais.
  let isolado = false;
  const gi = grupoDe(regra.acao);
  if (e.occ === "abaixo" && e.viz && !e.viz.ruim && (gi === "baixar" || gi === "acao-comercial")) {
    regra = { acao: "manter", forca: "media", umPilar: regra.umPilar };
    sugerido = null;
    manterMotivo = textoIsolado(e.viz);
    padraoMotivo = null;
    epocaMotivo = null;
    isolado = true;
  }
  // Degraus do atraso: 15 p.p.+ abaixo (ou pickup da categoria muito atrás) dá piso ao Baixar, e Revisar canais vira Baixar;
  // 30 p.p.+ acima dá piso ao Subir. Dia isolado e Verificar dados ficam como estão.
  let forteMotivo: string | null = null;
  let abaixoMercadoMotivo: string | null = null;
  const gf = grupoDe(regra.acao);
  // Já mais baratos que o mercado (dado confiável): o atraso não vem do preço. Baixar mais só perde receita; fica Revisar canais.
  const jaAbaixoMercado =
    sinalMerc === "abaixo" && e.mercado.pct != null && !problemasMercado(e.mercado, cfg).length;
  const piso =
    e.occ === "abaixo"
      ? pisoBaixar(e.gapPp, e.pickupCat?.razao ?? null, e.gapCarros ?? null, cfg)
      : null;
  if (
    piso != null &&
    e.gapPp != null &&
    e.tarifa != null &&
    !verificarMotivo &&
    !isolado &&
    !jaAbaixoMercado &&
    (gf === "baixar" || regra.acao === "acao-comercial")
  ) {
    const v = Math.round(e.tarifa * (1 - piso / 100));
    const min = sugerido && gf === "baixar" ? Math.min(sugerido.min, v) : v;
    const pct = Math.round((1 - min / e.tarifa) * 100);
    regra = { acao: "baixar", forca: "media", umPilar: regra.umPilar };
    sugerido = { min, max: min, alvo: { de: min, ate: min }, centro: min, passoPct: pct };
    forteMotivo = textoBaixarForte(e.gapPp, piso, e.pickupCat ?? null, cfg);
  } else if (
    piso != null &&
    e.gapPp != null &&
    jaAbaixoMercado &&
    !verificarMotivo &&
    !isolado &&
    regra.acao === "acao-comercial"
  ) {
    abaixoMercadoMotivo = textoAbaixoMercado(e.gapPp, e.mercado.pct!);
  }
  const gs = grupoDe(regra.acao);
  if (
    !subirPelaMeta &&
    e.occ === "acima" &&
    e.gapPp != null &&
    e.gapPp >= R.subirFortePp &&
    (e.gapCarros ?? Infinity) >= R.subirForteCarros &&
    e.tarifa != null &&
    !verificarMotivo &&
    !(sinalMerc === "acima" && (e.mercado.pct ?? 0) >= cfg.mercadoMuitoPct) &&
    (gs === "subir" || gs === "manter")
  ) {
    const v = Math.round(e.tarifa * (1 + R.subirFortePct / 100));
    const min = sugerido && gs === "subir" ? Math.max(sugerido.min, v) : v;
    const pct = Math.round((min / e.tarifa - 1) * 100);
    regra = { acao: "subir", forca: "media", umPilar: regra.umPilar };
    sugerido = { min, max: min, alvo: { de: min, ate: min }, centro: min, passoPct: pct };
    forteMotivo = textoSubirForte(e.gapPp, R.subirFortePct);
    manterMotivo = null;
  }
  // Piso de preço (por categoria, ou o mínimo histórico da época): Baixar para nele; já no piso, Manter.
  let pisoMotivo: string | null = null;
  const gpiso = grupoDe(regra.acao);
  // O mínimo histórico vem dos meses que esgotaram cedo: como a trava, não vale com a data muito atrás.
  const pisoVale = e.pisoPreco && !(atrasado && e.pisoPreco.fonte.includes("histórico"));
  if (gpiso === "baixar" && sugerido && e.tarifa != null && e.pisoPreco && pisoVale) {
    const p = Math.round(e.pisoPreco.valor);
    if (e.tarifa <= p) {
      regra = { acao: "manter", forca: "media", umPilar: regra.umPilar };
      sugerido = null;
      pisoMotivo = `já está no piso de US$ ${p} (${e.pisoPreco.fonte}): não baixar mais`;
      manterMotivo = pisoMotivo;
      forteMotivo = null;
    } else if (sugerido.min < p) {
      sugerido = { ...sugerido, min: p, max: p, alvo: { de: p, ate: p }, centro: p };
      pisoMotivo = textoPiso(p, e.pisoPreco.fonte);
    }
  }
  // Mudança recente no mesmo sentido: dá tempo para ela agir (sem cortes em cascata).
  let aguardandoMotivo: string | null = null;
  const gm = grupoDe(regra.acao);
  if (
    e.mudancaRecente &&
    ((gm === "baixar" && e.mudancaRecente.pct <= -5) ||
      (gm === "subir" && e.mudancaRecente.pct >= 5))
  ) {
    regra = { acao: "manter", forca: "media", umPilar: regra.umPilar };
    sugerido = null;
    aguardandoMotivo = textoAguardando(e.mudancaRecente.pct, e.mudancaRecente.em);
    manterMotivo = aguardandoMotivo;
    forteMotivo = null;
    pisoMotivo = null;
  }
  // Um % inteiro: o valor sai do %, para dias com a mesma regra terem a mesma sugestão (bloco único no HQ).
  if (sugerido && e.tarifa != null && e.tarifa > 0) {
    const pctInt = Math.round((sugerido.min / e.tarifa - 1) * 100);
    const v = Math.round(e.tarifa * (1 + pctInt / 100));
    const vv =
      e.pisoPreco && pisoVale && grupoDe(regra.acao) === "baixar"
        ? Math.max(v, Math.round(e.pisoPreco.valor))
        : v;
    sugerido = { ...sugerido, min: vv, max: vv };
  }
  // Limite do desconto: não baixar além do ponto em que a meta ainda é possível (pedido do comercial em 12/12).
  let limiteMotivo: string | null = null;
  if (
    e.grupo &&
    e.grupo.pct > 0 &&
    grupoDe(regra.acao) === "baixar" &&
    sugerido &&
    e.tarifa != null &&
    e.meta
  ) {
    // Dias seguidos: um desconto só. O piso de preço continua valendo data a data.
    const doPct = Math.round(e.tarifa * (1 - e.grupo.pct / 100));
    const p = e.pisoPreco && pisoVale ? Math.round(e.pisoPreco.valor) : null;
    const v = p != null ? Math.max(doPct, p) : doPct;
    regra = { acao: "baixar", forca: "media", umPilar: regra.umPilar };
    sugerido = { min: v, max: v, alvo: { de: v, ate: v }, centro: v, passoPct: e.grupo.pct };
    pisoMotivo = p != null && p > doPct ? textoPiso(p, e.pisoPreco!.fonte) : null;
    if (e.grupo.limitado)
      limiteMotivo = textoLimite(e.grupo.pedido, e.grupo.pct, e.meta.anoMeta, e.grupo.dias);
  } else if (
    !e.semLimite &&
    grupoDe(regra.acao) === "baixar" &&
    sugerido &&
    e.tarifa != null &&
    e.tarifa > 0 &&
    e.meta &&
    sugerido.min < e.tarifa
  ) {
    const x = { frota: e.frota, vagos: e.vagos, tarifa: e.tarifa, meta: e.meta };
    const lim = e.grupo ? 0 : limiteDesconto(x, sugerido.min, cfg);
    if (lim) {
      const v = Math.round(e.tarifa * (1 - lim / 100));
      limiteMotivo = textoLimite(
        Math.max(piso ?? 0, Math.round((1 - sugerido.min / e.tarifa) * 100)),
        // O % de verdade, depois do arredondamento do preço para dólar cheio: o mesmo que o cartão mostra.
        Math.round((1 - v / e.tarifa) * 100),
        e.meta.anoMeta,
      );
      sugerido = { min: v, max: v, alvo: { de: v, ate: v }, centro: v, passoPct: lim };
      pisoMotivo = null;
    } else if (lim === 0) {
      // Falta venda e o preço não pode ceder: a saída é canal e demanda. No esperado de ocupação, só Manter.
      limiteMotivo = textoSemDesconto(e.meta.anoMeta);
      regra = {
        acao: e.occ === "abaixo" ? "acao-comercial" : "manter",
        forca: "media",
        umPilar: regra.umPilar,
      };
      if (regra.acao === "manter") manterMotivo = limiteMotivo;
      sugerido = null;
      forteMotivo = null;
      pisoMotivo = null;
    }
  }
  // Sem histórico (ver acima): nenhuma regra posterior (época, subir forte, padrão) volta a pedir Subir/Baixar.
  if (e.semHistorico && !e.meta) {
    const gh = grupoDe(regra.acao);
    if (gh === "subir" || gh === "baixar" || regra.acao === "acao-comercial") {
      regra = { acao: "verificar", forca: "baixa", umPilar: regra.umPilar };
      sugerido = null;
      verificarMotivo = TEXTO_SEM_HISTORICO;
      forteMotivo = null;
      padraoMotivo = null;
      epocaMotivo = null;
    }
  }
  // Subir/Baixar sempre com preço: sem preço, ou mudança menor que minMudanca, vira Manter.
  const g2 = grupoDe(regra.acao);
  if (
    (g2 === "baixar" || g2 === "subir") &&
    e.tarifa != null &&
    (!sugerido ||
      (Math.abs(sugerido.min - e.tarifa) / e.tarifa) * 100 <
        (cfg.minMudancaPct ?? DECISAO_PADRAO.minMudancaPct!) - 0.5)
  ) {
    regra = { acao: "manter", forca: "media", umPilar: regra.umPilar };
    sugerido = null;
    manterMotivo = pisoMotivo
      ? `perto do piso de US$ ${Math.round(e.pisoPreco!.valor)} (${e.pisoPreco!.fonte}): o que resta baixar é pequeno demais`
      : TEXTO_MUDANCA_PEQUENA;
    padraoMotivo = null;
    forteMotivo = null;
    pisoMotivo = null;
  }
  let conf: Confianca = verificarMotivo
    ? { nivel: "baixa", motivos: [verificarMotivo] }
    : manterMotivo
      ? { nivel: "media", motivos: [manterMotivo] }
      : padraoMotivo
        ? { nivel: "media", motivos: [padraoMotivo] }
        : epocaMotivo
          ? { nivel: "media", motivos: [epocaMotivo] }
          : confianca({ acao: regra.acao, occ: e.occ, sinalHist, sinalMerc });
  if (forteMotivo) conf = { nivel: conf.nivel, motivos: [...conf.motivos, forteMotivo] };
  if (metaMotivo && !conf.motivos.some((m) => m.includes(metaMotivo!)))
    conf = { nivel: conf.nivel, motivos: [...conf.motivos, metaMotivo] };
  if (abaixoMercadoMotivo && regra.acao === "acao-comercial")
    conf = { nivel: conf.nivel, motivos: [...conf.motivos, abaixoMercadoMotivo] };
  if (pisoMotivo) conf = { nivel: conf.nivel, motivos: [...conf.motivos, pisoMotivo] };
  if (limiteMotivo && !conf.motivos.includes(limiteMotivo))
    conf = { nivel: conf.nivel, motivos: [...conf.motivos, limiteMotivo] };
  if (travaLiberada && grupoDe(regra.acao) === "baixar")
    conf = { nivel: conf.nivel, motivos: [...conf.motivos, travaLiberada] };
  if (alertaDentro)
    conf = {
      nivel: menorNivel(conf.nivel, "media"),
      motivos: [
        ...conf.motivos,
        grupoDe(regra.acao) === "baixar"
          ? `${alertaDentro}; o histórico também está acima`
          : `atenção: ${alertaDentro}`,
      ],
    };
  // 4º pilar: o pickup da categoria no mês não muda a ação, só a confiança (e a urgência de Baixar quando contradiz).
  const sp = sinalPickup(e.pickupCat, cfg);
  const evPickup = verificarMotivo ? "neutro" : evidenciaPickup(regra.acao, sp);
  if (evPickup === "contra" && e.pickupCat)
    conf = {
      nivel: "baixa",
      motivos: [...conf.motivos, `o pickup da categoria contradiz: ${pickupTxt(e.pickupCat)}`],
    };
  else if (evPickup === "favor" && conf.nivel === "media" && !manterMotivo && !padraoMotivo)
    conf = { nivel: "alta", motivos: [] };
  const carros = e.gapCarros ?? 0;
  // Subir com a ocupação no ritmo: não há carros "a mais"; o ganho vem dos que ainda costumam entrar.
  const rc = receitas(
    regra.acao,
    e.occ === "dentro" && grupoDe(regra.acao) === "subir" ? carrosPorVir(e) : carros,
    e.tarifa,
    sugerido,
  );
  const receita = rc.risco + rc.potencial;
  const emJogo = dinheiroEmJogo({ ...e, acao: regra.acao, sugerido });
  const prioridade = emJogo * PESO_CONFIANCA[conf.nivel];
  return {
    ...e,
    sinalHist,
    sinalMerc,
    regra,
    acao: regra.acao,
    confianca: conf,
    verificarMotivo,
    manterMotivo,
    padraoMotivo,
    epocaMotivo,
    forteMotivo,
    metaMotivo,
    noRitmo,
    pisoMotivo,
    limiteMotivo,
    degrauPct: forteMotivo && grupoDe(regra.acao) === "baixar" ? piso : null,
    aguardandoMotivo,
    travaLiberada: grupoDe(regra.acao) === "baixar" ? travaLiberada : null,
    alertaDentro,
    isolado,
    sinalPickup: sp,
    evPickup,
    sugerido,
    carros,
    receitaRisco: rc.risco,
    receitaPotencial: rc.potencial,
    receita,
    emJogo,
    prioridade,
    urgencia: nivelDoJogo(prioridade, cfg),
  };
}

export type Bloco = {
  key: string;
  category: string;
  acao: Acao;
  de: string;
  ate: string;
  itens: Decisao[];
  /** Data mais próxima (a que define antecedência e selos). */
  lead: number;
  /** Gap somado (carro-dias), média por dia e nº de dias. */
  carros: number;
  carrosDia: number;
  dias: number;
  receita: number;
  receitaRisco: number;
  receitaPotencial: number;
  /** Janela e captura do primeiro dia do bloco (blocos não atravessam janelas). */
  janela: Janela | null;
  captura: CapturaDecisao | null;
  /** Dinheiro em jogo nos próximos 14 dias, somado nos dias do bloco, e o mesmo com o peso da confiança (ordem da fila). */
  emJogo: number;
  prioridade: number;
  /** Nível do bloco, pelo dinheiro somado. */
  urgencia: Nivel;
  /** Confiança: a mais baixa e a mais alta entre os dias do bloco. */
  confianca: Nivel;
  confiancaMax: Nivel;
  tarifaMin: number | null;
  tarifaMax: number | null;
  sugMin: number | null;
  sugMax: number | null;
};

const proximoDia = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Agrupa datas consecutivas da mesma categoria com a mesma ação num bloco; ordena pela urgência. */
/** `quebra`: chave extra que separa datas seguidas com a mesma ação (ex.: nível das Prioridades, para um trecho em Atenção não sumir dentro de um bloco maior). */
/** % sugerido inteiro de uma data (null sem sugestão): bloco só junta dias com o mesmo %. */
export const pctDe = (d: Decisao) =>
  // Mesmo grupo, mesmo desconto: o dólar cheio não pode separar o bloco (9% num dia, 10% no outro).
  d.grupo && d.sugerido && !d.pisoMotivo
    ? -d.grupo.pct
    : d.sugerido && d.tarifa
      ? Math.round((d.sugerido.min / d.tarifa - 1) * 100)
      : null;

export function agruparBlocos(ds: Decisao[], quebra?: (d: Decisao) => string): Bloco[] {
  const ord = [...ds].sort((a, b) =>
    a.category < b.category
      ? -1
      : a.category > b.category
        ? 1
        : a.date < b.date
          ? -1
          : a.date > b.date
            ? 1
            : 0,
  );
  const grupos: Decisao[][] = [];
  for (const d of ord) {
    const g = grupos[grupos.length - 1];
    const ult = g?.[g.length - 1];
    if (
      g &&
      ult &&
      ult.category === d.category &&
      ult.acao === d.acao &&
      (ult.captura?.janela ?? null) === (d.captura?.janela ?? null) &&
      (quebra ? quebra(ult) === quebra(d) : true) &&
      pctDe(ult) === pctDe(d) &&
      proximoDia(ult.date) === d.date
    )
      g.push(d);
    else grupos.push([d]);
  }
  const nums = (xs: (number | null | undefined)[]) => xs.filter((x): x is number => x != null);
  const out: Bloco[] = grupos.map((g) => {
    const t = nums(g.map((x) => x.tarifa));
    const sMin = nums(g.map((x) => x.sugerido?.min));
    const sMax = nums(g.map((x) => x.sugerido?.max));
    return {
      key: `${g[0]!.category}|${g[0]!.date}|${g[0]!.acao}`,
      category: g[0]!.category,
      acao: g[0]!.acao,
      de: g[0]!.date,
      ate: g[g.length - 1]!.date,
      itens: g,
      lead: Math.min(...g.map((x) => x.lead)),
      carros: g.reduce((s, x) => s + x.carros, 0),
      janela: g[0]!.captura?.janela ?? null,
      captura: g[0]!.captura ?? null,
      carrosDia: g.reduce((s, x) => s + x.carros, 0) / g.length,
      dias: g.length,
      receita: g.reduce((s, x) => s + x.receita, 0),
      receitaRisco: g.reduce((s, x) => s + x.receitaRisco, 0),
      receitaPotencial: g.reduce((s, x) => s + x.receitaPotencial, 0),
      emJogo: g.reduce((s, x) => s + x.emJogo, 0),
      prioridade: g.reduce((s, x) => s + x.prioridade, 0),
      urgencia: nivelDoJogo(g.reduce((s, x) => s + x.prioridade, 0)),
      confianca: menorNivel(...g.map((x) => x.confianca.nivel)),
      confiancaMax: maiorNivel(...g.map((x) => x.confianca.nivel)),
      tarifaMin: t.length ? Math.min(...t) : null,
      tarifaMax: t.length ? Math.max(...t) : null,
      sugMin: sMin.length ? Math.min(...sMin) : null,
      sugMax: sMax.length ? Math.max(...sMax) : null,
    };
  });
  return out.sort(porUrgencia);
}

export const NA_JANELA = (j: Janela | null) => j === "agora" || j === "ultima";
const GRUPOS_ACAO: GrupoAcao[] = ["baixar", "subir", "acao-comercial"];

export type ResumoDia = {
  porGrupo: Record<GrupoAcao, { blocos: number; datas: number }>;
  /** Decisões com ação (Baixar, Subir, Revisar canais) em Agora/Última chance, por ação, e as que ainda estão cedo. */
  paraDecidir: number;
  paraDecidirPor: Record<"baixar" | "subir" | "acao-comercial", number>;
  aindaCedo: number;
  /** Média de carros/dia abaixo da esperada nas datas com ação e nº dessas datas. */
  carrosAbaixoDia: number;
  datasAbaixo: number;
  carroDias: number;
  /** Só Agora/Última chance. */
  receitaRisco: number;
  receitaPotencial: number;
  /** Incluindo "ainda cedo". */
  receitaRiscoTotal: number;
  receitaPotencialTotal: number;
  /** Alguma sugestão de subida (na janela) parou antes do alvo por causa do passo e da antecedência. */
  potencialLimitado: boolean;
};

export function resumoDia(blocos: Bloco[]): ResumoDia {
  const porGrupo = Object.fromEntries(
    GRUPOS.map((g) => [g, { blocos: 0, datas: 0 }]),
  ) as ResumoDia["porGrupo"];
  const paraDecidirPor = { baixar: 0, subir: 0, "acao-comercial": 0 };
  let paraDecidir = 0;
  let aindaCedo = 0;
  let carroDias = 0;
  let abaixo = 0;
  let datasAbaixo = 0;
  let receitaRisco = 0;
  let receitaPotencial = 0;
  let receitaRiscoTotal = 0;
  let receitaPotencialTotal = 0;
  let potencialLimitado = false;
  for (const b of blocos) {
    const g = grupoDe(b.acao);
    porGrupo[g].blocos++;
    porGrupo[g].datas += b.itens.length;
    if (GRUPOS_ACAO.includes(g)) {
      if (NA_JANELA(b.janela)) {
        paraDecidir++;
        paraDecidirPor[g as keyof typeof paraDecidirPor]++;
      } else if (b.janela === "cedo") aindaCedo++;
      if (NA_JANELA(b.janela))
        for (const x of b.itens) {
          carroDias += Math.abs(x.carros);
          if (x.carros < 0) {
            abaixo += -x.carros;
            datasAbaixo++;
          }
        }
    }
    if (NA_JANELA(b.janela)) {
      if (g === "subir")
        for (const x of b.itens)
          if (x.sugerido && x.sugerido.max < Math.round(x.sugerido.centro))
            potencialLimitado = true;
      receitaRisco += b.receitaRisco;
      receitaPotencial += b.receitaPotencial;
    }
    if (NA_JANELA(b.janela) || b.janela === "cedo") {
      receitaRiscoTotal += b.receitaRisco;
      receitaPotencialTotal += b.receitaPotencial;
    }
  }
  return {
    porGrupo,
    paraDecidir,
    paraDecidirPor,
    aindaCedo,
    carrosAbaixoDia: datasAbaixo ? abaixo / datasAbaixo : 0,
    datasAbaixo,
    carroDias,
    receitaRisco,
    receitaPotencial,
    receitaRiscoTotal,
    receitaPotencialTotal,
    potencialLimitado,
  };
}

/* ───────────────────────── "Decidir hoje" ───────────────────────── */

/**
 * Ordem única da fila: o dinheiro em jogo do bloco (soma dos dias, com o peso da confiança); no empate, a data mais perto.
 * O nível sai do mesmo número, então o que está no topo nunca tem nível menor que o de baixo.
 */
export const porPrioridade = (a: Bloco, b: Bloco) => b.prioridade - a.prioridade || a.lead - b.lead;

/**
 * Lista "Decidir hoje": só Baixar, Subir e Revisar canais na janela de ação (os mesmos que o resumo "Para decidir agora" conta).
 * Verificar dados fica no grupo próprio: sem tarifa, mercado ou histórico não há o que seguir.
 */
export function decidirHoje(blocos: Bloco[], n = 10): Bloco[] {
  return blocos
    .filter((b) => COM_ACAO(b.acao) && NA_JANELA(b.janela))
    .sort(porPrioridade)
    .slice(0, Math.max(0, n));
}

/** Decisões ainda cedo (sem Manter), da janela que abre primeiro à última. */
export function aindaCedo(blocos: Bloco[]): Bloco[] {
  return blocos
    .filter((b) => b.acao !== "manter" && b.janela === "cedo")
    .sort((a, b) => ((a.captura?.abre ?? "9999") < (b.captura?.abre ?? "9999") ? -1 : 1));
}

/** Próxima data em que uma janela abre (entre as decisões ainda cedo). */
export function proximaAbertura(blocos: Bloco[]): string | null {
  const ds = aindaCedo(blocos)
    .map((b) => b.captura?.abre)
    .filter((x): x is string => !!x);
  return ds.length ? ds.reduce((a, b) => (a < b ? a : b)) : null;
}

/** Evidência de cada pilar a favor / contra / neutra em relação à ação. */
export type Evidencia = "favor" | "contra" | "neutro";
export function evidencias(d: Pick<Decisao, "acao" | "occ" | "sinalHist" | "sinalMerc">): {
  ocupacao: Evidencia;
  historico: Evidencia;
  mercado: Evidencia;
} {
  const g = grupoDe(d.acao);
  const lado = (s: string): Evidencia => {
    if (g === "baixar") return s === "acima" ? "favor" : s === "abaixo" ? "contra" : "neutro";
    if (g === "subir") return s === "abaixo" ? "favor" : s === "acima" ? "contra" : "neutro";
    if (g === "acao-comercial")
      return s === "acima"
        ? "contra"
        : s === "abaixo" || s === "dentro" || s === "alinhado"
          ? "favor"
          : "neutro";
    return "neutro";
  };
  const occ: Evidencia =
    d.occ == null
      ? "neutro"
      : g === "baixar" || g === "acao-comercial"
        ? d.occ === "abaixo"
          ? "favor"
          : "contra"
        : g === "subir"
          ? d.occ === "acima"
            ? "favor"
            : d.occ === "dentro"
              ? "neutro" // no ritmo: não pede subir nem baixar
              : "contra"
          : g === "manter"
            ? d.occ === "dentro"
              ? "favor"
              : "neutro"
            : "neutro";
  return { ocupacao: occ, historico: lado(d.sinalHist), mercado: lado(d.sinalMerc) };
}

/* ───────────────────────── selos ───────────────────────── */

export type TomSelo = "sustenta" | "neutro" | "contradiz" | "sem-dado";
export const TOM_SELO: Record<Evidencia, TomSelo> = {
  favor: "sustenta",
  neutro: "neutro",
  contra: "contradiz",
};
/** Vermelho = sustenta a ação, cinza = neutro, âmbar = contradiz, tracejado = sem dado. */
export const COR_SELO: Record<TomSelo, string> = {
  sustenta: "border-red-500/70 bg-red-500/10 text-red-500",
  neutro: "border-border bg-muted text-muted-foreground",
  contradiz: "border-amber-500/70 bg-amber-500/10 text-amber-500",
  "sem-dado": "border-dashed border-muted-foreground/50 bg-transparent text-muted-foreground",
};

const sinalNum = (v: number, casas = 0) => {
  const r = Number(v.toFixed(casas));
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(casas)}`;
};

/** Diferença da tarifa para a faixa ótima (bruta): 0 dentro dela; senão % contra a borda mais próxima. */
export function difFaixaPct(tarifa: number, f: { de: number; ate: number }): number {
  if (tarifa > f.ate) return (tarifa / f.ate - 1) * 100;
  if (tarifa < f.de) return (tarifa / f.de - 1) * 100;
  return 0;
}

export type Selo = { texto: string; tom: TomSelo };

/** Selos de um bloco: ocupação pela média diária do bloco; ritmo, histórico e mercado pela data mais próxima. */
export function selos(b: Bloco): { ocupacao: Selo; historico: Selo; mercado: Selo } {
  const d = b.itens.reduce((a, x) => (x.lead < a.lead ? x : a));
  const ev = evidencias(d);
  const ritmo =
    d.ritmoAtual != null && d.ritmoRef != null
      ? ` · ritmo ${Math.round(d.ritmoAtual)} vs ${Math.round(d.ritmoRef)}`
      : "";
  const ocupacao: Selo =
    d.occ == null
      ? { texto: "sem ocupação", tom: "sem-dado" }
      : { texto: `Ocup. ${sinalNum(b.carrosDia)} carros/dia${ritmo}`, tom: TOM_SELO[ev.ocupacao] };
  const historico: Selo =
    d.sinalHist === "sem-historico" || !d.hist.faixa || d.tarifa == null
      ? { texto: "sem histórico", tom: "sem-dado" }
      : (() => {
          const p = difFaixaPct(d.tarifa, d.hist.faixa);
          return {
            texto: p === 0 ? "Hist. na faixa ótima" : `Hist. ${sinalNum(p)}% da faixa ótima`,
            tom: TOM_SELO[ev.historico],
          };
        })();
  const mercado: Selo =
    d.sinalMerc === "sem-mercado" || d.mercado.pct == null
      ? { texto: "sem mercado", tom: "sem-dado" }
      : {
          texto: `Merc. ${sinalNum(d.mercado.pct)}% (${d.mercado.n} conc.)`,
          tom: TOM_SELO[ev.mercado],
        };
  return { ocupacao, historico, mercado };
}

/* ───────────────────────── calendário por ação ───────────────────────── */

export const COR_ACAO: Record<GrupoAcao, string> = {
  baixar: "bg-sky-500/25 border-sky-500/60",
  subir: "bg-emerald-500/25 border-emerald-500/60",
  "acao-comercial": "bg-amber-500/25 border-amber-500/60",
  verificar: "bg-muted border-dashed border-muted-foreground/50",
  manter: "bg-background border-border",
};

/** Ação do dia: a mais urgente entre as categorias (Manter só se todas mantêm; Verificar perde para ações de preço/comerciais). */
export function acaoDoDia(ds: Decisao[]): { grupo: GrupoAcao; decisao: Decisao } | null {
  if (!ds.length) return null;
  const peso = (d: Decisao) => {
    const g = grupoDe(d.acao);
    return g === "manter" ? 0 : g === "verificar" ? 1 : 2;
  };
  const best = [...ds].sort((a, b) => peso(b) - peso(a) || porUrgencia(a, b))[0]!;
  return { grupo: grupoDe(best.acao), decisao: best };
}

/** Por data: ação do dia (para colorir o calendário). */
export function calendarioAcoes(
  ds: Decisao[],
): Map<string, { grupo: GrupoAcao; decisao: Decisao; count: number }> {
  const por = new Map<string, Decisao[]>();
  for (const d of ds) por.set(d.date, [...(por.get(d.date) ?? []), d]);
  const out = new Map<string, { grupo: GrupoAcao; decisao: Decisao; count: number }>();
  for (const [date, l] of por) out.set(date, { ...acaoDoDia(l)!, count: l.length });
  return out;
}

/* ───────────────────────── frases ───────────────────────── */

export function dinheiro(v: number, cur = "USD"): string {
  const p =
    cur.toUpperCase() === "USD" ? "US$" : cur.toUpperCase() === "BRL" ? "R$" : cur.toUpperCase();
  const a = Math.abs(v);
  const num =
    a >= 1e6
      ? `${(v / 1e6).toFixed(1).replace(".", ",")} mi`
      : a >= 1e4
        ? `${(v / 1e3).toFixed(1).replace(".", ",")} mil`
        : Math.round(v).toLocaleString("pt-BR");
  return `${p} ${num}`;
}
const faixaDin = (a: number, b: number, cur: string) =>
  a === b ? dinheiro(a, cur) : `${dinheiro(a, cur)}–${Math.round(b)}`;
const pct0 = (v: number) => `${Math.round(v * 100)}%`;
const datasBR = (b: Pick<Bloco, "de" | "ate">) => {
  const f = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
  return b.de === b.ate ? f(b.de) : `${f(b.de)} a ${f(b.ate)}`;
};
export const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function carrosDiaTxt(cd: number): string {
  const a = Math.abs(cd);
  return a === 0 ? "0" : a < 1 ? "<1" : `~${Math.round(a)}`;
}

export type Frases = { titulo: string; sinais: string; captura: string; confianca: string };

/** As quatro linhas do cartão de uma decisão, a partir dos sinais da data mais próxima do bloco. */
export function frases(b: Bloco, cur = "USD"): Frases {
  const d = b.itens.reduce((a, x) => (x.lead < a.lead ? x : a));
  const g = grupoDe(b.acao);
  const hojeDin = b.tarifaMin != null ? faixaDin(b.tarifaMin, b.tarifaMax!, cur) : null;
  const p = movimentoPct(b);
  const comPreco = (g === "baixar" || g === "subir") && b.sugMin != null && p != null;
  // Com sugestão: "Baixar 10% (US$ 100 → US$ 90)"; sem: a ação e a tarifa de hoje.
  const acao = comPreco
    ? `${GRUPO_TXT[g]} ${Math.abs(Math.round(p))}% (${hojeDin ? `${hojeDin} → ` : ""}${faixaDin(b.sugMin!, b.sugMax ?? b.sugMin!, cur)})`
    : ACAO_TXT[b.acao];
  const hoje = !comPreco && hojeDin ? ` (hoje ${hojeDin})` : "";
  const titulo = `${b.category} · ${datasBR(b)} (${b.dias} ${b.dias === 1 ? "dia" : "dias"}) · faltam ${b.lead} dias → ${acao}${hoje}`;

  const partes: string[] = [];
  if (d.occ === "dentro") partes.push("ocupação dentro do esperado");
  else if (d.occ)
    partes.push(
      `${carrosDiaTxt(b.carrosDia)} carros/dia ${b.carrosDia < 0 ? "abaixo" : "acima"} do esperado`,
    );
  if (d.ritmoAtual != null) {
    const n = Math.round(d.ritmoAtual);
    const atual =
      n <= 0
        ? "nenhuma reserva nova em 14 dias"
        : `${n} reserva${n === 1 ? "" : "s"} nova${n === 1 ? "" : "s"} em 14 dias`;
    const ref =
      d.ritmoRef != null
        ? `; ${d.ritmoAno ?? "a referência"} teve ${Math.round(d.ritmoRef)} no mesmo período`
        : "";
    partes.push(atual + ref);
  }
  const m = d.mercado;
  if (d.sinalMerc === "sem-mercado" || m.pct == null) partes.push("sem cotação de mercado");
  else {
    const pos =
      d.sinalMerc === "alinhado"
        ? `tarifa alinhada ao mercado (${m.pct > 0 ? "+" : ""}${Math.round(m.pct)}%)`
        : `tarifa ${Math.abs(Math.round(m.pct))}% ${m.pct > 0 ? "acima" : "abaixo"} do mercado`;
    partes.push(
      `${pos}, mediana ${m.mediana != null ? dinheiro(m.mediana, cur) : "—"}, ${m.n} concorrente${m.n === 1 ? "" : "s"}`,
    );
  }
  const f = d.hist.faixa;
  if (d.sinalHist === "sem-historico" || !f || d.tarifa == null)
    partes.push("sem histórico suficiente");
  else {
    const dif = difFaixaPct(d.tarifa, f);
    const ep = d.hist.rotulo ? ` em ${d.hist.rotulo}` : "";
    const faixa = `${dinheiro(f.de, cur)}–${Math.round(f.ate)}${d.hist.fator ? " em tarifa" : ""}`;
    partes.push(
      dif === 0
        ? `dentro da faixa que mais rendeu${ep}, ${faixa}`
        : `${Math.abs(Math.round(dif))}% ${dif > 0 ? "acima" : "abaixo"} da faixa que mais rendeu${ep}, ${faixa}`,
    );
  }
  const sinais = partes.join(" · ");

  const c = b.captura;
  const captura = c
    ? `Nos próximos 14 dias costuma entrar ${pct0(c.prox14)} das reservas desta data (base: ${BASE_TXT[c.base]}). Ainda faltam ${pct0(c.falta)}. Janela: ${JANELA_TXT[c.janela].toLowerCase()}${c.janela === "cedo" && c.abre ? `, rever a partir de ${dataCurta(c.abre)}` : ""}.`
    : "Sem curva de captura com amostra suficiente para esta categoria.";

  const conf = d.confianca;
  const motivo = conf.motivos.length ? juntar(conf.motivos) : "os três sinais concordam";
  const confianca = `Confiança ${NIVEL_TXT[b.confianca].toLowerCase()}: ${motivo}`;
  return { titulo, sinais, captura, confianca };
}

const juntar = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;

/* ───────────────────────── separação da fila por janela ───────────────────────── */

export type FilaSeparada = {
  /** Grupos de ação: só Agora/Última chance (e blocos sem curva de captura, que não têm janela); Manter, todos. */
  porGrupo: Record<GrupoAcao, Bloco[]>;
  /** Cedo: tendência, não decisão. */
  cedo: Bloco[];
  /** Tarde: a janela passou. */
  passou: Bloco[];
};

export function separarFila(blocos: Bloco[]): FilaSeparada {
  const porGrupo = Object.fromEntries(GRUPOS.map((g) => [g, [] as Bloco[]])) as Record<
    GrupoAcao,
    Bloco[]
  >;
  const cedo: Bloco[] = [];
  const passou: Bloco[] = [];
  for (const b of blocos) {
    const g = grupoDe(b.acao);
    if (g !== "manter" && b.janela === "cedo") cedo.push(b);
    else if (g !== "manter" && b.janela === "tarde") passou.push(b);
    else porGrupo[g].push(b);
  }
  return { porGrupo, cedo: aindaCedo(cedo), passou };
}

export const TENDENCIA_TXT: Record<GrupoAcao, string> = {
  baixar: "baixar",
  subir: "subir",
  "acao-comercial": "revisar canais",
  verificar: "verificar dados",
  manter: "manter",
};

/** Linha compacta de "Ainda cedo" / "Janela passou". */
export function linhaCompacta(b: Bloco): string {
  const datas = b.de === b.ate ? dataCurta(b.de) : `${dataCurta(b.de)} a ${dataCurta(b.ate)}`;
  const base = `${b.category} · ${datas} · faltam ${b.lead} dias · tendência: ${TENDENCIA_TXT[grupoDe(b.acao)]}`;
  return b.janela === "cedo" && b.captura?.abre
    ? `${base} · rever a partir de ${dataCurta(b.captura.abre)}`
    : base;
}

export type TomEtiqueta = Evidencia | "sem-dado";
export type Etiqueta = { nome: "Ocupação" | "Mercado" | "Histórico"; tom: TomEtiqueta };
/** Verde = a favor, cinza = neutro, âmbar = contra, tracejada = sem dado. */
export const COR_ETIQUETA: Record<TomEtiqueta, string> = {
  favor: "border-emerald-500/70 bg-emerald-500/10 text-success",
  neutro: "border-border bg-muted text-muted-foreground",
  contra: "border-amber-500/70 bg-amber-500/10 text-warning",
  "sem-dado": "border-dashed border-muted-foreground/50 text-muted-foreground",
};

export function etiquetas(
  d: Pick<Decisao, "acao" | "occ" | "sinalHist" | "sinalMerc">,
): [Etiqueta, Etiqueta, Etiqueta] {
  const ev = evidencias(d);
  return [
    { nome: "Ocupação", tom: d.occ == null ? "sem-dado" : ev.ocupacao },
    { nome: "Mercado", tom: d.sinalMerc === "sem-mercado" ? "sem-dado" : ev.mercado },
    { nome: "Histórico", tom: d.sinalHist === "sem-historico" ? "sem-dado" : ev.historico },
  ];
}

/* ───────────────────────── cartão de leitura rápida ───────────────────────── */

/** problema = ocupação abaixo motivando a ação (vermelho); motivo-alta = ocupação acima motivando Subir (azul). */
export type TomBloco = "favor" | "neutro" | "problema" | "motivo-alta" | "contra" | "sem-dado";
/** Barra no topo de cada bloco: verde a favor, cinza neutro, vermelho = problema que motivou a ação, âmbar = contradiz. */
export const COR_BARRA: Record<TomBloco, string> = {
  favor: "bg-emerald-500",
  neutro: "bg-muted-foreground/30",
  problema: "bg-red-500",
  "motivo-alta": "bg-sky-500",
  contra: "bg-amber-500",
  "sem-dado": "bg-muted-foreground/20",
};
export const COR_CONCLUSAO: Record<TomBloco, string> = {
  favor: "text-success",
  neutro: "text-muted-foreground",
  problema: "text-destructive",
  "motivo-alta": "text-info",
  contra: "text-warning",
  "sem-dado": "text-muted-foreground",
};

export type BlocoPilar = {
  nome: "Ocupação" | "Mercado" | "Nosso histórico" | "Demanda";
  valor: string;
  conclusao: string;
  detalhe: string;
  tom: TomBloco;
};

const tomDe = (e: Evidencia): TomBloco =>
  e === "favor" ? "favor" : e === "contra" ? "contra" : "neutro";

/** Os três blocos do cartão (ocupação, mercado, histórico), pela média do bloco e pela data mais próxima. */
export function blocosPilares(b: Bloco, cur = "USD"): [BlocoPilar, BlocoPilar, BlocoPilar] {
  const d = b.itens.reduce((a, x) => (x.lead < a.lead ? x : a));
  const ev = evidencias(d);
  const g = grupoDe(b.acao);

  let ocupacao: BlocoPilar;
  if (d.occ == null)
    ocupacao = {
      nome: "Ocupação",
      valor: "—",
      conclusao: "sem ocupação",
      detalhe: "",
      tom: "sem-dado",
    };
  else {
    const ritmo =
      d.ritmoAtual != null
        ? `${Math.round(d.ritmoAtual)} reserva${Math.round(d.ritmoAtual) === 1 ? "" : "s"} em 14 dias${d.ritmoRef != null ? ` (${d.ritmoAno ?? "ref."}: ${Math.round(d.ritmoRef)})` : ""}`
        : "sem ritmo de referência";
    // Número e conclusão vêm da MESMA medida (a média do bloco): antes o número era do bloco e o "acima/abaixo" da data mais
    // próxima, e o cartão chegava a mostrar "−1 carros/dia · acima do esperado".
    const cd = Number(b.carrosDia.toFixed(0));
    const sentido =
      b.itens.every((x) => x.occ === "dentro") || cd === 0 ? "dentro" : cd < 0 ? "abaixo" : "acima";
    const motivou = sentido !== "dentro" && g !== "manter" && g !== "verificar";
    ocupacao = {
      nome: "Ocupação",
      valor: sentido === "dentro" ? "0 carros/dia" : `${sinalNum(b.carrosDia)} carros/dia`,
      conclusao:
        sentido === "abaixo"
          ? "abaixo do esperado"
          : sentido === "acima"
            ? "acima do esperado"
            : "no esperado",
      detalhe: ritmo,
      tom: motivou ? (sentido === "acima" ? "motivo-alta" : "problema") : tomDe(ev.ocupacao),
    };
  }

  const m = d.mercado;
  const mercado: BlocoPilar =
    d.sinalMerc === "sem-mercado" || m.pct == null
      ? { nome: "Mercado", valor: "—", conclusao: "sem cotação", detalhe: "", tom: "sem-dado" }
      : {
          nome: "Mercado",
          valor: `${sinalNum(m.pct)}%`,
          conclusao:
            d.sinalMerc === "acima"
              ? "mais caro"
              : d.sinalMerc === "abaixo"
                ? "já mais barato"
                : "alinhado",
          detalhe: `mediana ${m.mediana != null ? dinheiro(m.mediana, cur) : "—"} · ${m.n} concorrente${m.n === 1 ? "" : "s"}`,
          tom: tomDe(ev.mercado),
        };

  const f = d.hist.faixa;
  const historico: BlocoPilar =
    d.sinalHist === "sem-historico" || !f || d.tarifa == null
      ? {
          nome: "Nosso histórico",
          valor: "—",
          conclusao: "sem histórico",
          detalhe: "",
          tom: "sem-dado",
        }
      : {
          nome: "Nosso histórico",
          valor: `${sinalNum(difFaixaPct(d.tarifa, f))}%`,
          conclusao:
            d.sinalHist === "acima"
              ? "acima da faixa que mais rende"
              : d.sinalHist === "abaixo"
                ? "abaixo da faixa que mais rende"
                : "dentro da faixa que mais rende",
          detalhe: d.hist.faixaPaga
            ? `mais rendeu: pago ${dinheiro(d.hist.faixaPaga.de, cur)}–${Math.round(d.hist.faixaPaga.ate)} ≈ tarifa ${dinheiro(f.de, cur)}–${Math.round(f.ate)} (${d.hist.rotulo ?? "época"})`
            : `mais rendeu: ${dinheiro(f.de, cur)}–${Math.round(f.ate)} (${d.hist.rotulo ?? "época"})`,
          tom: tomDe(ev.historico),
        };
  return [ocupacao, mercado, historico];
}

/** 4º pilar (aba Demanda & Preço): reservas da categoria no mês contra o ano anterior. Não muda a ação, só a confiança. */
export function pilarDemanda(d: Decisao): BlocoPilar {
  const p = d.pickupCat;
  if (!p || d.sinalPickup == null)
    return {
      nome: "Demanda",
      valor: "—",
      conclusao: "sem base do ano anterior",
      detalhe: "",
      tom: "sem-dado",
    };
  const pct = Math.round((p.razao - 1) * 100);
  const efeito =
    d.evPickup === "favor"
      ? "deixou a decisão mais confiante"
      : d.evPickup === "contra"
        ? "deixou a decisão menos confiante"
        : "não mudou a confiança";
  return {
    nome: "Demanda",
    valor: `${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct)}%`,
    conclusao:
      d.sinalPickup === "acima"
        ? "vendendo mais que no ano anterior"
        : d.sinalPickup === "abaixo"
          ? "vendendo menos que no ano anterior"
          : "igual ao ano anterior",
    detalhe: `${pickupTxt(p)}; ${efeito}`,
    tom: tomDe(d.evPickup),
  };
}

export type IconeAcao = "baixar" | "subir" | "canais" | "verificar" | "manter";
export type EtiquetaAcao = { texto: string; icone: IconeAcao; cor: string };
export const COR_ACAO_ETIQUETA: Record<IconeAcao, string> = {
  baixar: "border-sky-500/60 bg-sky-500/10 text-info",
  subir: "border-emerald-500/60 bg-emerald-500/10 text-success",
  canais: "border-amber-500/60 bg-amber-500/10 text-warning",
  verificar: "border-dashed border-muted-foreground/60 text-muted-foreground",
  manter: "border-border bg-muted text-muted-foreground",
};

/** Variação média sugerida no bloco (% sobre a tarifa de cada dia); null sem sugestão. */
export function movimentoPct(b: Bloco): number | null {
  const xs = b.itens
    .filter((x) => x.sugerido && x.tarifa)
    // Desconto do grupo: o % combinado, sem o arredondamento do dólar cheio de cada dia.
    .map((x) =>
      x.grupo?.pct && !x.pisoMotivo ? -x.grupo.pct : (x.sugerido!.min / x.tarifa! - 1) * 100,
    );
  return xs.length ? xs.reduce((a, v) => a + v, 0) / xs.length : null;
}

/** Sugestão em percentual sobre a tarifa de hoje, com o valor resultante entre parênteses: "15% (US$ 77)". */
export function sugestaoTxt(b: Bloco, cur = "USD"): string | null {
  if (b.sugMin == null) return null;
  const p = movimentoPct(b);
  if (p == null) return null;
  const valor = faixaDin(b.sugMin, b.sugMax ?? b.sugMin, cur);
  return `${Math.abs(Math.round(p))}% (${valor})`;
}

export function etiquetaAcao(b: Bloco, cur = "USD"): EtiquetaAcao {
  const g = grupoDe(b.acao);
  const faixa = sugestaoTxt(b, cur);
  const e = (texto: string, icone: IconeAcao): EtiquetaAcao => ({
    texto,
    icone,
    cor: COR_ACAO_ETIQUETA[icone],
  });
  const txt = (verbo: string) => (!faixa ? verbo : `${verbo} ${faixa}`);
  if (g === "baixar") return e(txt("Baixar"), "baixar");
  if (g === "subir") return e(txt("Subir"), "subir");
  if (g === "acao-comercial") return e("Não baixar preço · revisar canais e demanda", "canais");
  if (g === "verificar") return e(`Verificar: ${motivoVerificar(b).curto}`, "verificar");
  const dm = b.itens.find((x) => x.manterMotivo);
  if (b.itens.some((x) => x.aguardandoMotivo))
    return e("Manter · aguardando reação à última mudança", "manter");
  if (dm?.manterMotivo?.includes("piso de US$")) return e("Manter · no piso de preço", "manter");
  return e(
    dm?.manterMotivo === TEXTO_PADRAO_NAO_BAIXAR
      ? "Manter · mês que já esgotou cedo: não baixar"
      : dm?.epocaMotivo
        ? "Manter · época que lota: não baixar"
        : b.itens.some((x) => x.isolado)
          ? "Manter · dia isolado: acompanhar"
          : dm
            ? "Manter · mudança sugerida pequena demais"
            : "Manter",
    "manter",
  );
}

export function cabecalho(b: Bloco): { titulo: string; sub: string } {
  return {
    titulo: `${b.category} · ${datasBR(b)}`,
    sub: `${b.dias} ${b.dias === 1 ? "dia" : "dias"} · faltam ${b.lead}`,
  };
}

/** Por que, pela meta de faturamento (passar o melhor ano): a frase da primeira data do bloco; null sem meta. */
export function porqueMeta(b: Bloco): string | null {
  const d = b.itens[0];
  if (!d) return null;
  if (d.verificarMotivo === TEXTO_SEM_HISTORICO || d.verificarMotivo === TEXTO_FROTA_PEQUENA)
    return `Verificar: ${d.verificarMotivo}`;
  if (d.manterMotivo?.includes("o preço compensa")) return d.manterMotivo;
  // Manter por uma trava (mês que esgota cedo, época que lota, dia isolado, mudança recente…): o motivo antes da previsão.
  if (d.acao === "manter" && d.manterMotivo && d.metaMotivo)
    return `Manter: ${d.manterMotivo}. ${d.metaMotivo}`;
  return d.metaMotivo ?? null;
}

/** Linha de contexto: tarifa de hoje e captura. */
export function contexto(b: Bloco, cur = "USD"): string {
  const partes = [
    b.tarifaMin != null
      ? `Tarifa hoje ${faixaDin(b.tarifaMin, b.tarifaMax!, cur)}`
      : "Sem tarifa hoje",
  ];
  if (b.captura)
    partes.push(
      `nos próximos 14 dias entram ~${pct0(b.captura.prox14)} das reservas`,
      `faltam ${pct0(b.captura.falta)}`,
    );
  else partes.push("sem curva de captura");
  return partes.join(" · ");
}

/** Explicação da confiança, pilar a pilar, em linguagem simples (tooltip do cartão). */
export function explicarConfianca(
  d: Pick<Decisao, "acao" | "occ" | "sinalHist" | "sinalMerc" | "verificarMotivo" | "confianca"> &
    Partial<
      Pick<
        Decisao,
        | "padraoMotivo"
        | "manterMotivo"
        | "epocaMotivo"
        | "noRitmo"
        | "forteMotivo"
        | "travaLiberada"
        | "aguardandoMotivo"
        | "pisoMotivo"
        | "sinalPickup"
        | "evPickup"
        | "pickupCat"
        | "isolado"
        | "viz"
      >
    >,
): { resumo: string; linhas: string[] } {
  const nivel = NIVEL_TXT[d.confianca.nivel].toLowerCase();
  if (d.isolado && d.manterMotivo)
    return {
      resumo: `Confiança ${nivel}: a ocupação desta data está abaixo do esperado, mas as datas vizinhas não estão. Um dia ruim sozinho não pede mexer no preço.`,
      linhas: [
        `${d.manterMotivo.charAt(0).toUpperCase()}${d.manterMotivo.slice(1)}.`,
        "Se as vizinhas também caírem, a decisão muda sozinha para Baixar ou Revisar canais.",
      ],
    };
  if (d.aguardandoMotivo)
    return {
      resumo: `Confiança ${nivel}: a tarifa desta data já mudou há poucos dias. As reservas levam alguns dias para reagir; mexer de novo agora seria cortar (ou subir) em cascata.`,
      linhas: [
        `${d.aguardandoMotivo.charAt(0).toUpperCase()}${d.aguardandoMotivo.slice(1)}.`,
        "Se depois disso a data continuar longe do esperado, a fila volta a sugerir.",
      ],
    };
  if (d.manterMotivo?.includes("piso de US$"))
    return {
      resumo: `Confiança ${nivel}: a ocupação pede baixar, mas a tarifa já chegou ao piso de preço.`,
      linhas: [`${d.manterMotivo.charAt(0).toUpperCase()}${d.manterMotivo.slice(1)}.`],
    };
  if (d.epocaMotivo)
    return {
      resumo: `Confiança ${nivel}: a ação vem da época do ano (a frota inteira costuma lotar nesta quinzena), não só dos três sinais de hoje.`,
      linhas: [
        `${d.epocaMotivo.charAt(0).toUpperCase()}${d.epocaMotivo.slice(1)}.`,
        "Veja o gráfico de ocupação por quinzena na aba Demanda & Preço.",
      ],
    };
  if (d.padraoMotivo || d.manterMotivo === TEXTO_PADRAO_NAO_BAIXAR)
    return {
      resumo: `Confiança ${nivel}: a ação vem da lição do passado (aba Dinheiro na mesa), não só dos três sinais de hoje.`,
      linhas: [
        d.padraoMotivo
          ? "Este mês esgotou cedo em anos anteriores e hoje está vendendo acima do ritmo normal, como naqueles anos."
          : "Este mês esgotou cedo em anos anteriores: baixar o preço repetiria o erro.",
      ],
    };
  if (d.acao === "verificar")
    return {
      resumo: `Confiança ${nivel}: não há sinais de preço suficientes para recomendar mexer.`,
      linhas: [d.verificarMotivo ?? "Sem mercado e sem histórico para esta data."],
    };
  const g = grupoDe(d.acao);
  const pede =
    g === "baixar"
      ? "baixar"
      : g === "subir"
        ? "subir"
        : g === "acao-comercial"
          ? "não baixar"
          : "manter";
  const ev = evidencias(d);
  const occTxt =
    d.occ === "abaixo"
      ? "vendendo menos que o esperado"
      : d.occ === "acima"
        ? "vendendo mais que o esperado"
        : "no esperado";
  const mercTxt =
    d.sinalMerc === "acima"
      ? "estamos mais caros que o mercado"
      : d.sinalMerc === "abaixo"
        ? "estamos mais baratos que o mercado"
        : "estamos alinhados ao mercado";
  const histTxt =
    d.sinalHist === "acima"
      ? "tarifa acima da faixa que mais rendeu"
      : d.sinalHist === "abaixo"
        ? "tarifa abaixo da faixa que mais rendeu"
        : "tarifa dentro da faixa que mais rendeu";
  const linha = (nome: string, e: Evidencia, txt: string, falta: boolean) =>
    falta
      ? `— ${nome}: sem dado, não opina.`
      : e === "favor"
        ? `✓ ${nome}: ${txt} → também pede ${pede}.`
        : e === "contra"
          ? `✗ ${nome}: ${txt} → aponta para o lado contrário.`
          : `— ${nome}: ${txt} → não pede nem subir nem baixar.`;
  const linhas = [
    linha("Ocupação", ev.ocupacao, occTxt, d.occ == null),
    linha("Mercado", ev.mercado, mercTxt, d.sinalMerc === "sem-mercado"),
    linha("Histórico", ev.historico, histTxt, d.sinalHist === "sem-historico"),
  ];
  // 4º pilar (aba Demanda & Preço): não muda a ação, só a confiança.
  const evP = d.evPickup ?? "neutro";
  if (d.pickupCat && d.sinalPickup) {
    const txt =
      d.sinalPickup === "acima"
        ? `categoria vendendo à frente do ano anterior (${pickupTxt(d.pickupCat)})`
        : d.sinalPickup === "abaixo"
          ? `categoria vendendo atrás do ano anterior (${pickupTxt(d.pickupCat)})`
          : `categoria no ritmo do ano anterior (${pickupTxt(d.pickupCat)})`;
    linhas.push(linha("Pickup da categoria", evP, txt, false));
  }
  const n = d.confianca.nivel;
  if (d.noRitmo?.caso === "subir" && g === "subir")
    return {
      resumo: `Confiança ${nivel}: a ação vem da diária do melhor ano. Vendemos no mesmo ritmo, cobrando menos.${n === "baixa" ? " Um dos sinais aponta para o lado contrário: confira antes de seguir." : ""}`,
      linhas: [`${d.noRitmo.texto}.`, ...linhas],
    };
  const atraso = [d.forteMotivo, d.travaLiberada, d.pisoMotivo]
    .filter((x): x is string => !!x)
    .map((x) => `${x.charAt(0).toUpperCase()}${x.slice(1)}.`);
  if (atraso.length)
    return {
      resumo: `Confiança ${nivel}: a ação vem do tamanho do atraso (ou da folga). A data está muito longe do esperado, e isso pesa mais que os outros sinais.`,
      linhas: [...atraso, ...linhas],
    };
  const resumo =
    n === "alta"
      ? evP === "favor"
        ? `Confiança alta: os sinais pedem ${pede} e o pickup da categoria confirma.`
        : `Confiança alta: os três sinais pedem ${pede}.`
      : n === "media"
        ? `Confiança média: dois sinais pedem ${pede} e um não opina. A sugestão vale, mas com um apoio a menos.`
        : evP === "contra"
          ? `Confiança baixa: o pickup da categoria aponta para o lado contrário. Confira antes de seguir.`
          : `Confiança baixa: um dos sinais aponta para o lado contrário. Confira antes de seguir.`;
  return { resumo, linhas };
}

/* ───────────────────────── matriz ocupação × mercado ───────────────────────── */

export type CelulaMatriz = {
  occ: "abaixo" | "neutro" | "acima";
  market: "acima" | "alinhado" | "abaixo" | "sem-dados";
  count: number;
};
/** Contagem de data × categoria por ocupação (tolerância da Gestão) × mercado (±5%); sem ocupação fica fora. */
export function matrizOcupacaoMercado(itens: { occ: SinalOcc | null; merc: SinalMerc }[]): {
  cells: CelulaMatriz[];
  semBenchmark: number;
} {
  const OCC = ["abaixo", "neutro", "acima"] as const;
  const MERC = ["acima", "alinhado", "abaixo", "sem-dados"] as const;
  const cells: CelulaMatriz[] = OCC.flatMap((occ) =>
    MERC.map((market) => ({ occ, market, count: 0 })),
  );
  let semBenchmark = 0;
  for (const it of itens) {
    if (it.occ == null) {
      semBenchmark++;
      continue;
    }
    const o = it.occ === "dentro" ? "neutro" : it.occ;
    const m = it.merc === "sem-mercado" ? "sem-dados" : it.merc;
    cells.find((c) => c.occ === o && c.market === m)!.count++;
  }
  return { cells, semBenchmark };
}

/** Etiqueta abaixo do nome do pilar: papel do sinal na ação. */
export const ETIQUETA_BLOCO: Record<TomBloco, { texto: string; cor: string }> = {
  favor: {
    texto: "sustenta a ação",
    cor: "border-emerald-500/60 bg-emerald-500/10 text-success",
  },
  neutro: { texto: "não pesa na ação", cor: "border-border bg-muted text-muted-foreground" },
  contra: {
    texto: "contra",
    cor: "border-amber-500/60 bg-amber-500/10 text-warning",
  },
  problema: {
    texto: "motivo da ação",
    cor: "border-red-500/60 bg-red-500/10 text-destructive",
  },
  "motivo-alta": {
    texto: "motivo da ação",
    cor: "border-sky-500/60 bg-sky-500/10 text-info",
  },
  "sem-dado": {
    texto: "sem dado",
    cor: "border-dashed border-muted-foreground/50 text-muted-foreground",
  },
};

/** Por que a decisão é "Verificar dados": texto curto da etiqueta e o que conferir. */
export function motivoVerificar(b: Bloco): { curto: string; oQueFazer: string } {
  const d = b.itens.reduce((a, x) => (x.lead < a.lead ? x : a));
  if (d.verificarMotivo)
    return {
      curto: "cotação do concorrente pode não ser equivalente",
      oQueFazer: `A sugestão de preço dependia só do mercado, e a cotação parece estranha (${d.mercado.n === 1 ? "só 1 concorrente" : `diferença de ${Math.abs(Math.round(d.mercado.pct ?? 0))}%`}). Abra a Competitividade nesta data e confira se a oferta é o mesmo carro, categoria e pacote.`,
    };
  if (d.tarifa == null)
    return {
      curto: "sem tarifa nossa nesta data",
      oQueFazer:
        "Não há tarifa nossa lida para esta data e categoria, então não dá para comparar com o mercado nem com o histórico. Confira se a tarifa foi carregada.",
    };
  return {
    curto: "sem mercado e sem histórico",
    oQueFazer:
      "Não há cotação de concorrente para esta data e o histórico da época tem amostra pequena demais. Sem referência de preço, não dá para dizer se subir ou baixar. Confira a coleta de concorrentes desta data.",
  };
}
