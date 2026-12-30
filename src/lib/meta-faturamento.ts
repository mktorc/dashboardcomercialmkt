/**
 * Meta de faturamento da data (definida com o comercial em 11/12):
 *  - META: passar o faturamento por veículo do melhor ano (o ano que a esperada já escolhe pela janela de 7 dias).
 *  - PREVISÃO: quanto ainda vai entrar até a retirada, pela curva do ano que está vendendo mais parecido com este ano
 *    (comparada na mesma janela de 7 dias, em 5 momentos: hoje e 15/30/60/90 dias atrás). Se os dois anos estão quase empatados
 *    na parecença, usa a média dos dois.
 *  - Faturamento previsto = o que já está reservado (preço pago real) + o que ainda entra × diária paga de hoje (tarifa × fator pago).
 */
import {
  activeAt,
  addDays,
  histFleet,
  PERIODOS_ANTERIORES,
  REF_FROTA_MIN,
  referenceDates,
  revenueRow,
  soldAt,
  windowAnalysis,
  type PaceModel,
  type PaceRow,
} from "./occupancy-pace";

/** Momentos (dias além da antecedência de hoje) em que as curvas são comparadas. */
export const PARECENCA_MOMENTOS = [0, 15, 30, 60, 90];
/** Diferença de parecença (fração de ocupação, média dos momentos) abaixo da qual os anos empatam: usa a média. */
export const PARECENCA_EMPATE = 0.03;
/** "No alvo": faturamento previsto entre 95% e 105% da meta. Acima disso passa; abaixo, não chega. */
export const META_TOLERANCIA = 0.05;
/** Fator pago ÷ tarifa quando a categoria não tem amostra. */
export const FATOR_PAGO_PADRAO = 0.87;

/** Mudança mínima (US$) para sugerir Subir: abaixo disso não muda resultado nem vale o trabalho. */
export const SUBIR_MIN_USD = 8;
/** Semanas comparadas mínimas para confiar na sensibilidade da categoria. */
export const ELASTICIDADE_MIN_SEMANAS = 150;
/** A sensibilidade só vale se as 7 contagens (semana começando em cada dia) ficam dentro desta diferença e todas negativas. */
export const ELASTICIDADE_MAX_VARIACAO = 0.35;
/** Teto pelo que o cliente já pagou: este percentil da diária paga (os 10% mais caros), no mesmo mês e faixa de antecedência. */
export const TETO_PERCENTIL = 0.9;
const TETO_MIN_RESERVAS = 15;
/** Maior Subir numa mudança só (o que faltar vem na próxima, depois de a venda reagir). */
export const SUBIR_MAX_PCT = 25;

/** Sensibilidade a preço e teto de diária paga de uma categoria (medidos nas reservas das datas já passadas). */
export type PerfilPreco = {
  /** % de vendas por % de preço (negativo; ex.: −0,4 = subir 10% derruba as vendas ~4%). null quando a medida não é estável. */
  elasticidade: number | null;
  /** Semanas comparadas e a variação entre as 7 contagens (para mostrar a confiança). */
  semanas: number;
  variacao: number | null;
  /** Diária paga dos 10% mais caros: chave "mês" (1–12) ou "mês|faixa de antecedência". */
  tetoPago: Map<string, number>;
};

const FAIXAS_ANTEC = [14, 30, 60, 120, Infinity];
const faixaAntec = (a: number) => FAIXAS_ANTEC.findIndex((x) => a <= x);

/** O que a medida usa de cada reserva (ver Reserva em demanda-preco). */
export type ReservaPreco = {
  categoria: string;
  mes: string;
  criada: string;
  antecedencia: number;
  dias: number;
  rack: number;
  desconto: number;
};

/**
 * Sensibilidade a preço e teto por categoria, a partir das reservas (diária paga = (rack − desconto) ÷ dias, sem taxas nem extras).
 * As reservas de cada mês de retirada × faixa de antecedência são agrupadas pela semana da compra; semanas que venderam mais caro que
 * a média do grupo são comparadas com as mais baratas (regressão log-log das diárias vendidas no preço mediano da semana, desvios da
 * média do grupo). Tende a subestimar a reação (o preço costuma subir quando a demanda já está alta): é o mínimo de reação.
 */
