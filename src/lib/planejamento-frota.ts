/**
 * Planejamento de frota (definido com o usuário em 15/12/2026): faturamento por veículo de cada mês × categoria em 2024–2026,
 * projetado para 2027 com a frota de hoje (fixa no ano) + os carros que o usuário simular.
 *  - Faturamento = rack rate. Por RETIRADA: rack rateado por diária rodada (vem do ritmo publicado: m de cada diária no dia em que
 *    rodou); por CRIAÇÃO: rack total da reserva no mês em que foi criada.
 *  - Frota do mês = média de carros ativos por dia no mês (com os depois vendidos: histFleet do ritmo).
 *  - Cenários mês a mês: pior = menor faturamento/veículo entre os anos daquele mês; melhor = o maior; último = o do ano mais recente.
 *  - Mês ainda não fechado: por retirada entra com o que já está reservado; por criação fica de fora (a metade do mês puxaria o pior).
 *  - Carro a mais/a menos "ajustado pela ocupação": usa os dias do mês de referência em que a categoria esgotou (ver fracoes()).
 */
import { histFleet, type PacePayload, type PaceRow } from "./occupancy-pace";

/** SUV Executive 7 e 8 lugares são o mesmo carro (pedido do usuário em 16/12/2026): no planejamento viram uma categoria só. */
const UNIR: Record<string, string> = {
  "SUV Executive 7 Seats": "SUV Executive",
  "SUV Executive 8 Seats": "SUV Executive",
};
export const catPlano = <T extends string | null>(c: T): T => ((c && UNIR[c]) ?? c) as T;

/** O ritmo publicado com as categorias unidas: linhas do mesmo dia somadas (frota, diárias, preços, trechos). */
export function unirCategorias(p: PacePayload): PacePayload {
  const categorias = [...new Set(p.categorias.map(catPlano))];
  const linhas = new Map<string, PaceRow>();
  for (const r of p.linhas) {
    const c = catPlano(r.c);
    const k = `${r.d}|${c}`;
    const o = linhas.get(k);
    if (!o) {
      linhas.set(k, { ...r, c });
      continue;
    }
    // m segue a ordem de a: sem m de um lado, completa com 0 (diária sem preço).
    const m = o.m || r.m ? [...(o.m ?? o.a.map(() => 0)), ...(r.m ?? r.a.map(() => 0))] : undefined;
    linhas.set(k, {
      d: r.d,
      c,
      f: o.f + r.f,
      ...(o.g != null || r.g != null ? { g: histFleet(o) + histFleet(r) } : {}),
      a: [...o.a, ...r.a],
      ...(o.x || r.x ? { x: [...(o.x ?? []), ...(r.x ?? [])] } : {}),
      ...(m ? { m } : {}),
      ...(o.v != null || r.v != null ? { v: (o.v ?? 0) + (r.v ?? 0) } : {}),
      ...(o.p != null || r.p != null ? { p: (o.p ?? 0) + (r.p ?? 0) } : {}),
    });
  }
  return {
    ...p,
    categorias,
    linhas: [...linhas.values()],
    ...(p.t
      ? {
          t: p.t.map(
            ([i, a, b]) =>
              [categorias.indexOf(catPlano(p.categorias[i]!)), a, b] as [number, number, number],
          ),
        }
      : {}),
  };
}

export const ANOS = [2024, 2025, 2026] as const;
export const ANO_PLANO = 2027;
export type Modo = "retirada" | "criacao";
export type Cenario = "pior" | "ultimo" | "melhor";
export const CENARIOS: Cenario[] = ["pior", "ultimo", "melhor"];
/** Frota média abaixo disso no mês: a categoria praticamente não existia; o faturamento/veículo não vale como referência. */
const FROTA_MIN = 0.5;

type Acc = { receita: number; frotaDias: number; diarias: number; receitaRodada: number };
/** categoria → "AAAA-MM" → acumulado do mês; `dias`: linhas diárias do ritmo por categoria|mês (para esgotados). */
export type Historico = { meses: Map<string, Map<string, Acc>>; dias: Map<string, PaceRow[]> };

const diasNoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
export const chave = (ano: number, mes: number) => `${ano}-${String(mes).padStart(2, "0")}`;
const somaM = (r: PaceRow) => (r.m ?? []).reduce((s, x) => s + (x > 0 ? x : 0), 0);

function acc(h: Historico, cat: string, k: string) {
  let m = h.meses.get(cat);
  if (!m) h.meses.set(cat, (m = new Map()));
  let a = m.get(k);
  if (!a) m.set(k, (a = { receita: 0, frotaDias: 0, diarias: 0, receitaRodada: 0 }));
  return a;
}

