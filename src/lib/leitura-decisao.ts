/**
 * Leitura de uma decisão da fila, pronta para a tela: tudo aponta para UMA pergunta (baixar, manter ou subir o preço?) e tudo é
 * medido na mesma meta (passar o faturamento por carro do melhor ano). Não decide nada: só organiza o que `decidir` já concluiu.
 *   1. a decisão; 2. o dinheiro (previsto × meta); 3. o que cada sinal pede; 4. a conclusão, com a conta que a sustenta.
 */
import {
  ACAO_TXT,
  TEXTO_MUDANCA_PEQUENA,
  TEXTO_PADRAO_NAO_BAIXAR,
  TEXTO_SEM_HISTORICO,
  carrosPorVir,
  dataCurta,
  difFaixaPct,
  dinheiro,
  grupoDe,
  motivoVerificar,
  movimentoPct,
  pickupTxt,
  sinalHistorico,
  sinalMercado,
  type Bloco,
  type Decisao,
  type SinalOcc,
} from "./decisao";
import { FATOR_PAGO_PADRAO } from "./meta-faturamento";

export type Escolha = "baixar" | "manter" | "subir";
export type Voto = Escolha | "sem-dado";
export const VOTO_TXT: Record<Voto, string> = {
  baixar: "pede baixar",
  manter: "não pede mudar",
  subir: "pede subir",
  "sem-dado": "sem dado",
};

export type SinalLeitura = {
  nome: "Ocupação" | "Mercado" | "Nosso histórico";
  texto: string;
  voto: Voto;
};

export type Leitura = {
  escolha: Escolha;
  /** "Baixar 10%", "Manter o preço", "Subir 15%". */
  titulo: string;
  /** Tarifa de hoje e a sugerida (só com mudança). */
  de: string | null;
  para: string | null;
  /** O que fazer além do preço ("revisar canais e demanda", "conferir os dados"). */
  alem: string | null;
  /** Faturamento por carro por dia: já reservado hoje, previsto no ritmo e preço de hoje e o do melhor ano. null sem meta. */
  meta: {
    hoje: number;
    previsto: number;
    alvo: number;
    ano: string;
    pct: number;
    bate: boolean;
  } | null;
  /** O dinheiro do bloco inteiro (frota × dias) e a parte que depende das vendas dos próximos 14 dias (a ordem da fila). */
  jogo: { titulo: string; parte: string } | null;
  sinais: SinalLeitura[];
  conclusao: string;
  /** Linhas do "ver detalhes", cada uma com o assunto. */
  detalhes: { nome: string; texto: string }[];
};

const media = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const nums = (xs: (number | null | undefined)[]) => xs.filter((x): x is number => x != null);
const maiuscula = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
/** Maiúscula no começo e um ponto só no fim (os motivos podem terminar em "p.p."). */
const frase = (s: string) => `${maiuscula(s)}${s.endsWith(".") ? "" : "."}`;
const carros = (n: number) => `${n} ${n === 1 ? "carro" : "carros"}`;
const proxima = (b: Bloco): Decisao => b.itens.reduce((a, x) => (x.lead < a.lead ? x : a));

const VOTO_OCC: Record<SinalOcc, Voto> = { abaixo: "baixar", dentro: "manter", acima: "subir" };
const VOTO_PRECO = {
  acima: "baixar",
  dentro: "manter",
  alinhado: "manter",
  abaixo: "subir",
} as const;

function sinalOcupacao(b: Bloco): SinalLeitura {
  const itens = b.itens.filter((x) => x.occ != null);
  if (!itens.length) return { nome: "Ocupação", texto: "sem base de comparação", voto: "sem-dado" };
  const frota = Math.round(media(itens.map((x) => x.frota)));
  const vendidos = media(itens.map((x) => x.frota - x.vagos));
  const gap = media(itens.map((x) => x.gapCarros ?? 0));
  const n = Math.round(Math.abs(gap));
  const occ: SinalOcc =
    itens.every((x) => x.occ === "dentro") || n === 0 ? "dentro" : gap < 0 ? "abaixo" : "acima";
  const porDia = b.dias > 1 ? " por dia, em média" : "";
  const base = `${Math.round(vendidos)} de ${carros(frota)} vendidos${porDia}`;
  return {
    nome: "Ocupação",
    texto:
      occ === "dentro"
        ? `${base}: no ritmo do melhor ano`
        : `${base}: ${n} a ${occ === "abaixo" ? "menos" : "mais"} que o melhor ano a esta altura`,
    voto: VOTO_OCC[occ],
  };
}