export function perfisPreco(reservas: ReservaPreco[]): Map<string, PerfilPreco> {
  const porCat = new Map<string, { p: number; r: ReservaPreco; dia: number }[]>();
  for (const r of reservas) {
    if (!(r.dias > 0) || r.antecedencia < 0) continue;
    const p = (r.rack - r.desconto) / r.dias;
    if (!(p > 0)) continue;
    const l = porCat.get(r.categoria) ?? [];
    l.push({ p, r, dia: Math.floor(Date.parse(`${r.criada.slice(0, 10)}T00:00:00Z`) / 86400000) });
    porCat.set(r.categoria, l);
  }
  const out = new Map<string, PerfilPreco>();
  for (const [c, l] of porCat) {
    // Sensibilidade: a mesma regressão com a semana começando em cada um dos 7 dias; só vale se as 7 concordam.
    const medidas: { e: number; n: number }[] = [];
    for (let off = 0; off < 7; off++) {
      const grupos = new Map<string, Map<number, { precos: number[]; n: number }>>();
      for (const { p, r, dia } of l) {
        const gk = `${r.mes}|${faixaAntec(r.antecedencia)}`;
        const sem = Math.floor((dia + off) / 7);
        let g = grupos.get(gk);
        if (!g) grupos.set(gk, (g = new Map()));
        const w = g.get(sem) ?? { precos: [], n: 0 };
        w.precos.push(p);
        w.n += r.dias;
        g.set(sem, w);
      }
      let sxx = 0;
      let sxy = 0;
      let n = 0;
      for (const g of grupos.values()) {
        if (g.size < 4) continue;
        const rows = [...g.values()].map((w) => {
          const o = [...w.precos].sort((x, y) => x - y);
          const h = o.length >> 1;
          const med = o.length % 2 ? o[h]! : (o[h - 1]! + o[h]!) / 2;
          return [Math.log(med), Math.log(w.n)] as [number, number];
        });
        const mx = rows.reduce((a, [x]) => a + x, 0) / rows.length;
        const my = rows.reduce((a, [, y]) => a + y, 0) / rows.length;
        for (const [x, y] of rows) {
          sxx += (x - mx) ** 2;
          sxy += (x - mx) * (y - my);
          n++;
        }
      }
      if (sxx > 0) medidas.push({ e: sxy / sxx, n });
    }
    const es = medidas.map((m) => m.e);
    const semanas = medidas.length ? Math.min(...medidas.map((m) => m.n)) : 0;
    const variacao = es.length === 7 ? Math.max(...es) - Math.min(...es) : null;
    const elasticidade =
      variacao != null &&
      variacao <= ELASTICIDADE_MAX_VARIACAO &&
      semanas >= ELASTICIDADE_MIN_SEMANAS &&
      es.every((e) => e < 0)
        ? es.reduce((a, b) => a + b, 0) / es.length
        : null;
    // Teto: diária dos 10% mais caros no mês × faixa de antecedência (e no mês inteiro, para faixas com pouca amostra).
    const precos = new Map<string, number[]>();
    for (const { p, r } of l) {
      const m = Number(r.mes.slice(5, 7));
      for (const k of [`${m}`, `${m}|${faixaAntec(r.antecedencia)}`]) {
        const v = precos.get(k) ?? [];
        v.push(p);
        precos.set(k, v);
      }
    }
    const tetoPago = new Map<string, number>();
    for (const [k, ps] of precos) {
      if (ps.length < TETO_MIN_RESERVAS) continue;
      const o = [...ps].sort((x, y) => x - y);
      tetoPago.set(k, o[Math.min(o.length - 1, Math.floor(TETO_PERCENTIL * o.length))]!);
    }
    out.set(c, { elasticidade, semanas, variacao, tetoPago });
  }
  return out;
}

export type SinalMeta = "passa" | "alvo" | "abaixo";