export type ReservaCriada = {
  pick_up_at?: string | null;
  created_at: string;
  car_category: string | null;
  rack_rate: number | null;
  total_amount?: number | null;
  rental_days?: number | null;
};

/** Frota (carro-dia), diárias e receita rodada de cada mês pelas linhas do ritmo; receita do modo (retirada ou criação). */
export function historico(
  linhas: PaceRow[],
  modo: Modo,
  reservas: ReservaCriada[] = [],
  /** Por retirada com o total price da reserva (no mês da retirada) no lugar do rack rodado. */
  total = false,
): Historico {
  const h: Historico = { meses: new Map(), dias: new Map() };
  for (const r of linhas) {
    const ano = +r.d.slice(0, 4);
    if (!(ANOS as readonly number[]).includes(ano)) continue;
    const k = r.d.slice(0, 7);
    const a = acc(h, r.c, k);
    a.frotaDias += histFleet(r);
    a.diarias += r.a.length;
    a.receitaRodada += somaM(r);
    if (modo === "retirada" && !total) a.receita += somaM(r);
    const dk = `${r.c}|${k}`;
    const l = h.dias.get(dk);
    if (l) l.push(r);
    else h.dias.set(dk, [r]);
  }
  if (modo === "criacao" || total)
    for (const r of reservas) {
      const k = (modo === "criacao" ? r.created_at : r.pick_up_at)?.slice(0, 7);
      // Só categorias que têm frota (as do ritmo); "Mini Van"/"Extra" antigas ficam fora.
      if (k && r.car_category && h.meses.get(r.car_category)?.has(k))
        acc(h, r.car_category, k).receita += (total ? r.total_amount : r.rack_rate) ?? 0;
    }
  return h;
}

export type Mes = {
  frota: number;
  porVeiculo: number | null;
  ocupacao: number | null;
  receita: number;
};

export function lerMes(h: Historico, cat: string, ano: number, mes: number): Mes {
  const a = h.meses.get(cat)?.get(chave(ano, mes));
  const frota = a ? a.frotaDias / diasNoMes(ano, mes) : 0;
  return {
    frota,
    receita: a?.receita ?? 0,
    porVeiculo: frota >= FROTA_MIN ? a!.receita / frota : null,
    ocupacao: a && a.frotaDias ? Math.min(1, a.diarias / a.frotaDias) : null,
  };
}

/** Por mês (índice 0–11): faturamento/veículo de referência e o ano de onde veio. null = nenhum ano com frota naquele mês. */
export type Referencia = Record<Cenario, { pv: number | null; ano: number | null }[]>;

/**
 * Categoria sem histórico próprio: faturamento/veículo = ocupação de outra categoria no mês × diária de referência × dias.
 * Luxury (Escalade desde nov/2026): curva da SUV Executive; diária pela concorrência direta sem taxas (17/12/2026): Allycar
 * US$ 290 fixo, Florida Rental Car US$ 275–339 (pico dez/jan) → US$ 290. Nossa Escalade rodou a ~US$ 250 em nov–dez/2026.
 */
// shortcut: proxy vale para todos os meses; trocar pelo histórico próprio quando a Luxury tiver 12 meses (fim de 2027).
export const PROXY: Record<string, { curva: string; diaria: number }> = {
  Luxury: { curva: "SUV Executive", diaria: 290 },
};

export function cenarios(h: Historico, cat: string, modo: Modo, hoje: string): Referencia {
  const proxy = PROXY[cat];
  const pvDe = (ano: number, mes: number) => {
    if (!proxy) return lerMes(h, cat, ano, mes).porVeiculo;
    const o = lerMes(h, proxy.curva, ano, mes).ocupacao;
    return o == null ? null : o * proxy.diaria * diasNoMes(ano, mes);
  };
  const mesAberto = hoje.slice(0, 7);
  const out: Referencia = { pior: [], ultimo: [], melhor: [] };
  for (let mes = 1; mes <= 12; mes++) {
    const vals = ANOS.filter((ano) => !(modo === "criacao" && chave(ano, mes) >= mesAberto))
      .map((ano) => ({ ano, pv: pvDe(ano, mes) }))
      .filter((v): v is { ano: (typeof ANOS)[number]; pv: number } => v.pv != null);
    const vazio = { pv: null, ano: null };
    out.pior.push(vals.length ? vals.reduce((a, b) => (b.pv < a.pv ? b : a)) : vazio);
    out.melhor.push(vals.length ? vals.reduce((a, b) => (b.pv > a.pv ? b : a)) : vazio);
    out.ultimo.push(vals.length ? vals[vals.length - 1]! : vazio);
  }
  return out;
}