function sinalDoMercado(b: Bloco, cur: string): SinalLeitura {
  const com = b.itens.filter((x) => x.sinalMerc !== "sem-mercado" && x.mercado.pct != null);
  if (!com.length)
    return { nome: "Mercado", texto: "sem cotação de concorrente", voto: "sem-dado" };
  const pct = media(com.map((x) => x.mercado.pct!));
  const s = sinalMercado(pct);
  const medianas = nums(com.map((x) => x.mercado.mediana));
  const n = Math.min(...com.map((x) => x.mercado.n));
  const ref = medianas.length
    ? ` (${dinheiro(media(medianas), cur)}, ${n} ${n === 1 ? "concorrente" : "concorrentes"})`
    : "";
  return {
    nome: "Mercado",
    texto:
      s === "alinhado"
        ? `estamos no preço do mercado${ref}`
        : `estamos ${Math.abs(Math.round(pct))}% mais ${pct > 0 ? "caros" : "baratos"}${ref}`,
    voto: s === "sem-mercado" ? "sem-dado" : VOTO_PRECO[s],
  };
}

function sinalDoHistorico(b: Bloco, cur: string): SinalLeitura {
  const f = proxima(b).hist.faixa;
  const tarifas = nums(b.itens.map((x) => x.tarifa));
  if (!f || !tarifas.length)
    return { nome: "Nosso histórico", texto: "amostra pequena nesta época", voto: "sem-dado" };
  const t = media(tarifas);
  const s = sinalHistorico(t, f);
  const faixa = `${dinheiro(f.de, cur)}–${Math.round(f.ate)}`;
  const dif = Math.abs(Math.round(difFaixaPct(t, f)));
  return {
    nome: "Nosso histórico",
    texto:
      s === "acima" || s === "abaixo"
        ? `tarifa ${dif}% ${s} da faixa que mais rendeu por carro (${faixa})`
        : `tarifa na faixa que mais rendeu por carro (${faixa})`,
    voto: s === "sem-historico" ? "sem-dado" : VOTO_PRECO[s],
  };
}

/** Números por dia do bloco para a conta da conclusão (médias dos dias com meta e sugestão). */
function contaDoDia(b: Bloco) {
  const xs = b.itens.filter((x) => x.meta && x.tarifa != null && x.sugerido);
  if (!xs.length) return null;
  const por = xs.map((x) => {
    const m = x.meta!;
    const fator = m.diariaPaga / x.tarifa! || FATOR_PAGO_PADRAO;
    const nova = x.sugerido!.min * fator;
    const prev = Math.min(x.vagos, m.entra * x.frota);
    return {
      nova,
      dif: Math.abs(x.sugerido!.min - x.tarifa!) * fator,
      prev,
      falta: Math.max(0, (m.revMeta - m.revJa) * x.frota) / nova,
      livres: x.vagos,
      chega: m.revJa + (x.vagos / x.frota) * nova,
    };
  });
  const m = (f: (p: (typeof por)[number]) => number) => media(por.map(f));
  return {
    nova: m((p) => p.nova),
    dif: m((p) => p.dif),
    prev: m((p) => p.prev),
    falta: m((p) => p.falta),
    livres: m((p) => p.livres),
    chega: m((p) => p.chega),
  };
}

function concluirBaixar(b: Bloco, ano: string, cur: string): string {
  const c = contaDoDia(b);
  if (!c)
    return "Vendendo abaixo do ritmo e com preço para ceder: baixar ajuda a recuperar a venda.";
  const dia = b.dias > 1 ? " por dia" : "";
  // Carros além do previsto que pagam o desconto dado aos que já viriam (empate): pelo menos 1.
  const compensa = Math.max(1, Math.ceil((c.prev * c.dif) / c.nova - 1e-9));
  const falta = Math.ceil(c.falta - 1e-9);
  const livres = Math.round(c.livres);
  const meta =
    c.falta <= c.livres + 1e-9
      ? falta >= livres
        ? `Para bater ${ano}, precisa vender ${livres === 1 ? "o carro livre" : `os ${livres} carros livres`}${dia}.`
        : `Para bater ${ano}, precisa vender mais ${falta} dos ${livres} livres${dia}.`
      : `Vendendo todos os ${livres} livres chegaria a ${dinheiro(c.chega, cur)}: não bate ${ano}, mas reduz a diferença.`;
  return `O desconto se paga com ${carros(compensa)} além do previsto${dia}. ${meta}`;
}