export type MetaFaturamento = {
  /** Ano da meta (maior faturamento por veículo) e o faturamento dele (US$ por carro por dia). */
  anoMeta: string;
  revMeta: number;
  /** Ocupação final do ano da meta (fração): separa "faturou menos por carro vendido" de "vai vender menos carros". */
  occMeta?: number | null;
  /** Ano usado na previsão; null quando os dois empatam na parecença (média dos dois). */
  anoParecido: string | null;
  /** Ocupação que ainda costuma entrar daqui até a retirada (fração). */
  entra: number;
  occAtual: number;
  occPrevista: number;
  /**
   * Procura em fração da frota, sem o limite dela: acima de 1 = vai faltar carro (não é ocupação). Conta o que ainda entra pelo
   * MENOR entre % da frota e nº de carros do ano parecido: com a frota maior hoje, 3 de 13 carros não viram 4 de 17.
   */
  occLivre: number;
  /** Carros da categoria na data. */
  frota: number;
  /** Sensibilidade a preço da categoria (null: medida instável) e teto de tarifa (diária dos 10% mais caros ÷ fator pago). */
  elasticidade: number | null;
  tetoTarifa: number | null;
  /** Faturamento já reservado por veículo e diária paga de hoje. */
  revJa: number;
  diariaPaga: number;
  revPrevista: number;
  /** Ocupação final necessária para empatar com a meta no preço de hoje (pode passar de 100%: não dá só com volume). */
  occNecessaria: number;
  /** revPrevista ÷ revMeta. */
  razao: number;
  sinal: SinalMeta;
};

const media = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const diasEntre = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export const sinalMeta = (razao: number): SinalMeta =>
  razao >= 1 + META_TOLERANCIA ? "passa" : razao >= 1 - META_TOLERANCIA ? "alvo" : "abaixo";

/**
 * Meta e previsão de uma data × categoria (uma linha). null em evento, sem ano de meta com faturamento ou sem tarifa.
 * Com `ate`, a previsão para nesse dia em vez de ir até a retirada (o que costuma entrar entre `base` e `ate`).
 */