/** Frota atual por categoria: a do dia `hoje` no ritmo (sem os vendidos). */
export function frotaAtual(linhas: PaceRow[], hoje: string) {
  const out = new Map<string, number>();
  for (const r of linhas) if (r.d === hoje) out.set(r.c, r.f);
  return out;
}

// shortcut: não há como medir a procura que ficou sem carro; nos dias esgotados o 1º carro a mais roda cheio e cada um seguinte
// rende 20% menos (do 6º em diante, nada). Trocar por estimativa de procura perdida (cotações sem carro) se um dia ela existir.
export const decaimento = (i: number) => Math.max(0, 1 - 0.2 * (i - 1));

/**
 * Limites de ocupação aprovados pelo usuário em 18/12/2026, pelas propostas do ClickMassa (jun–dez/2026, 1.038 com categoria e datas):
 * perda por "Indisponibilidade de Calendário" sobe de 7% (até 50% de ocupação) para 15% a partir de 70% e 21–29% a partir de 90%;
 * a conversão cai de ~20% para ~14% a partir de 70%. Lotado = 90%; apertado = 70%.
 */
export const LOTADO = 0.9;
export const APERTADO = 0.7;
/** Dia lotado: ocupação ≥ 90% da frota da época. Só nesses dias um carro a mais teria cliente. */
export const esgotado = (r: PaceRow) => histFleet(r) > 0 && r.a.length >= LOTADO * histFleet(r);

/** Dias do mês em que a categoria esgotou. */
export const diasEsgotados = (h: Historico, cat: string, ano: number, mes: number) =>
  (h.dias.get(`${cat}|${chave(ano, mes)}`) ?? []).filter(esgotado).length;

export type ResumoAno = {
  frota: number;
  ocupacao: number | null;
  diaria: number | null;
  porCarro: number | null;
  receita: number;
  esgotados: number;
  meses: number;
};

/**
 * Um ano de uma categoria: frota média (dos meses com carro), ocupação, diária média (rack rodado ÷ diárias), faturamento por carro
 * (soma do faturamento por carro de cada mês — a mesma conta dos cenários e da decisão) e dias esgotados. Faturamento por carro
 * fica null quando a categoria teve menos de meio carro no ano (ex.: Luxury, 2 meses).
 */
export function resumoAno(h: Historico, cat: string, ano: number): ResumoAno {
  let frotaDias = 0;
  let diarias = 0;
  let rodada = 0;
  let receita = 0;
  let esg = 0;
  let meses = 0;
  let diasComCarro = 0;
  let somaPv = 0;
  for (let mes = 1; mes <= 12; mes++) {
    somaPv += lerMes(h, cat, ano, mes).porVeiculo ?? 0;
    const a = h.meses.get(cat)?.get(chave(ano, mes));
    if (!a || !a.frotaDias) continue;
    meses++;
    diasComCarro += diasNoMes(ano, mes);
    frotaDias += a.frotaDias;
    diarias += a.diarias;
    rodada += a.receitaRodada;
    receita += a.receita;
    esg += diasEsgotados(h, cat, ano, mes);
  }
  const diasAno = new Date(Date.UTC(ano, 1, 29)).getUTCMonth() === 1 ? 366 : 365;
  const frotaAno = frotaDias / diasAno;
  return {
    frota: diasComCarro ? frotaDias / diasComCarro : 0,
    ocupacao: frotaDias ? Math.min(1, diarias / frotaDias) : null,
    diaria: diarias ? rodada / diarias : null,
    porCarro: frotaAno >= FROTA_MIN ? somaPv : null,
    receita,
    esgotados: esg,
    meses,
  };
}

/** Faturamento por carro da frota inteira em cada mês (soma das receitas ÷ soma das frotas médias). null = sem frota. */
export function sazonalidade(h: Historico, cats: string[], ano: number) {
  return Array.from({ length: 12 }, (_, i) => {
    let r = 0;
    let f = 0;
    for (const c of cats) {
      const m = lerMes(h, c, ano, i + 1);
      r += m.receita;
      f += m.frota;
    }
    return f >= FROTA_MIN ? r / f : null;
  });
}

/**
 * Fração do faturamento/veículo do mês que o i-ésimo carro a MAIS ganha e o k-ésimo carro a MENOS perde, pelo mês de referência:
 * a mais = dias esgotados × diária média × decaimento(i); a menos = dias em que os carros vendidos passaram de frota − k (diária
 * que deixaria de ser vendida). Sobre o faturamento/veículo rodado do mês, para valer nos dois modos.
 */
