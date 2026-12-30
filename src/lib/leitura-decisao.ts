/**
 * Leitura de uma decisão da fila, pronta para a tela: tudo aponta para UMA pergunta (baixar, manter ou subir o preço?) e tudo é
 * medido na mesma meta (passar o faturamento por carro do melhor ano). Não decide nada: só organiza o que `decidir` já concluiu.
 *   1. a decisão; 2. o dinheiro (previsto × meta); 3. o que cada sinal pede; 4. a conclusão, com a conta que a sustenta.
 */
import {
  ACAO_TXT,
  SUBIR_PASSO_PCT,
  TEXTO_FROTA_PEQUENA,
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
import { FATOR_PAGO_PADRAO, META_TOLERANCIA } from "./meta-faturamento";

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
  if (itens.some((x) => x.verificarMotivo === TEXTO_FROTA_PEQUENA))
    return {
      nome: "Ocupação",
      texto: `${base}: sem ano para comparar, a frota era muito menor`,
      voto: "sem-dado",
    };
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

/** "de 2025" / "do melhor ano". */
const deAno = (ano: string) => (/^\d/.test(ano) ? `de ${ano}` : "do melhor ano");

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
      : `Vendendo todos os ${livres} livres chegaria a ${dinheiro(c.chega, cur)}: não bate ${ano}${proxima(b).grupo?.limitado ? " nestes dias, mas a soma dos dias do grupo bate" : ", mas reduz a diferença"}.`;
  return `O desconto se paga com ${carros(compensa)} além do previsto${dia}. ${meta}`;
}

/**
 * Carros a mais que o desconto deve trazer por dia, pela reação já medida da categoria (só quando a medida é estável). Só informa:
 * não muda a decisão nem o tamanho do desconto. null = ainda sem dados para prever.
 */
export function carrosDoDesconto(b: Bloco): number | null {
  const xs = b.itens.filter((x) => x.meta && x.tarifa && x.sugerido);
  if (!xs.length || xs.some((x) => x.meta!.elasticidade == null)) return null;
  return media(
    xs.map((x) => {
      const viriam = Math.min(x.vagos, x.meta!.entra * x.frota);
      const corte = Math.max(0, 1 - x.sugerido!.min / x.tarifa!);
      return Math.min(x.vagos - viriam, viriam * Math.abs(x.meta!.elasticidade!) * corte);
    }),
  );
}

function efeitoTxt(b: Bloco): string {
  const n = carrosDoDesconto(b);
  if (n == null) return "ainda sem dados para prever nesta categoria";
  const c = contaDoDia(b);
  const dia = b.dias > 1 ? " por dia" : "";
  const num = n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const quanto =
    n < 0.05 ? `quase nenhum carro a mais${dia}` : `cerca de ${num} carro a mais${dia}`;
  const paga = c ? (c.prev * c.dif) / c.nova : null;
  return `${quanto}, pelo que já medimos nesta categoria (estimativa)${
    paga == null
      ? ""
      : n >= paga
        ? ". É o bastante para o desconto se pagar"
        : `. Para se pagar, precisa de ${paga.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}`
  }`;
}

function concluirSubir(b: Bloco, ano: string, cur: string): string {
  const c = contaDoDia(b);
  const d = proxima(b);
  if (d.occ === "dentro") {
    // Não está à frente: sobe porque cobramos menos que o melhor ano, ou porque a época costuma lotar.
    const ganho = c ? ` Cada carro livre vendido paga ${dinheiro(c.dif, cur)} a mais por dia.` : "";
    const r = d.noRitmo;
    return r?.caso === "subir"
      ? `Vendendo no ritmo ${deAno(ano)}, mas mais barato: o cliente paga ${dinheiro(media(nums(b.itens.map((x) => x.meta?.diariaPaga))), cur)} por dia, e ${/^\d/.test(ano) ? `em ${ano}` : "no melhor ano"} pagou ${dinheiro(media(nums(b.itens.map((x) => x.noRitmo?.diariaMelhorAno))), cur)}.${ganho}`
      : `Vendendo no ritmo, numa época que costuma lotar: dá para subir um pouco.${ganho}`;
  }
  if (!c) return "Vendendo à frente do ritmo: dá para cobrar mais pelos carros que restam.";
  const livres = Math.max(1, Math.round(c.livres));
  const maisCaros = d.sinalMerc === "acima";
  return `Vendendo à frente ${deAno(ano)}: ${livres === 1 ? "o carro livre que resta paga" : `os ${livres} carros livres que restam pagam`} ${dinheiro(c.dif, cur)} a mais por dia cada.${maisCaros ? " Já somos mais caros que o mercado e, mesmo assim, está vendendo." : ""}`;
}

