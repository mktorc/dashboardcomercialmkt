/**
 * "Aplicar no HQ" da Precificação: plano puro (sem chamadas) de quais dias do Rate Calendar do HQ mudar e com que tarifa.
 * O servidor (hq-precos.functions.ts) lê as tarifas do HQ, monta o plano aqui e só então escreve, dia a dia.
 *
 * API do HQ (docs: api-docs.hqrentalsoftware.com):
 *   GET /car-rental/rates?include_rate_calendar=1&vehicle_class_id={id}  tarifas da categoria, com os dias do calendário
 *   PUT /car-rental/rates/{id}  { season_id, vehicle_class_id, daily_rate }  (os três obrigatórios a cada alteração)
 *   Cuidado: PUT num id que não existe CRIA outra tarifa. Por isso o id sempre vem de uma leitura feita na hora.
 */

/** Uma data do bloco: diária do dia no HQ (a que a confirmação mostrou, de lerDiariasHq) e a nova. */
export type ItemPreco = { date: string; atual: number; novo: number };

/** Tarifa do HQ como vem em GET /car-rental/rates (só o que o plano usa). */
export type TarifaHq = {
  id: number;
  season_id: number;
  vehicle_class_id: number;
  rate_type_id: number | null;
  daily_rate: string | number | null;
  locations?: unknown;
  tour_operators?: unknown;
  season?: {
    id: number;
    date_start: string;
    date_end: string;
    calendar_group_id: number | null;
  } | null;
};

export type PassoPlano =
  | {
      date: string;
      ok: true;
      rateId: number;
      seasonId: number;
      hqAtual: number;
      novo: number;
    }
  | { date: string; ok: false; motivo: string };

/** Mudança máxima por vez (fração da tarifa do HQ): trava contra valor digitado errado. */
export const MUDANCA_MAX = 0.3;
/** Diferença aceita entre a tarifa do HQ e a que a confirmação mostrou. */
export const TOL_ATUAL = 0.03;
/** Diferença aceita entre a média das diárias do HQ e a cotação do site: mudar um só dia em 5% já move a média 0,7%. */
const TOL_MEDIA = 0.005;
/** Máximo de datas por aplicação (um bloco da fila). */
export const MAX_DATAS = 31;

const dia = (iso: string) => String(iso).slice(0, 10);
const vazio = (v: unknown) => v == null || (Array.isArray(v) && v.length === 0);
const usd = (v: number) => `US$ ${v.toFixed(2)}`;

/** Confere a entrada (formato, datas futuras, valores). Lança erro com a mensagem para o usuário. */
export function validarItens(itens: ItemPreco[], hoje: string): ItemPreco[] {
  if (!Array.isArray(itens) || itens.length === 0) throw new Error("Nenhuma data para aplicar.");
  if (itens.length > MAX_DATAS) throw new Error(`No máximo ${MAX_DATAS} datas por vez.`);
  const vistos = new Set<string>();
  return itens.map((x) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x.date))) throw new Error("Data inválida.");
    if (x.date < hoje) throw new Error(`${x.date} já passou.`);
    if (vistos.has(x.date)) throw new Error(`${x.date} repetida.`);
    vistos.add(x.date);
    const atual = Number(x.atual);
    const novo = Math.round(Number(x.novo) * 100) / 100;
    if (!(atual > 0) || !(novo > 0)) throw new Error(`Valor inválido em ${x.date}.`);
    return { date: x.date, atual, novo };
  });
}

/** Tarifa do calendário do HQ em cada dia (dia único, sem tipo de tarifa, sem local nem operador), ou por que não dá para mudar. */
function porDia(tarifas: TarifaHq[], classId: number) {
  const doDia = new Map<string, TarifaHq[]>();
  for (const t of tarifas) {
    const s = t.season;
    if (Number(t.vehicle_class_id) !== classId || t.rate_type_id != null || !s) continue;
    if (s.calendar_group_id == null || dia(s.date_start) !== dia(s.date_end)) continue;
    const l = doDia.get(dia(s.date_start)) ?? [];
    l.push(t);
    doDia.set(dia(s.date_start), l);
  }
  return (
    date: string,
  ):
    | { t: TarifaHq; diaria: number; motivo?: never }
    | { t?: never; diaria?: never; motivo: string } => {
    const ts = doDia.get(date) ?? [];
    if (ts.length === 0) return { motivo: "sem tarifa desta categoria no calendário do HQ" };
    if (ts.length > 1) return { motivo: "mais de uma tarifa no HQ para este dia" };
    const t = ts[0]!;
    if (!vazio(t.locations) || !vazio(t.tour_operators))
      return { motivo: "tarifa com local ou operador no HQ: alterar lá" };
    const diaria = Number(t.daily_rate);
    return diaria > 0 ? { t, diaria } : { motivo: "tarifa do HQ sem diária" };
  };
}