export function fracoes(h: Historico, cat: string, ano: number, mes: number) {
  const a = h.meses.get(cat)?.get(chave(ano, mes));
  const dias = h.dias.get(`${cat}|${chave(ano, mes)}`) ?? [];
  const frota = a ? a.frotaDias / diasNoMes(ano, mes) : 0;
  if (!a || !a.diarias || !a.receitaRodada || frota < FROTA_MIN)
    return { mais: () => 1, menos: () => 1 };
  const dm = a.receitaRodada / a.diarias;
  const pv = a.receitaRodada / frota;
  const esgotados = dias.filter(esgotado).length;
  return {
    mais: (i: number) => Math.min(1, (esgotados * dm * decaimento(i)) / pv),
    menos: (k: number) =>
      Math.min(1, (dias.filter((r) => r.a.length > histFleet(r) - k).length * dm) / pv),
  };
}

export type MesConta = {
  ano: number;
  esg: number;
  /** Diária média rodada do mês. */
  dm: number;
  /** Faturamento de um carro da frota no mês. */
  pv: number;
  /** O 1º carro a mais: dias esgotados × diária, sem passar do que um carro da frota fez no mês. */
  ganho: number;
};

/**
 * A conta do cenário mês a mês (cada mês no ano que o cenário escolheu): dias esgotados, diária, faturamento de um carro da frota
 * e do 1º carro a mais. É a mesma conta de proximoCarro sem mudança de diária; o quadro da Análise e "A conta" usam esta.
 */
export function contaCenario(h: Historico, cat: string, ref: Referencia, c: Cenario) {
  const meses = ref[c].map(({ pv, ano }, i): MesConta | null => {
    const a = ano == null ? undefined : h.meses.get(cat)?.get(chave(ano, i + 1));
    if (ano == null || pv == null || !a?.diarias) return null;
    const dm = a.receitaRodada / a.diarias;
    const esg = diasEsgotados(h, cat, ano, i + 1);
    return { ano, esg, dm, pv, ganho: Math.min(pv, esg * dm) };
  });
  const ok = meses.filter((m): m is MesConta => m != null);
  const anos = new Map<number, number>();
  for (const m of ok) anos.set(m.ano, (anos.get(m.ano) ?? 0) + 1);
  return {
    meses,
    dias: ok.reduce((s, m) => s + m.esg, 0),
    ganho: ok.reduce((s, m) => s + m.ganho, 0),
    frota: ok.reduce((s, m) => s + m.pv, 0),
    /** Quantos meses vieram de cada ano. */
    anos: [...anos].sort((a, b) => b[0] - a[0]),
  };
}

export type Ajuste = { extra: number; entrada: number };
export type Premissas = { linear: boolean; precoPct: number; elasticidade: number };

export type Projecao = {
  cat: string;
  frota: number;
  meses: Record<Cenario, number[]>;
  ano: Record<Cenario, number>;
};

/**
 * 2027 de uma categoria: faturamento/veículo × frota de hoje, + carros a mais (ou − a menos) a partir do mês de entrada (1–12),
 * ajustados pela ocupação (ou lineares), e o efeito de preço: receita × (1 + p) × (1 + elasticidade × p).
 */
export function projetar(
  h: Historico,
  cat: string,
  ref: Referencia,
  frota: number,
  aj: Ajuste = { extra: 0, entrada: 1 },
  pr: Premissas = { linear: true, precoPct: 0, elasticidade: 0 },
): Projecao {
  const p = pr.precoPct / 100;
  const preco = (1 + p) * Math.max(0, 1 + pr.elasticidade * p);
  const meses = {} as Projecao["meses"];
  const ano = {} as Projecao["ano"];
  for (const c of CENARIOS) {
    meses[c] = ref[c].map(({ pv, ano: a }, i) => {
      if (pv == null) return 0;
      let carros = frota;
      if (aj.extra !== 0 && i + 1 >= aj.entrada) {
        const f = pr.linear || a == null ? null : fracoes(h, cat, a, i + 1);
        const n = Math.min(Math.abs(aj.extra), aj.extra < 0 ? frota : Infinity);
        for (let k = 1; k <= n; k++)
          carros += aj.extra > 0 ? (f ? f.mais(k) : 1) : -(f ? f.menos(k) : 1);
      }
      return pv * Math.max(0, carros) * preco;
    });
    ano[c] = meses[c].reduce((s, x) => s + x, 0);
  }
  return { cat, frota, meses, ano };
}

/**
 * Projeção de faturamento com uma frota escolhida mês a mês (carros[0–11]): cada mês é a conta de projetar() com
 * carros − frota de hoje a mais/a menos só naquele mês. linear = cada carro rende o faturamento/veículo cheio.
 */
