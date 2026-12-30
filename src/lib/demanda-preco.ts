/**
 * Aba "Demanda & Preço" (Precificação): Orlando, com foco em preço.
 * Porta as regras de analise-demanda/ (Python, config.yaml) para rodar no navegador sobre as tabelas
 * `reservations` e `ntto_chegadas`. Mantenha as duas implementações com as mesmas regras.
 *
 * - Orlando = lojas da região Orlando no cadastro (inclui TPA). Reservas sem loja ficam fora.
 * - Demanda = confirmed + cancelled-paid. Locações pagas = total > 0 (cortesias contam no volume, não no preço).
 * - ADR = rack (locação já com desconto, sem taxas e extras) ÷ diárias, só nas pagas.
 * - Data da reserva = created_at do HQ, no horário de Orlando. Retirada: horário do HQ como está.
 */
import { unirCategoria } from "./categoria";

export const CFG = {
  lojasOrlando: [1, 4, 5, 7, 8, 9, 11, 12],
  statusDemanda: ["confirmed", "cancelled-paid"],
  // Fora da análise: não é categoria da nossa frota (poucas reservas avulsas).
  categoriasExcluidas: ["Extra"],
  inicioConfiavel: "2023-08", // HQ em implantação antes disso (migração em 01/07/2023)
  anosExcluidos: [2020, 2021],
  faixas: [
    { rotulo: "0–7", de: 0, ate: 7 },
    { rotulo: "8–30", de: 8, ate: 30 },
    { rotulo: "31–60", de: 31, ate: 60 },
    { rotulo: "61–90", de: 61, ate: 90 },
    { rotulo: "90+", de: 91, ate: Infinity },
  ],
  horizonteMeses: 6,
  anosHistorico: 2,
  minBase: 10,
  gatilhos: {
    fecharEntrada: { indiceMin: 1.3, pickupMin: 1.0 },
    shareCaindo: { meses: 2 },
    pickupAbaixo: { dias: 30, tolerancia: 0.1 },
    subirPreco: { pickupMin: 1.0, adrMax: 0.98 },
    ultimaHora: { minReservas: 10 },
  },
} as const;

export const TODAS = "Todas";

export type ReservaRow = {
  reservation_id: string | null;
  created_at: string;
  pick_up_at: string | null;
  status: string;
  car_category: string | null;
  rental_days: number;
  total_amount: number;
  rack_rate: number | null;
  discount_amount: number;
  pick_up_location_id: number | null;
  /** Última mudança avisada pelo HQ. */
  webhook_at?: string | null;
};

/** Reservas da base com as que mudaram depois dela por cima: a mudada troca de lugar com a antiga, a nova entra no fim. */
export function juntarMudancas(base: ReservaRow[], mudadas: ReservaRow[]): ReservaRow[] {
  const novas = new Map(mudadas.map((r) => [r.reservation_id, r]));
  const out = base.map((r) => {
    const n = novas.get(r.reservation_id);
    novas.delete(r.reservation_id);
    return n ?? r;
  });
  return [...out, ...novas.values()];
}

/** A partir de quando buscar mudanças: 5 min antes da última da base, que é lida em páginas enquanto o HQ continua avisando. */
export function desdeQuando(base: ReservaRow[]): string {
  const ultima = Math.max(0, ...base.map((r) => (r.webhook_at ? Date.parse(r.webhook_at) : 0)));
  return new Date(Math.max(0, ultima - 5 * 60_000)).toISOString();
}

export type NttoRow = {
  mes: string; // AAAA-MM-01
  orlando: number | null;
  florida: number | null;
  preliminar: boolean;
};

export type Reserva = {
  id: string;
  categoria: string;
  mes: string; // AAAA-MM da retirada
  retirada: string; // AAAA-MM-DD
  criada: string; // AAAA-MM-DDTHH:mm no horário de Orlando
  antecedencia: number;
  dias: number;
  rack: number;
  desconto: number;
  paga: boolean;
  usarPickup: boolean;
};