/** Temporada do HQ (GET /car-rental/seasons): fator por classe sobre a tarifa base. */
export type TemporadaHq = {
  id: number;
  date_start: string;
  date_end: string;
  active?: boolean;
  deleted_at?: string | null;
  calendar_group_id?: number | null;
  multiplier?: Record<string, string> | null;
};

/**
 * Diária do próprio dia no HQ, só para mostrar: a do Rate Calendar; antes dele, tarifa base × fator da temporada (conferido com
 * o site em 30/12/2026). null quando não dá para saber com certeza.
 */
export function diariasDoDia(
  datas: string[],
  tarifas: TarifaHq[],
  temporadas: TemporadaHq[],
  classId: number,
): { date: string; hq: number | null }[] {
  const achar = porDia(tarifas, classId);
  const bases = tarifas.filter(
    (t) =>
      Number(t.vehicle_class_id) === classId &&
      t.rate_type_id == null &&
      t.season != null &&
      t.season.calendar_group_id == null,
  );
  const base = bases.length === 1 ? Number(bases[0]!.daily_rate) : 0;
  return datas.map((date) => {
    const noDia = temporadas.filter(
      (s) =>
        s.active !== false &&
        !s.deleted_at &&
        s.calendar_group_id == null &&
        dia(s.date_start) <= date &&
        date <= dia(s.date_end),
    );
    const fator = noDia.length === 1 ? Number(noDia[0]!.multiplier?.[String(classId)]) : 0;
    const v = achar(date).diaria ?? base * fator;
    return { date, hq: v > 0 ? Math.round(v * 100) / 100 : null };
  });
}

/** Diária de hoje no HQ; `motivo`: não dá para mudar; `trava`: a sugestão não vale mais (um preço digitado ainda vale). */
export type DiariaHq = { date: string; hq: number | null; motivo?: string; trava?: string };
/** Última leitura da nossa tarifa numa data: quando e de quantas diárias é a média (1 = calendário do HQ). */
export type LeituraTarifa = { em: string; dias: number };
/** Aplicação já feita pelo botão (pricing_hq_log). */
export type AplicacaoHq = { at: string; applied: { date: string; de: number }[] };

/**
 * A tarifa do painel é a média da cotação do site (7 diárias a partir da retirada); a do HQ é a do próprio dia. A sugestão
 * (em %) incide sobre a do dia. Para não descontar duas vezes, trava a data que já mudou depois da última leitura do painel:
 * pelo botão (registro) ou direto no HQ (a média das diárias do HQ não bate mais com a cotação).
 */