export function faturamentoComFrota(
  h: Historico,
  cat: string,
  ref: Referencia,
  frota: number,
  carros: number[],
  linear: boolean,
  precoPct = 0,
  elasticidade = 0,
): Record<Cenario, number[]> {
  const out = { pior: [], ultimo: [], melhor: [] } as Record<Cenario, number[]>;
  carros.forEach((n, i) => {
    const p = projetar(
      h,
      cat,
      ref,
      frota,
      { extra: n - frota, entrada: i + 1 },
      {
        linear,
        precoPct,
        elasticidade,
      },
    );
    for (const c of CENARIOS) out[c].push(p.meses[c][i]!);
  });
  return out;
}

/**
 * Melhor mês para os `n` carros entrarem (n > 0) ou saírem (n < 0) no cenário: o que deixa mais dinheiro no ano.
 * custoMesCarro = o que cada carro custa por mês enquanto está na frota (compra: custo + depreciação; venda: custo de manter).
 * Comprar em janeiro paga 12 meses de custo; entrar só antes do pico pode render mais. Empate fica com o mês mais cedo.
 */
export function melhorMes(
  h: Historico,
  cat: string,
  ref: Referencia,
  frota: number,
  n: number,
  pr: Premissas,
  c: Cenario,
  custoMesCarro: number,
) {
  const sem = projetar(h, cat, ref, frota, { extra: 0, entrada: 1 }, pr).ano[c];
  let melhor = { mes: 1, valor: -Infinity };
  for (let mes = 1; mes <= 12; mes++) {
    const com = projetar(h, cat, ref, frota, { extra: n, entrada: mes }, pr).ano[c];
    const valor = com - sem - n * custoMesCarro * (13 - mes);
    if (valor > melhor.valor + 0.5) melhor = { mes, valor };
  }
  return melhor;
}

/**
 * Antecedência das reservas (dias entre criar e retirar), por categoria: mediana geral e por mês de retirada (null com menos de
 * 5 reservas). O carro precisa estar à venda no HQ uma antecedência antes do mês em que vai rodar.
 */
export function antecedencia(
  reservas: { created_at: string; pick_up_at?: string | null; car_category: string | null }[],
  cats: string[],
) {
  const mediana = (xs: number[]) => {
    if (!xs.length) return null;
    const o = [...xs].sort((a, b) => a - b);
    const m = Math.floor(o.length / 2);
    return o.length % 2 ? o[m]! : (o[m - 1]! + o[m]!) / 2;
  };
  const out = new Map<string, { mediana: number | null; n: number; porMes: (number | null)[] }>();
  for (const cat of cats) {
    const dias: number[] = [];
    const porMes: number[][] = Array.from({ length: 12 }, () => []);
    for (const r of reservas) {
      if (r.car_category !== cat || !r.pick_up_at) continue;
      const d = (Date.parse(r.pick_up_at) - Date.parse(r.created_at)) / 86_400_000;
      if (!(d >= 0)) continue;
      dias.push(d);
      porMes[+r.pick_up_at.slice(5, 7) - 1]!.push(d);
    }
    out.set(cat, {
      mediana: mediana(dias),
      n: dias.length,
      porMes: porMes.map((xs) => (xs.length >= 5 ? mediana(xs) : null)),
    });
  }
  return out;
}

/** Receita a mais no ano do próximo carro numa categoria que já tem `extra` simulados (entrando em janeiro). */
export function proximoCarro(
  h: Historico,
  cat: string,
  ref: Referencia,
  frota: number,
  extra: number,
  pr: Premissas,
  c: Cenario,
) {
  const com = projetar(h, cat, ref, frota, { extra: extra + 1, entrada: 1 }, pr).ano[c];
  const sem = projetar(h, cat, ref, frota, { extra, entrada: 1 }, pr).ano[c];
  return com - sem;
}

export type Custos = {
  preco: number;
  revendaPct: number;
  anosUso: number;
  custoMes: number;
  /** Quanto um carro usado da frota desvaloriza por ano, em % do preço de um novo (custo de manter, para vender). */
  desvalUsadoPct?: number;
};

/**
 * Retorno de um carro: lucro no ano = receita − custo fixo do ano − depreciação do ano (preço × (1 − revenda) ÷ anos de uso);
 * "se paga em" = meses até a sobra mensal (receita − custo) cobrir o preço menos a revenda. null = não se paga no tempo de uso.
 */
export function retorno(receitaAno: number, c: Custos) {
  const liquido = c.preco * (1 - c.revendaPct / 100);
  const sobraMes = receitaAno / 12 - c.custoMes;
  return {
    lucroAno: receitaAno - c.custoMes * 12 - liquido / Math.max(1, c.anosUso),
    pagaEmMeses:
      sobraMes > 0 && liquido > 0 && liquido / sobraMes <= c.anosUso * 12
        ? Math.ceil(liquido / sobraMes)
        : null,
  };
}