function concluirSubir(b: Bloco, ano: string, cur: string): string {
  const c = contaDoDia(b);
  if (!c) return "Vendendo à frente do ritmo: dá para cobrar mais pelos carros que restam.";
  const livres = Math.max(1, Math.round(c.livres));
  const maisCaros = proxima(b).sinalMerc === "acima";
  return `Vendendo à frente de ${ano}: ${livres === 1 ? "o carro livre que resta paga" : `os ${livres} carros livres que restam pagam`} ${dinheiro(c.dif, cur)} a mais por dia cada.${maisCaros ? " Já somos mais caros que o mercado e, mesmo assim, está vendendo." : ""}`;
}

/** Motivo de manter, curto: sem repetir a previsão (que já está na linha do dinheiro). */
function concluirManter(b: Bloco, ano: string): string {
  const d = b.itens.find((x) => x.manterMotivo) ?? proxima(b);
  const m = d.manterMotivo;
  if (!m) return `Vendendo no ritmo de ${ano}: não há motivo para mexer no preço.`;
  if (m.includes("o preço compensa"))
    return `Vendemos menos carros, mas a diária compensa: o faturamento previsto alcança ${ano}.`;
  if (m === TEXTO_MUDANCA_PEQUENA)
    return "O ajuste que os sinais pedem é pequeno demais para valer a mudança.";
  if (m === TEXTO_PADRAO_NAO_BAIXAR)
    return "Este mês já esgotou cedo em anos anteriores: baixar agora repetiria o erro.";
  return frase(m.split(". Previsão:")[0]!);
}

function detalhesDe(b: Bloco): Leitura["detalhes"] {
  const d = proxima(b);
  const out: Leitura["detalhes"] = [];
  const add = (nome: string, texto: string | null | undefined) =>
    texto ? out.push({ nome, texto: frase(texto) }) : 0;
  // O cartão mostra a média do bloco; aqui os textos são de um dia só. Sem dizer isso, os números parecem não bater.
  if (b.dias > 1)
    add(
      "Dia usado aqui",
      `${d.date.slice(8)}/${d.date.slice(5, 7)}, o mais próximo; acima está a média dos ${b.dias} dias`,
    );
  add(
    "Previsão",
    d.metaMotivo?.slice(Math.max(0, d.metaMotivo.indexOf("Previsão:"))).replace("Previsão: ", ""),
  );
  const subir = d.metaMotivo?.includes(". Previsão:") ? d.metaMotivo.split(". Previsão:")[0] : null;
  add("Tamanho da mudança", grupoDe(b.acao) === "subir" ? subir : d.forteMotivo);
  add("Piso", d.pisoMotivo);
  add("Limite", d.limiteMotivo);
  add("Trava", d.travaLiberada);
  if (d.ritmoAtual != null)
    add(
      "Ritmo",
      `${Math.round(d.ritmoAtual)} ${Math.round(d.ritmoAtual) === 1 ? "reserva nova" : "reservas novas"} em 14 dias${d.ritmoRef != null ? `; ${d.ritmoAno ?? "o ano de referência"} teve ${Math.round(d.ritmoRef)} no mesmo período` : ""}`,
    );
  if (d.captura)
    add(
      "Tempo",
      `ainda costuma entrar ${Math.round(d.captura.falta * 100)}% das reservas desta data, ${Math.round(d.captura.prox14 * 100)}% nos próximos 14 dias`,
    );
  if (d.pickupCat) add("Categoria no mês", pickupTxt(d.pickupCat));
  return out;
}