export function metaFaturamento(
  model: PaceModel,
  row: PaceRow,
  base: string,
  tarifa: number | null,
  fatorPago: number | null,
  perfil?: PerfilPreco | null,
  ate?: string,
): MetaFaturamento | null {
  const date = row.d;
  const { cal, de } = model.payload;
  // Feriado móvel (Carnaval, Semana Santa…): compara com a MESMA posição do feriado nos anos anteriores (referenceDates),
  // como a esperada já faz; dia comum: o mesmo dia da semana 1 e 2 anos antes.
  const ehEvento = !!(cal[date]?.[1] && cal[date]?.[2] != null);
  if (tarifa == null || !(tarifa > 0) || !(row.f > 0)) return null;
  const lead = Math.max(0, diasEntre(base, date));
  const { janela } = windowAnalysis(model, [row], date, base);
  const esc = janela.escolhido;
  if (!esc || janela.frotaPequena || esc.revMedio == null || !(esc.revMedio > 0)) return null;

  // Referências de cada dia da janela, por ano (chave) e a data histórica.
  const refsDe = (w: string): { k: string; ano: string; hd: string }[] =>
    ehEvento
      ? referenceDates(model, w, base)
          .datas.slice(0, PERIODOS_ANTERIORES.length)
          .map((hd) => ({ k: hd.slice(0, 4), ano: hd.slice(0, 4), hd }))
      : PERIODOS_ANTERIORES.map((n) => ({
          k: String(n),
          ano: addDays(date, -n).slice(0, 4),
          hd: addDays(w, -n),
          // Mesma regra da esperada: dia comum não usa feriado como referência.
        })).filter((r) => !(cal[r.hd]?.[1] && cal[r.hd]?.[2] != null));
  const chaves = new Map<string, string>();
  for (const w of janela.dias) for (const r of refsDe(w)) chaves.set(r.k, r.ano);
  // Parecença e "o que ainda entra" de cada ano, na janela de 7 dias.
  const anos = [...chaves]
    .map(([k, ano]) => {
      const dist: number[] = [];
      const entra: number[] = [];
      const carros: number[] = [];
      for (const w of janela.dias) {
        const cur = model.byKey.get(`${w}|${row.c}`);
        const hd = refsDe(w).find((r) => r.k === k)?.hd;
        if (!hd) continue;
        const h = model.byKey.get(`${hd}|${row.c}`);
        if (!cur || !h || !(cur.f > 0) || !(histFleet(h) > 0)) continue;
        if (histFleet(h) < REF_FROTA_MIN * cur.f) continue;
        const lw = Math.max(0, diasEntre(base, w));
        if (addDays(hd, -lw) < de) continue;
        const fh = histFleet(h);
        // Ocupação limitada a 100% (diárias além da frota cadastrada não contam).
        const fim = ate ? Math.max(0, diasEntre(ate, w)) : 0;
        const e = Math.min(1, activeAt(h, fim) / fh) - Math.min(1, activeAt(h, lw) / fh);
        entra.push(e);
        carros.push(e * fh);
        for (const o of PARECENCA_MOMENTOS) {
          const L = lw + o;
          if (addDays(hd, -L) < de || addDays(w, -L) < de) continue;
          dist.push(
            Math.abs(Math.min(1, activeAt(cur, L) / cur.f) - Math.min(1, activeAt(h, L) / fh)),
          );
        }
      }
      return { ano, dist: media(dist), entra: media(entra), carros: media(carros) };
    })
    .filter(
      (a): a is { ano: string; dist: number; entra: number; carros: number } =>
        a.dist != null && a.entra != null && a.carros != null,
    );
  if (!anos.length) return null;
  anos.sort((a, b) => a.dist - b.dist);
  const empate = anos.length > 1 && anos[1]!.dist - anos[0]!.dist < PARECENCA_EMPATE;
  const entra = Math.max(0, empate ? (anos[0]!.entra + anos[1]!.entra) / 2 : anos[0]!.entra);
  const carros = Math.max(0, empate ? (anos[0]!.carros + anos[1]!.carros) / 2 : anos[0]!.carros);

  const occAtual = Math.min(1, soldAt(row, lead) / row.f);
  const occPrevista = Math.min(1, occAtual + entra);
  const revJa = (revenueRow(row, lead)?.v ?? 0) / row.f;
  const diariaPaga = tarifa * (fatorPago ?? FATOR_PAGO_PADRAO);
  const revPrevista = revJa + Math.max(0, occPrevista - occAtual) * diariaPaga;
  const revMeta = esc.revMedio;
  const razao = revPrevista / revMeta;
  const fator = fatorPago ?? FATOR_PAGO_PADRAO;
  const mes = Number(date.slice(5, 7));
  const teto = perfil?.tetoPago.get(`${mes}|${faixaAntec(lead)}`) ?? perfil?.tetoPago.get(`${mes}`);
  return {
    // Só a falta de carro usa a conta prudente; a previsão fica no % (no histórico, erra −0,1 carro em média; em carros, −1,8).
    occLivre: occAtual + Math.min(entra, carros / row.f),
    frota: row.f,
    elasticidade: perfil?.elasticidade ?? null,
    tetoTarifa: teto != null ? Math.round(teto / fator) : null,
    anoMeta: esc.label,
    revMeta,
    occMeta: esc.occFinalMedia,
    anoParecido: empate ? null : anos[0]!.ano,
    entra,
    occAtual,
    occPrevista,
    revJa,
    diariaPaga,
    revPrevista,
    occNecessaria: occAtual + Math.max(0, revMeta - revJa) / diariaPaga,
    razao,
    sinal: sinalMeta(razao),
  };
}

const p100 = (x: number) => `${Math.round(x * 100)}%`;
const usd = (x: number) => `US$ ${Math.round(x)}`;

/** Frase da meta, com os números: previsão, curva usada e a comparação com o melhor ano. */
export function textoMeta(m: MetaFaturamento): string {
  const curva = m.anoParecido
    ? `vendendo parecido com ${m.anoParecido}`
    : "média de 2 anos (curvas empatadas)";
  const fim =
    m.sinal === "passa"
      ? "passa o melhor ano"
      : m.sinal === "alvo"
        ? "no alvo do melhor ano"
        : m.occNecessaria > 1
          ? "não chega no melhor ano nem lotando, no preço de hoje"
          : `não chega no melhor ano (precisaria terminar em ${p100(m.occNecessaria)})`;
  return `Previsão: termina em ${p100(m.occPrevista)} (${curva}, +${Math.round(m.entra * 100)} p.p. até a data) → ${usd(m.revPrevista)}/carro/dia contra ${usd(m.revMeta)} de ${m.anoMeta} (${Math.round(m.razao * 100)}%): ${fim}`;
}

/** Carros inteiros que faltariam para atender a procura prevista. */
const carrosFaltando = (m: MetaFaturamento) =>
  Math.max(0, Math.floor((m.occLivre - 1) * m.frota + 1e-9));