const DIA = 86400000;
const fmtNY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Data/hora no horário de Orlando como "AAAA-MM-DDTHH:mm". */
export function horaNY(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const p = Object.fromEntries(fmtNY.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p["year"]}-${p["month"]}-${p["day"]}T${p["hour"]}:${p["minute"]}`;
}

const diaMs = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
export const somaMes = (mes: string, n: number) => {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};
/** Mesma data/hora um ano antes (29/02 vira 28/02). */
export const anoAntes = (dt: string, anos = 1) => {
  const y = Number(dt.slice(0, 4)) - anos;
  const resto = dt.slice(4);
  return resto.startsWith("-02-29") ? `${y}-02-28${resto.slice(6)}` : `${y}${resto}`;
};

/** Reservas de demanda em Orlando, prontas para as análises. */
export function prepararReservas(rows: ReservaRow[]): Reserva[] {
  const lojas = new Set<number>(CFG.lojasOrlando);
  const out: Reserva[] = [];
  for (const r of rows) {
    if (!r.pick_up_at || r.pick_up_location_id == null || !lojas.has(r.pick_up_location_id))
      continue;
    if (!(CFG.statusDemanda as readonly string[]).includes(r.status)) continue;
    if ((CFG.categoriasExcluidas as readonly string[]).includes(r.car_category ?? "")) continue;
    const retirada = r.pick_up_at.slice(0, 10);
    const criada = horaNY(r.created_at);
    const antecedencia = Math.round((diaMs(retirada) - diaMs(criada)) / DIA);
    out.push({
      id: String(r.reservation_id ?? ""),
      categoria: unirCategoria(r.car_category) ?? "(sem categoria)",
      mes: retirada.slice(0, 7),
      retirada,
      criada,
      antecedencia,
      dias: Number(r.rental_days) || 0,
      rack: Number(r.rack_rate) || 0,
      desconto: Number(r.discount_amount) || 0,
      paga: Number(r.total_amount) > 0,
      usarPickup: antecedencia >= 0,
    });
  }
  return out;
}

export type Preco = {
  adr: number | null;
  reservas: number;
  pagas: number;
  diariasPagas: number;
  descontoPct: number | null;
};

export function preco(rs: Reserva[]): Preco {
  let dias = 0;
  let rack = 0;
  let desc = 0;
  let pagas = 0;
  for (const r of rs) {
    if (!r.paga) continue;
    pagas += 1;
    dias += r.dias;
    rack += r.rack;
    desc += r.desconto;
  }
  return {
    adr: dias ? rack / dias : null,
    reservas: rs.length,
    pagas,
    diariasPagas: dias,
    descontoPct: rack + desc ? desc / (rack + desc) : null,
  };
}

// ---------------------------------------------------------------- sazonalidade

/**
 * Índice por mês do calendário, sem a distorção do crescimento: cada mês é dividido pela média
 * móvel centrada de 12 meses em volta dele (2×12: 13 meses, pontas com peso ½). A média dos
 * quocientes por mês do calendário é normalizada para que os 12 índices tenham média 1.
 * Antes dividia pela média do ano fechado: num ano de crescimento forte, janeiro parecia fraco.
 */
export function indiceSazonal(pontos: { mes: string; valor: number | null }[]): (number | null)[] {
  const serie = new Map<string, number>();
  for (const p of pontos) {
    if (p.valor == null || !Number.isFinite(p.valor)) continue;
    if ((CFG.anosExcluidos as readonly number[]).includes(Number(p.mes.slice(0, 4)))) continue;
    serie.set(p.mes.slice(0, 7), p.valor);
  }
  const soma = Array<number>(12).fill(0);
  const n = Array<number>(12).fill(0);
  for (const [mes, v] of serie) {
    let total = 0;
    let ok = true;
    for (let k = -6; k <= 6 && ok; k++) {
      const x = serie.get(somaMes(mes, k).slice(0, 7));
      if (x == null) ok = false;
      else total += Math.abs(k) === 6 ? x / 2 : x;
    }
    const media = total / 12;
    if (!ok || !media) continue;
    const m = Number(mes.slice(5, 7)) - 1;
    soma[m]! += v / media;
    n[m]! += 1;
  }
  const brutos = soma.map((s, i) => (n[i] ? s / n[i]! : null));
  const validos = brutos.filter((x): x is number => x != null);
  if (validos.length < 12) return brutos;
  const fator = validos.reduce((a, b) => a + b, 0) / 12;
  return brutos.map((x) => (x == null ? null : x / fator));
}

/** Diárias rodando em cada mês (frota ocupada): espalha os dias de cada locação pelos meses em que o carro esteve fora. */
export function diariasRodando(rs: Reserva[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rs) {
    const ini = diaMs(r.retirada);
    for (let d = 0; d < r.dias; d++) {
      const mes = new Date(ini + d * DIA).toISOString().slice(0, 7);
      out.set(mes, (out.get(mes) ?? 0) + 1);
    }
  }
  return out;
}

export type LinhaSazonal = {
  mes: number;
  mercado: number | null;
  /** O maior entre o mercado e as nossas diárias: é o que define o pico, o mesmo número no texto e no gráfico. */
  procura: number | null;
  florida: number | null;
  /** Frota ocupada: diárias rodando no mês (não retiradas). */
  locacoes: number | null;
  diarias: number | null;
  adr: number | null;
  leitura: string;
};

/** Meses realizados e confiáveis (antes do mês corrente). */
const realizado = (mes: string, hoje: string) =>
  mes >= CFG.inicioConfiavel && mes < hoje.slice(0, 7);

function porMes(rs: Reserva[]) {
  const m = new Map<string, Reserva[]>();
  for (const r of rs) m.set(r.mes, [...(m.get(r.mes) ?? []), r]);
  return m;
}

export function sazonalidade(rs: Reserva[], ntto: NttoRow[], hoje: string): LinhaSazonal[] {
  const meses = [...porMes(rs).entries()].filter(([m]) => realizado(m, hoje));
  const mercado = indiceSazonal(ntto.map((n) => ({ mes: n.mes, valor: n.orlando })));
  const florida = indiceSazonal(ntto.map((n) => ({ mes: n.mes, valor: n.florida })));
  const rodando = diariasRodando(rs);
  const loc = indiceSazonal(meses.map(([mes]) => ({ mes, valor: rodando.get(mes) ?? 0 })));
  const dia = indiceSazonal(
    meses.map(([mes, x]) => ({ mes, valor: x.reduce((a, r) => a + r.dias, 0) })),
  );
  const adr = indiceSazonal(meses.map(([mes, x]) => ({ mes, valor: preco(x).adr })));
  return mercado.map((mk, i) => {
    const demanda = Math.max(mk ?? 0, dia[i] ?? 0);
    const a = adr[i];
    const leitura =
      a == null || demanda <= 1.1
        ? ""
        : a < demanda - 0.05
          ? "pico com preço subindo menos que a demanda"
          : "pico com preço acompanhando a demanda";
    return {
      mes: i + 1,
      mercado: mk,
      procura: mk == null && dia[i] == null ? null : demanda,
      florida: florida[i] ?? null,
      locacoes: loc[i] ?? null,
      diarias: dia[i] ?? null,
      adr: a ?? null,
      leitura,
    };
  });
}

// ---------------------------------------------------------------- antecedência

export type LinhaFaixa = {
  faixa: string;
  reservas: number;
  adr: number | null;
  descontoPct: number | null;
  premio: number | null;
};

export function faixaDe(dias: number) {
  return CFG.faixas.find((f) => dias >= f.de && dias <= f.ate)?.rotulo ?? null;
}

/** ADR por faixa de antecedência nos últimos 12 meses realizados (só pagas, data de reserva válida). */
export function adrAntecedencia(rs: Reserva[], hoje: string, categoria = TODAS): LinhaFaixa[] {
  const fim = hoje.slice(0, 7);
  const ini = somaMes(fim, -12);
  const base = rs.filter(
    (r) =>
      r.usarPickup &&
      r.mes >= ini &&
      r.mes < fim &&
      r.mes >= CFG.inicioConfiavel &&
      (categoria === TODAS || r.categoria === categoria),
  );
  const linhas = CFG.faixas.map((f) => {
    const p = preco(base.filter((r) => faixaDe(r.antecedencia) === f.rotulo));
    return {
      faixa: f.rotulo,
      reservas: p.pagas,
      adr: p.adr,
      descontoPct: p.descontoPct,
      premio: null as number | null,
    };
  });
  const ref = linhas[0]?.adr;
  for (const l of linhas) l.premio = ref && l.adr != null ? l.adr / ref - 1 : null;
  return linhas;
}

// ---------------------------------------------------------------- pickup (on the books × ano anterior)

export type LinhaPickup = {
  mes: string;
  categoria: string;
  diasAteInicio: number;
  otb: number;
  otbAnoAnterior: number | null;
  finalAnoAnterior: number | null;
  otbHistorico: number | null;
  razao: number | null;
  razaoHistorico: number | null;
  adr: number | null;
  adrAnoAnterior: number | null;
  varAdr: number | null;
};

/**
 * Por mês de retirada (do corrente até `meses` à frente) e categoria (+ "Todas"):
 * reservas já criadas hoje × as do mesmo mês um ano antes criadas até a mesma data, com o ADR das duas.
 * Anos anteriores só contam se o sistema já registrava reservas 120 dias antes do mês (e após a implantação).
 * Status atual: cancelamentos posteriores não aparecem no passado (o ano anterior tende a ficar subestimado).
 */
export function pickup(
  rs: Reserva[],
  hoje: string,
  meses: number = CFG.horizonteMeses,
): LinhaPickup[] {
  const agora = `${hoje}T23:59`;
  const validas = rs.filter((r) => r.usarPickup);
  const confiavel = `${CFG.inicioConfiavel}-01T00:00`;
  const primeira = validas.reduce((a, r) => (r.criada < a ? r.criada : a), "9999");
  const inicio = primeira > confiavel ? primeira : confiavel;
  const categorias = [TODAS, ...[...new Set(validas.map((r) => r.categoria))].sort()];
  const mes0 = hoje.slice(0, 7);
  const out: LinhaPickup[] = [];
  for (const cat of categorias) {
    const doCat = cat === TODAS ? validas : validas.filter((r) => r.categoria === cat);
    for (let k = 0; k < meses; k++) {
      const mes = somaMes(mes0, k);
      const atual = doCat.filter((r) => r.mes === mes && r.criada <= agora);
      const hist: number[] = [];
      let otbLy: Reserva[] | null = null;
      let finalLy: number | null = null;
      for (let a = 1; a <= CFG.anosHistorico; a++) {
        const corte = anoAntes(agora, a);
        const mm = somaMes(mes, -12 * a);
        const janela = new Date(diaMs(`${mm}-01`) - 120 * DIA).toISOString().slice(0, 16);
        if (corte < inicio || janela < inicio) continue;
        const sel = doCat.filter((r) => r.mes === mm);
        const naData = sel.filter((r) => r.criada <= corte);
        hist.push(naData.length);
        if (a === 1) {
          otbLy = naData;
          finalLy = sel.length;
        }
      }
      const nLy = otbLy?.length ?? null;
      const okLy = nLy != null && nLy >= CFG.minBase;
      const media = hist.length ? hist.reduce((x, y) => x + y, 0) / hist.length : null;
      const adr = preco(atual).adr;
      const adrLy = okLy && otbLy ? preco(otbLy).adr : null;
      out.push({
        mes,
        categoria: cat,
        diasAteInicio: Math.round((diaMs(`${mes}-01`) - diaMs(hoje)) / DIA),
        otb: atual.length,
        otbAnoAnterior: nLy,
        finalAnoAnterior: finalLy,
        otbHistorico: media,
        razao: okLy ? atual.length / nLy! : null,
        razaoHistorico: media != null && media >= CFG.minBase ? atual.length / media : null,
        adr,
        adrAnoAnterior: adrLy,
        varAdr: adr != null && adrLy ? adr / adrLy - 1 : null,
      });
    }
  }
  return out;
}

/** Totais de um conjunto de meses à frente (ex.: próximos 3): on the books e ADR vs mesma data do ano anterior. */
export function resumoProximos(rs: Reserva[], hoje: string, meses = 3) {
  const agora = `${hoje}T23:59`;
  const corte = anoAntes(agora);
  const alvo = new Set(Array.from({ length: meses }, (_, k) => somaMes(hoje.slice(0, 7), k)));
  const alvoLy = new Set([...alvo].map((m) => somaMes(m, -12)));
  const atual = rs.filter((r) => r.usarPickup && alvo.has(r.mes) && r.criada <= agora);
  const ly = rs.filter((r) => r.usarPickup && alvoLy.has(r.mes) && r.criada <= corte);
  const pa = preco(atual);
  const pl = preco(ly);
  return {
    meses: [...alvo],
    otb: atual.length,
    otbAnoAnterior: ly.length,
    adr: pa.adr,
    adrAnoAnterior: pl.adr,
    varAdr: pa.adr != null && pl.adr ? pa.adr / pl.adr - 1 : null,
    varPickup: ly.length ? atual.length / ly.length - 1 : null,
  };
}

// ---------------------------------------------------------------- market share

export type LinhaShare = {
  mes: string;
  locacoes: number;
  chegadas: number;
  share: number;
  shareAnoAnterior: number | null;
  preliminar: boolean;
};

export function marketShare(rs: Reserva[], ntto: NttoRow[], hoje: string): LinhaShare[] {
  const loc = porMes(rs);
  const porMesShare = new Map<string, LinhaShare>();
  for (const n of [...ntto].sort((a, b) => a.mes.localeCompare(b.mes))) {
    const mes = n.mes.slice(0, 7);
    if (!realizado(mes, hoje) || !n.orlando) continue;
    const l = loc.get(mes)?.length ?? 0;
    porMesShare.set(mes, {
      mes,
      locacoes: l,
      chegadas: n.orlando,
      share: l / n.orlando,
      shareAnoAnterior: null,
      preliminar: n.preliminar,
    });
  }
  for (const s of porMesShare.values())
    s.shareAnoAnterior = porMesShare.get(somaMes(s.mes, -12))?.share ?? null;
  return [...porMesShare.values()];
}

// ---------------------------------------------------------------- alertas

export type Alerta = {
  mes: string;
  categoria: string;
  acao: string;
  motivo: string;
  valor: number;
};

const pctTxt = (v: number) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(0)}%`;
const usd0 = (v: number) => `US$ ${v.toFixed(0)}`;

export function alertas(
  rs: Reserva[],
  ntto: NttoRow[],
  hoje: string,
  saz: LinhaSazonal[],
  pk: LinhaPickup[],
): Alerta[] {
  const g = CFG.gatilhos;
  const out: Alerta[] = [];
  const todas = pk.filter((p) => p.categoria === TODAS);

  for (const p of todas) {
    const idx = saz[Number(p.mes.slice(5, 7)) - 1]?.mercado;
    if (
      idx != null &&
      p.razao != null &&
      idx > g.fecharEntrada.indiceMin &&
      p.razao > g.fecharEntrada.pickupMin
    )
      out.push({
        mes: p.mes,
        categoria: TODAS,
        acao: "Parar de vender o carro mais barato",
        valor: p.razao,
        motivo: `Alta temporada (índice ${idx.toFixed(2)}) e ${p.otb} reservas vs ${p.otbAnoAnterior} na mesma data do ano anterior`,
      });
    if (
      p.diasAteInicio <= g.pickupAbaixo.dias &&
      p.razaoHistorico != null &&
      p.razaoHistorico < 1 - g.pickupAbaixo.tolerancia
    )
      out.push({
        mes: p.mes,
        categoria: TODAS,
        acao: "Fazer promoção (vendas fracas)",
        valor: p.razaoHistorico,
        motivo: `${p.otb} reservas vs média de ${p.otbHistorico?.toFixed(0)} na mesma data dos anos anteriores`,
      });
  }

  const share = marketShare(rs, ntto, hoje);
  const ultimo = share.at(-1);
  if (ultimo) {
    let seq = 0;
    for (let i = share.length - 1; i >= 0; i--) {
      const s = share[i]!;
      if (s.shareAnoAnterior == null || s.share >= s.shareAnoAnterior) break;
      if (i < share.length - 1 && somaMes(s.mes, 1) !== share[i + 1]!.mes) break;
      seq += 1;
    }
    if (seq >= g.shareCaindo.meses)
      out.push({
        mes: ultimo.mes,
        categoria: TODAS,
        acao: "Revisar preço / testar redução",
        valor: ultimo.share - (ultimo.shareAnoAnterior ?? 0),
        motivo: `Share abaixo do mesmo mês do ano anterior há ${seq} meses (${(ultimo.share * 100).toFixed(2)}% vs ${((ultimo.shareAnoAnterior ?? 0) * 100).toFixed(2)}%)${ultimo.preliminar ? " · NTTO preliminar" : ""}`,
      });
  }

  for (const p of pk) {
    if (p.categoria === TODAS || p.razao == null || p.adr == null || p.adrAnoAnterior == null)
      continue;
    if (p.razao > g.subirPreco.pickupMin && p.adr / p.adrAnoAnterior < g.subirPreco.adrMax)
      out.push({
        mes: p.mes,
        categoria: p.categoria,
        acao: "Subir preço da categoria",
        valor: p.adr / p.adrAnoAnterior - 1,
        motivo: `${p.otb} reservas vs ${p.otbAnoAnterior} e ADR ${usd0(p.adr)} vs ${usd0(p.adrAnoAnterior)} (${pctTxt(p.adr / p.adrAnoAnterior - 1)}) na mesma data do ano anterior`,
      });
  }

  for (const cat of [TODAS, ...new Set(rs.map((r) => r.categoria))]) {
    const f = adrAntecedencia(rs, hoje, cat);
    const ult = f[0];
    const outras = f
      .slice(1)
      .filter((x) => x.adr != null && x.reservas >= g.ultimaHora.minReservas);
    if (!ult || ult.adr == null || ult.reservas < g.ultimaHora.minReservas || !outras.length)
      continue;
    const media = outras.reduce((a, x) => a + x.adr!, 0) / outras.length;
    if (ult.adr < media)
      out.push({
        mes: "últimos 12 meses",
        categoria: cat,
        acao: "Revisar desconto de última hora",
        valor: ult.adr / media - 1,
        motivo: `Quem reserva com 0–7 dias paga ${usd0(ult.adr)}/dia vs média de ${usd0(media)} nas outras faixas (${pctTxt(ult.adr / media - 1)})`,
      });
  }
  return out;
}

/** Nome da categoria para exibir ("Midsize Suv" → "Midsize SUV"). Só exibição: comparações seguem pelo nome original. */
export const nomeCategoria = (c: string) => c.replace(/\bsuv\b/gi, "SUV");

/** "2026-12" → "dez/26". */
export const mesTxt = (m: string) => `${MES_CURTO[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
/** 0,12 → "+12%". */
export const varTxt = (v: number | null) =>
  v == null ? "—" : `${Math.round(v * 100) >= 0 ? "+" : ""}${Math.round(v * 100)}%`;

/** Ritmo semanal: reservas já feitas para retiradas de cada semana contra o ano anterior na mesma data (364 dias, mesmo dia da semana). */
export type LinhaSemana = {
  /** Segunda-feira da semana (AAAA-MM-DD). */
  inicio: string;
  otb: number;
  otbAnoAnterior: number | null;
  /** Reservas finais da mesma semana do ano anterior (quanto ainda costuma entrar). */
  finalAnoAnterior: number | null;
  /** otb ÷ otbAnoAnterior − 1; null com base pequena. */
  variacao: number | null;
};
export const SEMANAS_RITMO = 12;
/** Base mínima do ano anterior (reservas) para a variação semanal ter sentido. */
export const MIN_BASE_SEMANA = 5;

const somaDiaIso = (iso: string, n: number) =>
  new Date(diaMs(iso) + n * DIA).toISOString().slice(0, 10);

export function pickupSemanal(
  rs: Reserva[],
  hoje: string,
  categoria: string = TODAS,
  semanas: number = SEMANAS_RITMO,
): LinhaSemana[] {
  const validas = rs.filter(
    (r) => r.usarPickup && (categoria === TODAS || r.categoria === categoria),
  );
  const agora = `${hoje}T23:59`;
  const corteLy = `${somaDiaIso(hoje, -364)}T23:59`;
  const dow = new Date(diaMs(hoje)).getUTCDay();
  const seg0 = somaDiaIso(hoje, -((dow + 6) % 7));
  const confiavel = `${CFG.inicioConfiavel}-01`;
  const out: LinhaSemana[] = [];
  for (let k = 0; k < semanas; k++) {
    const ini = somaDiaIso(seg0, 7 * k);
    const fim = somaDiaIso(ini, 6);
    const iniLy = somaDiaIso(ini, -364);
    const fimLy = somaDiaIso(fim, -364);
    const otb = validas.filter(
      (r) => r.retirada >= ini && r.retirada <= fim && r.retirada >= hoje && r.criada <= agora,
    ).length;
    const ly =
      iniLy < confiavel ? null : validas.filter((r) => r.retirada >= iniLy && r.retirada <= fimLy);
    const otbLy = ly
      ? ly.filter((r) => r.criada <= corteLy && r.retirada >= somaDiaIso(hoje, -364)).length
      : null;
    out.push({
      inicio: ini,
      otb,
      otbAnoAnterior: otbLy,
      finalAnoAnterior: ly ? ly.length : null,
      variacao: otbLy != null && otbLy >= MIN_BASE_SEMANA ? otb / otbLy - 1 : null,
    });
  }
  return out;
}

// ---------------------------------------------------------------- ocupação por quinzena

export type LinhaQuinzena = {
  /** 0–23: (mês − 1) × 2 + (0 = dias 1–15, 1 = dias 16 em diante). */
  q: number;
  rotulo: string;
  ocupacao: number | null;
  diasLotados: number;
  dias: number;
  adr: number | null;
};

/** Mínimo para considerar a frota lotada num dia. */
export const LOTADO = 0.95;
const MES_CURTO = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

/**
 * Ocupação real da frota (diárias vendidas ÷ frota da época, com os carros depois vendidos) por quinzena do ano,
 * somando todos os anos com dado (de `desde` até ontem). Mede o teto: num pico com frota cheia a ocupação para em ~100%.
 */
export function ocupacaoQuinzenal(
  linhas: { d: string; f: number; g?: number; a: number[]; m?: number[] }[],
  hoje: string,
  desde = "2024-02-01",
): LinhaQuinzena[] {
  const porDia = new Map<string, { v: number; c: number; rev: number; pagas: number }>();
  for (const r of linhas) {
    if (r.d < desde || r.d >= hoje.slice(0, 10)) continue;
    const x = porDia.get(r.d) ?? { v: 0, c: 0, rev: 0, pagas: 0 };
    x.v += r.a.length;
    x.c += r.g ?? r.f;
    for (const p of r.m ?? [])
      if (p > 0) {
        x.rev += p;
        x.pagas += 1;
      }
    porDia.set(r.d, x);
  }
  const out: LinhaQuinzena[] = Array.from({ length: 24 }, (_, q) => ({
    q,
    rotulo: `${q % 2 ? "2ª" : "1ª"} ${MES_CURTO[Math.floor(q / 2)]}`,
    ocupacao: null,
    diasLotados: 0,
    dias: 0,
    adr: null,
  }));
  const soma = out.map(() => ({ v: 0, c: 0, rev: 0, pagas: 0 }));
  for (const [d, x] of porDia) {
    if (!x.c) continue;
    const q = (Number(d.slice(5, 7)) - 1) * 2 + (Number(d.slice(8, 10)) > 15 ? 1 : 0);
    const s = soma[q]!;
    s.v += x.v;
    s.c += x.c;
    s.rev += x.rev;
    s.pagas += x.pagas;
    out[q]!.dias += 1;
    if (x.v / x.c >= LOTADO) out[q]!.diasLotados += 1;
  }
  return out.map((o, i) => ({
    ...o,
    ocupacao: soma[i]!.c ? soma[i]!.v / soma[i]!.c : null,
    adr: soma[i]!.pagas ? soma[i]!.rev / soma[i]!.pagas : null,
  }));
}