/** "Faltam US$ 1.200 para a meta" / "US$ 384 dependem das vendas até 26/12". Subir: o ganho do aumento. */
function dinheiroDoBloco(b: Bloco, cur: string): Leitura["jogo"] {
  if (b.emJogo < 0.5) return null;
  const d = proxima(b);
  const em14 = new Date(Date.parse(`${d.date}T00:00:00Z`) + (14 - d.lead) * 86400000)
    .toISOString()
    .slice(0, 10);
  const ate = dataCurta(em14 < b.ate ? em14 : b.ate);
  const soma = (f: (x: Decisao) => number) => b.itens.reduce((s, x) => s + f(x), 0);
  if (grupoDe(b.acao) === "subir") {
    const ganho = soma((x) =>
      x.tarifa == null || !x.sugerido
        ? 0
        : carrosPorVir(x) *
          Math.max(0, x.sugerido.min - x.tarifa) *
          (x.meta ? x.meta.diariaPaga / x.tarifa : FATOR_PAGO_PADRAO),
    );
    return {
      titulo: `${dinheiro(ganho, cur)} a mais com o aumento`,
      parte: `${dinheiro(b.emJogo, cur)} nas vendas até ${ate}`,
    };
  }
  const falta = soma((x) =>
    x.meta ? Math.max(0, x.meta.revMeta - x.meta.revPrevista) * x.frota : 0,
  );
  const parte = `${dinheiro(b.emJogo, cur)} dependem das vendas até ${ate}`;
  return falta > 0 && b.itens.every((x) => x.meta)
    ? { titulo: `Faltam ${dinheiro(falta, cur)} para a meta`, parte }
    : { titulo: `${dinheiro(b.emJogo, cur)} em jogo`, parte: `nas vendas até ${ate}` };
}

export function lerDecisao(b: Bloco, cur = "USD"): Leitura {
  const g = grupoDe(b.acao);
  const escolha: Escolha = g === "baixar" || g === "subir" ? g : "manter";
  const pct = movimentoPct(b);
  const tarifa = (a: number | null, z: number | null) =>
    a == null
      ? null
      : a === z || z == null
        ? dinheiro(a, cur)
        : `${dinheiro(a, cur)}–${Math.round(z)}`;
  const mudar = escolha !== "manter" && pct != null;
  const metas = b.itens.flatMap((x) => (x.meta ? [x.meta] : []));
  const anos = [...new Set(metas.map((m) => m.anoMeta))];
  const ano = anos.length === 1 ? anos[0]! : "o melhor ano";
  const hoje = metas.length ? media(metas.map((m) => m.revJa)) : 0;
  const previsto = metas.length ? media(metas.map((m) => m.revPrevista)) : 0;
  const alvo = metas.length ? media(metas.map((m) => m.revMeta)) : 0;
  // Categoria nova ou parada nesta época nos anos anteriores: não há meta, e é isso que falta (não uma cotação).
  const semMeta = b.itens.some((x) => x.verificarMotivo === TEXTO_SEM_HISTORICO);
  const verificar =
    g !== "verificar"
      ? null
      : semMeta
        ? {
            curto: "sem meta nesta época",
            oQueFazer:
              "Esta categoria não vendeu nesta época nos anos anteriores: não há melhor ano para bater. Decidir olhando o mercado.",
          }
        : motivoVerificar(b);
  return {
    escolha,
    titulo: mudar
      ? `${escolha === "baixar" ? "Baixar" : "Subir"} ${Math.abs(Math.round(pct))}%`
      : escolha === "manter"
        ? "Manter o preço"
        : ACAO_TXT[b.acao],
    de: tarifa(b.tarifaMin, b.tarifaMax),
    para: mudar ? tarifa(b.sugMin, b.sugMax) : null,
    alem:
      g === "acao-comercial"
        ? "revisar canais e demanda"
        : verificar
          ? `conferir: ${verificar.curto}`
          : null,
    meta: metas.length
      ? {
          hoje,
          previsto,
          alvo,
          ano,
          pct: alvo > 0 ? (previsto / alvo) * 100 : 0,
          bate: previsto >= alvo,
        }
      : null,
    jogo: dinheiroDoBloco(b, cur),
    sinais: [sinalOcupacao(b), sinalDoMercado(b, cur), sinalDoHistorico(b, cur)],
    conclusao:
      escolha === "baixar"
        ? concluirBaixar(b, ano, cur)
        : escolha === "subir"
          ? concluirSubir(b, ano, cur)
          : g === "acao-comercial"
            ? proxima(b).limiteMotivo
              ? `Falta venda, mas não cabe desconto: baixando, nem todos os carros livres vendidos batem ${ano}. O caminho é vender perto do preço de hoje: olhar anúncios, canais e disponibilidade.`
              : "Falta venda, mas o preço não explica: baixar só reduziria o que cada carro rende. Olhar anúncios, canais e disponibilidade."
            : verificar
              ? verificar.oQueFazer
              : concluirManter(b, ano),
    detalhes: detalhesDe(b),
  };
}