/**
 * Tarifa sugerida para Subir (ocupação à frente do melhor ano). O teto não trava: só define o tamanho do primeiro salto.
 *  - Vai faltar carro (pelo menos 1 inteiro):
 *     · categoria com sensibilidade estável: sobe o quanto ela diz que a sobra some (sobra ÷ |sensibilidade|);
 *     · senão: vai até o que o cliente já pagou (10% mais caros, mesmo mês e antecedência) ou até o mercado, o que for maior.
 *  - O que passa do degrau não leva o preço além de `limiteMercado` (mercado confiável + 30%).
 *  - Sempre pelo menos o degrau do adiantamento (8/10/15%) e US$ 8; no máximo 25% de uma vez. Na rodada seguinte, se a venda
 *    continuar à frente, sobe de novo (mesmo acima do teto e do mercado).
 */
export function tarifaSubir(
  m: MetaFaturamento,
  tarifa: number,
  degrauPct: number,
  mercado: number | null = null,
  limiteMercado: number | null = null,
): {
  valor: number;
  pct: number;
  porque: "sensibilidade" | "teto" | "mercado" | "degrau";
  /** O preço do mercado encurtou o aumento. */
  mercadoSegurou: boolean;
} {
  const base = tarifa * (1 + degrauPct / 100);
  const sobra = m.occLivre - 1;
  let alvo = base;
  let porque: "sensibilidade" | "teto" | "mercado" | "degrau" = "degrau";
  if (carrosFaltando(m) >= 1) {
    if (m.elasticidade != null) {
      const v = tarifa * (1 + sobra / Math.abs(m.elasticidade));
      if (v > alvo) [alvo, porque] = [v, "sensibilidade"];
    } else {
      const t = m.tetoTarifa ?? 0;
      const mk = mercado ?? 0;
      if (Math.max(t, mk) > alvo) [alvo, porque] = t >= mk ? [t, "teto"] : [mk, "mercado"];
    }
  }
  const max = Math.max(base, tarifa * (1 + SUBIR_MAX_PCT / 100));
  const mercadoSegurou =
    limiteMercado != null && Math.min(alvo, max) > Math.max(base, limiteMercado);
  if (mercadoSegurou) alvo = Math.max(base, limiteMercado!);
  const bruto = Math.max(Math.min(alvo, max), tarifa + SUBIR_MIN_USD);
  // % inteiro (a fila agrupa as datas pelo %), arredondado para cima: o valor final nunca fica abaixo de US$ 8 de aumento.
  let pct = Math.ceil((bruto / tarifa - 1) * 100 - 1e-9);
  while (Math.round(tarifa * (1 + pct / 100)) - tarifa < SUBIR_MIN_USD - 0.5) pct++;
  return { valor: Math.round(tarifa * (1 + pct / 100)), pct, porque, mercadoSegurou };
}

/** Frase do Subir com os números que definiram o tamanho. */
export function textoSubir(
  m: MetaFaturamento,
  tarifa: number,
  r: ReturnType<typeof tarifaSubir>,
): string {
  const de = `de ${usd(tarifa)} a ${usd(r.valor)} (+${r.pct}%)`;
  const max = r.pct >= SUBIR_MAX_PCT ? `; o máximo de uma vez é ${SUBIR_MAX_PCT}%` : "";
  const faltam = carrosFaltando(m);
  const sobra = `Procura maior que a frota: pelo ritmo, faltariam ~${faltam} ${faltam === 1 ? "carro" : "carros"} para atender todos`;
  if (r.mercadoSegurou)
    return `${sobra}. Subir ${de} e parar aí: mais do que isso ficaria muito acima do mercado`;
  if (r.porque === "sensibilidade")
    return `${sobra}: subir 10% derruba as vendas ~${Math.round(Math.abs(m.elasticidade!) * 10)}% nesta categoria, dá para ir ${de}${max}`;
  if (r.porque === "teto")
    return `${sobra}: subir até o que os 10% que mais pagaram já pagaram nesta época, ${de}${max}`;
  if (r.porque === "mercado")
    return `${sobra}: o mercado está mais caro, subir até ele, ${de}${max}`;
  return `Vendendo à frente do melhor ano: subir ${de}. Se continuar à frente, sobe de novo na próxima rodada`;
}