/** No ritmo com o previsto abaixo da meta (na média do bloco, como a barra do cartão): o motivo de não subir. */
function casoNoRitmo(b: Bloco) {
  const ms = b.itens.flatMap((x) => (x.meta ? [x.meta] : []));
  if (!ms.length) return null;
  const alcanca =
    media(ms.map((m) => m.revPrevista)) >= media(ms.map((m) => m.revMeta)) * (1 - META_TOLERANCIA);
  if (alcanca) return null;
  return proxima(b).noRitmo ?? b.itens.find((x) => x.noRitmo)?.noRitmo ?? null;
}

/** Motivo de manter, curto: sem repetir a previsão (que já está na linha do dinheiro). */
function concluirManter(b: Bloco, ano: string): string {
  const d = b.itens.find((x) => x.manterMotivo) ?? proxima(b);
  const m = d.manterMotivo;
  if (!m) {
    const r = casoNoRitmo(b);
    return r
      ? frase(r.texto)
      : `Vendendo no ritmo ${deAno(ano)}: não há motivo para mexer no preço.`;
  }
  if (m.includes("o preço compensa"))
    return `Vendemos menos carros, mas a diária compensa: o faturamento previsto alcança ${ano}.`;
  if (m === TEXTO_MUDANCA_PEQUENA)
    return "O ajuste que os sinais pedem é pequeno demais para valer a mudança.";
  if (m === TEXTO_PADRAO_NAO_BAIXAR)
    return "Este mês já esgotou cedo em anos anteriores: baixar agora repetiria o erro.";
  return frase(m.split(". Previsão:")[0]!);
}

const pc = (x: number) => `${Math.round(x * 100)}%`;

/** A previsão do bloco (média dos dias, os mesmos números da barra): sempre SEM mudar o preço. */
function previsaoTxt(b: Bloco, cur: string): string | null {
  const xs = b.itens.flatMap((x) => (x.meta ? [{ x, m: x.meta }] : []));
  if (!xs.length) return null;
  const md = (f: (p: (typeof xs)[number]) => number) => media(xs.map(f));
  const frota = Math.round(md((p) => p.x.frota));
  const parecidos = [...new Set(xs.map((p) => p.m.anoParecido))];
  const curva =
    parecidos.length === 1 && parecidos[0]
      ? `se vender como ${parecidos[0]} vendeu daqui até a data`
      : "pelo que os últimos anos venderam daqui até a data";
  const dia = b.dias > 1 ? " por dia, em média" : "";
  const nec = md((p) => p.m.occNecessaria);
  const prev = md((p) => p.m.revPrevista);
  const alvo = md((p) => p.m.revMeta);
  const fim =
    prev >= alvo
      ? "passa a meta"
      : nec > 1
        ? "nem lotando chega à meta neste preço"
        : `para chegar à meta neste preço, precisaria terminar em ${pc(nec)}`;
  const ja = Math.round(md((p) => p.x.frota - p.x.vagos));
  const vai = Math.round(md((p) => p.m.occPrevista * p.x.frota));
  return `${vai > ja ? `de ${ja} para ${vai}` : `fica em ${ja}`} de ${frota} carros vendidos${dia} (${pc(md((p) => p.m.occPrevista))}), ${curva}. Dá ${dinheiro(prev, cur)} por carro/dia; ${fim}`;
}

/** O que acontece com o previsto no preço sugerido: com os mesmos carros cai; com mais carros, quanto fica. */
function seBaixarTxt(b: Bloco, cur: string): string | null {
  const xs = b.itens.filter((x) => x.meta && x.tarifa != null && x.sugerido);
  if (!xs.length) return null;
  const com = (extra: number) =>
    dinheiro(
      media(
        xs.map((x) => {
          const m = x.meta!;
          const nova = x.sugerido!.min * (m.diariaPaga / x.tarifa! || FATOR_PAGO_PADRAO);
          return m.revJa + (Math.min(x.vagos, m.entra * x.frota + extra) / x.frota) * nova;
        }),
      ),
      cur,
    );
  const dia = b.dias > 1 ? " por dia" : "";
  return `vendendo só os mesmos carros do previsto, ${com(0)} por carro/dia; com 2 a mais${dia}, ${com(2)}; com todos os livres, ${com(Infinity)}`;
}