/**
 * Distribui carros um a um na categoria em que o próximo carro rende mais no cenário (por dólar investido quando `porDolar`),
 * até `n` carros ou até o `orcamento` acabar. Devolve carros a mais por categoria (somados aos `base`).
 */
export function distribuir(
  ctx: {
    h: Historico;
    cats: string[];
    refs: Map<string, Referencia>;
    frota: Map<string, number>;
    precos: Map<string, number>;
  },
  pr: Premissas,
  c: Cenario,
  limite: { n?: number; orcamento?: number },
  base: Record<string, number> = {},
) {
  const extra: Record<string, number> = { ...base };
  let gasto = 0;
  for (let passo = 0; passo < 200; passo++) {
    if (limite.n != null && passo >= limite.n) break;
    let melhor: { cat: string; v: number } | null = null;
    for (const cat of ctx.cats) {
      const preco = ctx.precos.get(cat) ?? 0;
      if (limite.orcamento != null && (preco <= 0 || gasto + preco > limite.orcamento)) continue;
      const ganho = proximoCarro(
        ctx.h,
        cat,
        ctx.refs.get(cat)!,
        ctx.frota.get(cat)!,
        extra[cat] ?? 0,
        pr,
        c,
      );
      const v = limite.orcamento != null ? ganho / preco : ganho;
      if (ganho > 0 && (!melhor || v > melhor.v)) melhor = { cat, v };
    }
    if (!melhor) break;
    extra[melhor.cat] = (extra[melhor.cat] ?? 0) + 1;
    gasto += ctx.precos.get(melhor.cat) ?? 0;
  }
  return extra;
}

/** Quantos carros a mais (e onde) para o cenário chegar à meta do ano. null = não chega com até 200 carros. */
export function carrosParaMeta(
  ctx: Parameters<typeof distribuir>[0],
  pr: Premissas,
  c: Cenario,
  meta: number,
  base: Record<string, number>,
  totalAtual: number,
) {
  const extra: Record<string, number> = { ...base };
  let total = totalAtual;
  let carros = 0;
  while (total < meta) {
    if (carros >= 200) return null;
    let melhor: { cat: string; g: number } | null = null;
    for (const cat of ctx.cats) {
      const g = proximoCarro(
        ctx.h,
        cat,
        ctx.refs.get(cat)!,
        ctx.frota.get(cat)!,
        extra[cat] ?? 0,
        pr,
        c,
      );
      if (g > 0 && (!melhor || g > melhor.g)) melhor = { cat, g };
    }
    if (!melhor) return null;
    extra[melhor.cat] = (extra[melhor.cat] ?? 0) + 1;
    total += melhor.g;
    carros++;
  }
  const porCat: Record<string, number> = {};
  for (const [k, v] of Object.entries(extra))
    if (v - (base[k] ?? 0) > 0) porCat[k] = v - (base[k] ?? 0);
  return { carros, porCat };
}

/** O que já entrou/está reservado em 2027 por mês (0–11): retirada = rack rodado das diárias; criação = rack das reservas criadas. */
export function realizado(
  linhas: PaceRow[],
  modo: Modo,
  reservas: ReservaCriada[],
  cats: string[],
  /** Por retirada com o total price das reservas (mês da retirada) no lugar do rack rodado. */
  total = false,
) {
  const out = Array(12).fill(0) as number[];
  const ok = new Set(cats);
  if (modo === "retirada" && total) {
    for (const r of reservas)
      if (r.pick_up_at?.startsWith(`${ANO_PLANO}-`) && r.car_category && ok.has(r.car_category))
        out[+r.pick_up_at.slice(5, 7) - 1]! += r.total_amount ?? 0;
  } else if (modo === "retirada") {
    for (const r of linhas)
      if (r.d.startsWith(`${ANO_PLANO}-`) && ok.has(r.c)) out[+r.d.slice(5, 7) - 1]! += somaM(r);
  } else
    for (const r of reservas)
      if (r.created_at.startsWith(`${ANO_PLANO}-`) && r.car_category && ok.has(r.car_category))
        out[+r.created_at.slice(5, 7) - 1]! += r.rack_rate ?? 0;
  return out;
}

export type Alerta = { cat: string; mes: string; ocupacao: number; faltam: number };