/**
 * Ocupação NO RITMO do melhor ano, mas faturamento previsto abaixo dele (pedido do comercial em 12/12): vender a mesma quantidade
 * faturando menos é diária baixa, e os carros livres sobem um pouco. Só quando a falta vem mesmo da diária:
 *  - "subir": cobramos menos por carro do que o melhor ano cobrou e nada pede para baixar;
 *  - "esgotada": não há carro livre;
 *  - "menos-carros": a previsão é terminar com menos carros do que aquele ano; preço maior afastaria ainda mais venda;
 *  - "diaria-ok": a diária de hoje já está no nível daquele ano (a falta vem de reservas antigas ou de um carro a menos);
 *  - "mercado" / "historico": já estamos acima do mercado ou da nossa melhor faixa, e a venda está só no ritmo.
 */
export type CasoNoRitmo =
  "subir" | "esgotada" | "menos-carros" | "diaria-ok" | "mercado" | "historico";
export type NoRitmo = { caso: CasoNoRitmo; pct: number; diariaMelhorAno: number };

/** Diferença de carros no fim que ainda conta como "mesma quantidade": 5% da frota ou 1 carro, o que for maior (como no ritmo). */
const MESMOS_CARROS = 0.05;

export function analisarNoRitmo(
  m: MetaFaturamento,
  x: {
    tarifa: number;
    vagos: number;
    /** Maior aumento de uma vez e menor mudança que vale a pena (%). */
    passoPct: number;
    minPct: number;
    maisCaroQueMercado: boolean;
    acimaDoHistorico: boolean;
  },
): NoRitmo | null {
  if (m.sinal !== "abaixo" || m.occMeta == null || !(m.occMeta > 0) || !(m.diariaPaga > 0))
    return null;
  const diariaMelhorAno = m.revMeta / m.occMeta;
  // Até a diária do melhor ano, sem passar dela; no máximo um passo por vez.
  const pct = Math.min(x.passoPct, Math.floor((diariaMelhorAno / m.diariaPaga - 1) * 100 + 1e-9));
  const menos = (m.occMeta - m.occPrevista) * m.frota;
  const caso: CasoNoRitmo =
    x.vagos <= 0
      ? "esgotada"
      : menos > Math.max(1, m.frota * MESMOS_CARROS) + 1e-9
        ? "menos-carros"
        : pct < x.minPct
          ? "diaria-ok"
          : x.maisCaroQueMercado
            ? "mercado"
            : x.acimaDoHistorico
              ? "historico"
              : "subir";
  return { caso, pct: caso === "subir" ? pct : 0, diariaMelhorAno };
}

/** Frase do caso "no ritmo, faturando menos", com os números da data. */
export function textoNoRitmo(m: MetaFaturamento, r: NoRitmo): string {
  const diarias = `${usd(m.diariaPaga)} por carro alugado contra ${usd(r.diariaMelhorAno)} em ${m.anoMeta}`;
  const menos = (m.occMeta! - m.occPrevista) * m.frota;
  switch (r.caso) {
    case "subir":
      return `Vendendo no ritmo de ${m.anoMeta}, mas mais barato: ${diarias}`;
    case "esgotada":
      return `Todos os carros já estão reservados, com faturamento abaixo de ${m.anoMeta}: não há carro livre para vender mais caro`;
    case "menos-carros":
      return `Está no ritmo hoje, mas a previsão é terminar com ${Math.round(menos)} ${Math.round(menos) === 1 ? "carro" : "carros"} a menos que ${m.anoMeta}. Subir o preço afastaria mais venda`;
    case "diaria-ok":
      return menos > 0.5
        ? `A diária já está no nível de ${m.anoMeta} (${diarias}). O que falta é vender mais 1 carro, não subir o preço`
        : `A diária já está no nível de ${m.anoMeta} (${diarias}). A diferença vem das reservas já feitas, que saíram mais baratas`;
    case "mercado":
      return `Cobramos menos que em ${m.anoMeta} (${diarias}), mas já somos mais caros que o mercado e a venda está só no ritmo. Subir agora pode travar a venda`;
    case "historico":
      return `Cobramos menos que em ${m.anoMeta} (${diarias}), mas a tarifa já está acima da faixa que mais rendeu nesta época`;
  }
}