/** Por que este tamanho de desconto: o que o atraso pede e, se parou antes, por quê. Uma frase só, com o mesmo % do título. */
function tamanhoTxt(b: Bloco): string | null {
  const d = proxima(b);
  const pct = Math.abs(Math.round(movimentoPct(b) ?? 0));
  const gaps = nums(b.itens.map((x) => x.gapPp));
  const atraso = gaps.length ? `${Math.round(Math.abs(media(gaps)))} p.p. abaixo do esperado` : "";
  const degrau = Math.max(0, ...nums(b.itens.map((x) => x.degrauPct)));
  const anos = [...new Set(b.itens.flatMap((x) => (x.meta ? [x.meta.anoMeta] : [])))];
  const ano = anos.length === 1 ? anos[0]! : "o melhor ano";
  const gr = d.grupo;
  if (gr && gr.pct > 0) {
    const junto = `os ${gr.dias} dias de ${dataCurta(gr.de)} a ${dataCurta(gr.ate)} recebem o mesmo desconto`;
    if (d.pisoMotivo) return `${junto}. ${frase(d.pisoMotivo)}`;
    return gr.limitado
      ? `${junto}. A média do que cada dia pediria é ${gr.pedido}%. Parou em ${gr.pct}% porque, com mais desconto, nem vendendo todos os carros livres desses dias bate ${ano}`
      : `${junto}: ${gr.pct}% é a média do que cada dia pediria, pesada pelos carros livres`;
  }
  if (b.itens.some((x) => x.limiteMotivo))
    return degrau
      ? `${atraso}, a regra pediria ${degrau}%. Parou em ${pct}% porque, com mais desconto, nem vendendo todos os carros livres bate ${ano}`
      : `parou em ${pct}% porque, com mais desconto, nem vendendo todos os carros livres bate ${ano}`;
  if (d.pisoMotivo)
    return degrau > pct
      ? `${atraso}, a regra pediria ${degrau}%. ${frase(d.pisoMotivo)}`
      : d.pisoMotivo;
  if (!degrau) return null;
  return pct < degrau
    ? `${atraso}, a regra pede ${degrau}%; com o preço em dólar cheio, fica ${pct}%`
    : `${atraso}, a regra pede pelo menos ${degrau}%: um passo menor não muda a venda`;
}

/** Tudo na média do bloco, como o cartão: nenhum número daqui pode discordar do que está em cima. */
function detalhesDe(b: Bloco, cur: string): Leitura["detalhes"] {
  const d = proxima(b);
  const g = grupoDe(b.acao);
  const out: Leitura["detalhes"] = [];
  const add = (nome: string, texto: string | null | undefined) =>
    texto ? out.push({ nome, texto: frase(texto) }) : 0;
  add("Sem mudar o preço", previsaoTxt(b, cur));
  if (g === "baixar") {
    add("Se baixar", seBaixarTxt(b, cur));
    add("O que o desconto deve trazer", efeitoTxt(b));
    add("Por que este %", tamanhoTxt(b));
  } else if (g === "subir" && d.noRitmo?.caso === "subir")
    add(
      "Por que este %",
      `sobe em direção à diária do melhor ano, no máximo ${SUBIR_PASSO_PCT}% por vez, porque a venda está no ritmo e não à frente`,
    );
  else if (g === "subir" && d.metaMotivo?.includes(". Previsão:"))
    add("Por que este %", d.metaMotivo.split(". Previsão:")[0]!.replace(/ \(\+\d+%\)/, ""));
  else if (d.limiteMotivo) add("Por que não baixar", d.limiteMotivo);
  if (d.travaLiberada)
    add(
      "Exceção",
      "esta época costuma esgotar cedo e normalmente não baixaríamos, mas o atraso é grande demais para esperar",
    );
  const ritmo = b.itens.filter((x) => x.ritmoAtual != null);
  if (ritmo.length) {
    const n = Math.round(ritmo.reduce((s, x) => s + x.ritmoAtual!, 0));
    const ref = ritmo.every((x) => x.ritmoRef != null)
      ? Math.round(ritmo.reduce((s, x) => s + x.ritmoRef!, 0))
      : null;
    const anos = [...new Set(ritmo.map((x) => x.ritmoAno))];
    const quem = anos.length === 1 && anos[0] ? anos[0] : "o ano de referência";
    add(
      "Últimos 14 dias",
      `${n} ${n === 1 ? "carro reservado" : "carros reservados"}${b.dias > 1 ? `, somando os ${b.dias} dias` : ""}${ref != null ? `; ${quem} teve ${ref} no mesmo período` : ""}`,
    );
  }
  const cap = b.itens.flatMap((x) => (x.captura && x.captura.falta > 0 ? [x.captura] : []));
  if (cap.length)
    add(
      "Próximos 14 dias",
      `do que ainda costuma entrar até a retirada, ${pc(Math.min(1, media(cap.map((c) => c.prox14 / c.falta))))} entra neste prazo`,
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
      : z == null || Math.round(a) === Math.round(z)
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
  const frotaPequena = b.itens.some((x) => x.verificarMotivo === TEXTO_FROTA_PEQUENA);
  const verificar =
    g !== "verificar"
      ? null
      : frotaPequena
        ? {
            curto: "sem ano para comparar",
            oQueFazer:
              "Nos anos anteriores a frota desta categoria era menor que um terço da de hoje: não há melhor ano que sirva de comparação. Decidir olhando o mercado.",
          }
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
    detalhes: detalhesDe(b, cur),
  };
}