/** Meses à frente em que as reservas já ocupam ≥ 85% da frota de hoje: comprar/alugar carro antes de lotar. */
export function alertasFalta(linhas: PaceRow[], hoje: string, limite = APERTADO): Alerta[] {
  const acc = new Map<string, { vend: number; cap: number; pico: number }>();
  for (const r of linhas) {
    if (r.d <= hoje || !r.f) continue;
    const k = `${r.c}|${r.d.slice(0, 7)}`;
    const a = acc.get(k) ?? { vend: 0, cap: 0, pico: 0 };
    a.vend += Math.min(r.a.length, r.f);
    a.cap += r.f;
    a.pico = Math.max(a.pico, r.a.length - r.f);
    acc.set(k, a);
  }
  return [...acc.entries()]
    .map(([k, a]) => {
      const [cat, mes] = k.split("|") as [string, string];
      return { cat, mes, ocupacao: a.vend / a.cap, faltam: Math.max(0, a.pico) };
    })
    .filter((a) => a.ocupacao >= limite || a.faltam > 0)
    .sort((a, b) => a.mes.localeCompare(b.mes) || b.ocupacao - a.ocupacao);
}

export type Veredito = "comprar" | "comprar-risco" | "vender" | "preco" | "manter" | "novo";

/** Mínimo de meses com frota no histórico para dar veredito (categoria recém-chegada não tem base). */
export const MESES_MIN_HISTORICO = 6;
/** Lucro mínimo por ano do próximo carro para recomendar compra: abaixo disso é empate, não decisão (+US$ 49 num carro de 30 mil). */
export const LUCRO_MIN_COMPRA = 1000;

export type Decisao = {
  cat: string;
  veredito: Veredito;
  /** Carros a comprar (+) ou vender (−) no plano. */
  carros: number;
  /** Lucro por ano do próximo carro comprado, por cenário. */
  lucroCompra: Record<Cenario, number>;
  /** Custo/mês até o qual comprar o próximo carro ainda dá lucro (pior e último ano). null = não dá nem de graça. */
  viradaPior: number | null;
  viradaUltimo: number | null;
  /** Vender 1: faturamento que deixa de entrar por ano, por cenário, × custo de manter um carro usado por ano. */
  perdaVenda: Record<Cenario, number>;
  custoManter: number;
  /** Meses de 2026 (0–11) com 90%+ de ocupação e a média do ano. */
  cheios: number[];
  ocupMedia: number | null;
  mesesHistorico: number;
};

/**
 * Custo de manter um carro que já é da frota: custo fixo do ano + quanto o usado desvaloriza no ano (% do preço de um novo).
 * Vender evita isso; a depreciação de carro novo não entra (exagerava o custo de manter).
 */
export const custoManter = (c: Custos) =>
  c.custoMes * 12 + (c.preco * (c.desvalUsadoPct ?? 0)) / 100;

/**
 * Veredito por categoria (decidido com o usuário em 15/12/2026):
 *  - novo: menos de 6 meses de histórico (ex.: Luxury, comprado em nov/2026);
 *  - comprar: o próximo carro dá lucro (≥ US$ 1.000/ano) mesmo no pior ano;
 *  - comprar-risco: só dá lucro se 2027 repetir 2026 (último ano);
 *  - vender: mesmo no MELHOR ano, tirar 1 carro perde menos faturamento do que ele custa para manter;
 *  - preco: lotou em algum mês de 2026, mas carro a mais não se paga → diária/carro alugado nos picos;
 *  - manter: o resto.
 * Plano: compra um carro por vez onde o próximo dá mais lucro (pior ano nos "comprar", último nos "comprar-risco") até o lucro
 * acabar ou o orçamento; vende um por vez enquanto o próximo vendido ainda economiza no melhor ano (no máximo 1/3 da categoria).
 */