export function lerDiarias(
  itens: { date: string; tarifa: number }[],
  tarifas: TarifaHq[],
  classId: number,
  leituras: Map<string, LeituraTarifa>,
  aplicacoes: AplicacaoHq[],
): DiariaHq[] {
  const achar = porDia(tarifas, classId);
  const ord = [...aplicacoes].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return itens.map(({ date, tarifa }): DiariaHq => {
    const r = achar(date);
    if (!r.t) return { date, hq: null, motivo: r.motivo };
    const hq = Math.round(r.diaria * 100) / 100;
    const leitura = leituras.get(date);
    if (!leitura) return { date, hq, trava: "sem leitura recente da nossa tarifa no painel" };
    // Diária que valia quando o painel leu: a primeira mudança pelo botão depois da leitura guarda o valor antigo.
    const antes = new Map<string, number>();
    for (const a of ord)
      if (Date.parse(a.at) > Date.parse(leitura.em))
        for (const x of a.applied) if (!antes.has(x.date)) antes.set(x.date, x.de);
    if (antes.has(date))
      return { date, hq, trava: "já mudou pelo painel; espere a próxima leitura do site" };
    const diarias: number[] = [];
    for (let i = 0; i < leitura.dias; i++) {
      const d = new Date(Date.parse(`${date}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
      const v = antes.get(d) ?? achar(d).diaria;
      if (v != null) diarias.push(v);
    }
    const media = diarias.reduce((s, v) => s + v, 0) / diarias.length;
    if (Math.abs(media / tarifa - 1) > TOL_MEDIA)
      return { date, hq, trava: "a tarifa mudou no HQ depois da última leitura do painel" };
    return { date, hq };
  });
}

/**
 * Para cada data: a tarifa do calendário do HQ dessa categoria (dia único, sem tipo de tarifa, sem local nem operador),
 * a tarifa do HQ perto da que a confirmação mostrou e a mudança dentro do limite. O que não passar fica de fora com o motivo.
 */
export function planejar(itens: ItemPreco[], tarifas: TarifaHq[], classId: number): PassoPlano[] {
  const achar = porDia(tarifas, classId);
  return itens.map((x): PassoPlano => {
    const r = achar(x.date);
    if (!r.t) return { date: x.date, ok: false, motivo: r.motivo };
    const { t, diaria: hqAtual } = r;
    if (Math.abs(hqAtual / x.atual - 1) > TOL_ATUAL)
      return {
        date: x.date,
        ok: false,
        motivo: `a tarifa no HQ está ${usd(hqAtual)}, não ${usd(x.atual)} como mostrado aqui (mudou agora há pouco?)`,
      };
    if (Math.abs(x.novo / hqAtual - 1) > MUDANCA_MAX)
      return {
        date: x.date,
        ok: false,
        motivo: `mudança acima de ${Math.round(MUDANCA_MAX * 100)}% de uma vez`,
      };
    if (Math.abs(x.novo - hqAtual) < 0.005)
      return { date: x.date, ok: false, motivo: "já está com esse valor no HQ" };
    return {
      date: x.date,
      ok: true,
      rateId: Number(t.id),
      seasonId: Number(t.season_id),
      hqAtual,
      novo: x.novo,
    };
  });
}

/**
 * O que a confirmação mostra: a diária lida no HQ com o % da sugestão de cada data (ou um preço fixo, "Outro preço"), e as
 * datas que ficam de fora com o motivo. Um preço digitado passa pela trava da sugestão.
 */
export function itensDaLeitura(
  lidas: DiariaHq[],
  pct: Map<string, number | null>,
  razao = 1,
  livre: { preco: number | null } | null = null,
): { itens: ItemPreco[]; fora: { date: string; motivo: string }[] } {
  const itens: ItemPreco[] = [];
  const fora: { date: string; motivo: string }[] = [];
  for (const x of lidas) {
    const motivo = x.motivo ?? (livre ? undefined : x.trava);
    if (motivo) fora.push({ date: x.date, motivo });
    if (motivo || x.hq == null || (livre && livre.preco == null)) continue;
    const novo = livre?.preco ?? Math.round(x.hq * (1 + (pct.get(x.date) ?? 0) / 100) * razao);
    if (novo > 0 && Math.abs(novo - x.hq) >= 0.5) itens.push({ date: x.date, atual: x.hq, novo });
  }
  return { itens, fora };
}

/** Uma data numa categoria com mais de uma classe no HQ (SUV Executive): só vale se todas as classes tiverem a mesma diária. */
export function juntarDiarias(porClasse: DiariaHq[][]): DiariaHq[] {
  return porClasse[0]!.map((primeira, i) => {
    const xs = porClasse.map((c) => c[i]!);
    const ruim = xs.find((x) => x.motivo);
    if (ruim) return ruim;
    if (xs.some((x) => x.hq !== primeira.hq))
      return {
        date: primeira.date,
        hq: null,
        motivo: `diárias diferentes no HQ (${xs.map((x) => usd(x.hq ?? 0)).join(" e ")}): iguale lá primeiro`,
      };
    return xs.find((x) => x.trava) ?? primeira;
  });
}

/** Junta os planos das classes por data: ou todas mudam, ou a data fica de fora (senão os preços se separam). */
export function juntarPlanos(
  porClasse: PassoPlano[][],
): (
  | { date: string; ok: true; passos: Extract<PassoPlano, { ok: true }>[] }
  | { date: string; ok: false; motivo: string }
)[] {
  return porClasse[0]!.map((primeiro, i) => {
    const passos: Extract<PassoPlano, { ok: true }>[] = [];
    for (const c of porClasse) {
      const p = c[i]!;
      if (!p.ok) return p;
      passos.push(p);
    }
    return { date: primeiro.date, ok: true, passos };
  });
}

/** Lista de tarifas da resposta do HQ (lista direta, `data` ou `car_rental_rates`). */
export function tarifasDaResposta(j: unknown): TarifaHq[] {
  if (Array.isArray(j)) return j as TarifaHq[];
  const o = (j ?? {}) as Record<string, unknown>;
  for (const k of ["data", "car_rental_rates", "rates"]) {
    const v = o[k];
    if (Array.isArray(v)) return v as TarifaHq[];
    if (v && typeof v === "object" && Array.isArray((v as Record<string, unknown>)["data"]))
      return (v as Record<string, unknown>)["data"] as TarifaHq[];
  }
  return [];
}