export function decidir(
  ctx: { h: Historico; cats: string[]; refs: Map<string, Referencia>; frota: Map<string, number> },
  custos: (cat: string) => Custos,
  pr: Premissas,
  orcamento: number | null,
): Decisao[] {
  const ganho = (cat: string, extra: number, c: Cenario) =>
    proximoCarro(ctx.h, cat, ctx.refs.get(cat)!, ctx.frota.get(cat)!, extra, pr, c);
  const perda = (cat: string, vendidos: number, c: Cenario) => {
    const f = ctx.frota.get(cat)!;
    const ref = ctx.refs.get(cat)!;
    return (
      projetar(ctx.h, cat, ref, f, { extra: -vendidos, entrada: 1 }, pr).ano[c] -
      projetar(ctx.h, cat, ref, f, { extra: -(vendidos + 1), entrada: 1 }, pr).ano[c]
    );
  };
  const porCenario = (f: (c: Cenario) => number) =>
    Object.fromEntries(CENARIOS.map((c) => [c, f(c)])) as Record<Cenario, number>;
  const out = ctx.cats.map((cat): Decisao => {
    const cu = custos(cat);
    const deprecNovo = (cu.preco * (1 - cu.revendaPct / 100)) / Math.max(1, cu.anosUso);
    const g = porCenario((c) => ganho(cat, 0, c));
    const lucroCompra = porCenario((c) => retorno(g[c], cu).lucroAno);
    const perdaVenda = porCenario((c) => perda(cat, 0, c));
    const manter = custoManter(cu);
    const virada = (c: Cenario) => (g[c] > deprecNovo ? (g[c] - deprecNovo) / 12 : null);
    const ocup = Array.from({ length: 12 }, (_, i) => lerMes(ctx.h, cat, 2026, i + 1).ocupacao);
    const validas = ocup.filter((o): o is number => o != null);
    const ocupMedia = validas.length ? validas.reduce((s, x) => s + x, 0) / validas.length : null;
    const cheios = ocup.flatMap((o, i) => (o != null && o >= 0.9 ? [i] : []));
    const mesesHistorico = ANOS.reduce(
      (s, ano) =>
        s +
        Array.from({ length: 12 }, (_, i) => lerMes(ctx.h, cat, ano, i + 1).porVeiculo).filter(
          (v) => v != null,
        ).length,
      0,
    );
    const veredito: Veredito =
      mesesHistorico < MESES_MIN_HISTORICO
        ? "novo"
        : lucroCompra.pior >= LUCRO_MIN_COMPRA
          ? "comprar"
          : lucroCompra.ultimo >= LUCRO_MIN_COMPRA
            ? "comprar-risco"
            : ctx.frota.get(cat)! > 1 && perdaVenda.melhor < manter
              ? "vender"
              : cheios.length
                ? "preco"
                : "manter";
    return {
      cat,
      veredito,
      carros: 0,
      lucroCompra,
      viradaPior: virada("pior"),
      viradaUltimo: virada("ultimo"),
      perdaVenda,
      custoManter: manter,
      cheios,
      ocupMedia,
      mesesHistorico,
    };
  });
  let gasto = 0;
  for (let passo = 0; passo < 100; passo++) {
    let melhor: { d: Decisao; lucro: number } | null = null;
    for (const d of out) {
      if (d.veredito !== "comprar" && d.veredito !== "comprar-risco") continue;
      const cu = custos(d.cat);
      if (orcamento != null && gasto + cu.preco > orcamento) continue;
      const c: Cenario = d.veredito === "comprar" ? "pior" : "ultimo";
      const lucro = retorno(ganho(d.cat, d.carros, c), cu).lucroAno;
      if (lucro >= LUCRO_MIN_COMPRA && (!melhor || lucro > melhor.lucro)) melhor = { d, lucro };
    }
    if (!melhor) break;
    melhor.d.carros++;
    gasto += custos(melhor.d.cat).preco;
  }
  for (const d of out) {
    if (d.veredito !== "vender") continue;
    const max = Math.max(1, Math.floor(ctx.frota.get(d.cat)! / 3));
    while (-d.carros < max && perda(d.cat, -d.carros, "melhor") < d.custoManter) d.carros--;
  }
  return out;
}

export type ReservaMedia = { ano: number; ticket: number; dias: number };

/**
 * Valor e dias médios de uma reserva em cada mês (0–11), do ano fechado mais recente que tem reserva naquele mês: é o que
 * converte faturamento em meta comercial (reservas = faturamento ÷ valor médio; diárias = reservas × dias médios).
 * Criação: rack rate pela data de criação; retirada: rack ou total price pela data de retirada.
 */
export function reservaMedia(
  reservas: ReservaCriada[],
  modo: Modo,
  total: boolean,
  cats: string[],
  hoje: string,
): (ReservaMedia | null)[] {
  const mesAberto = hoje.slice(0, 7);
  const ok = new Set(cats);
  const acc = new Map<string, { n: number; v: number; d: number }>();
  for (const r of reservas) {
    const k = (modo === "criacao" ? r.created_at : r.pick_up_at)?.slice(0, 7);
    if (!k || k >= mesAberto || !r.car_category || !ok.has(r.car_category)) continue;
    const a = acc.get(k) ?? { n: 0, v: 0, d: 0 };
    a.n++;
    a.v += (total ? r.total_amount : r.rack_rate) ?? 0;
    a.d += r.rental_days ?? 0;
    acc.set(k, a);
  }
  return Array.from({ length: 12 }, (_, i) => {
    for (const ano of [...ANOS].reverse()) {
      const a = acc.get(chave(ano, i + 1));
      if (a && a.n && a.d) return { ano, ticket: a.v / a.n, dias: a.d / a.n };
    }
    return null;
  });
}
