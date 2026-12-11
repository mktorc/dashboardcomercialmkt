/**
 * "Aplicar no HQ" da Precificação: plano puro (sem chamadas) de quais dias do Rate Calendar do HQ mudar e com que tarifa.
 * O servidor (hq-precos.functions.ts) lê as tarifas do HQ, monta o plano aqui e só então escreve, dia a dia.
 *
 * API do HQ (docs: api-docs.hqrentalsoftware.com):
 *   GET /car-rental/rates?include_rate_calendar=1&vehicle_class_id={id}  tarifas da categoria, com os dias do calendário
 *   PUT /car-rental/rates/{id}  { season_id, vehicle_class_id, daily_rate }  (os três obrigatórios a cada alteração)
 *   Cuidado: PUT num id que não existe CRIA outra tarifa. Por isso o id sempre vem de uma leitura feita na hora.
 */

/** Uma data do bloco: tarifa que o painel mostrou e a nova. */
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
/** Diferença aceita entre a tarifa do HQ e a que o painel mostrou (o site pode arredondar). */
export const TOL_ATUAL = 0.03;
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

/**
 * Para cada data: a tarifa do calendário do HQ dessa categoria (dia único, sem tipo de tarifa, sem local nem operador),
 * a tarifa do HQ perto da que o painel mostrou e a mudança dentro do limite. O que não passar fica de fora com o motivo.
 */
export function planejar(itens: ItemPreco[], tarifas: TarifaHq[], classId: number): PassoPlano[] {
  const doDia = new Map<string, TarifaHq[]>();
  for (const t of tarifas) {
    const s = t.season;
    if (Number(t.vehicle_class_id) !== classId || t.rate_type_id != null || !s) continue;
    if (s.calendar_group_id == null || dia(s.date_start) !== dia(s.date_end)) continue;
    const l = doDia.get(dia(s.date_start)) ?? [];
    l.push(t);
    doDia.set(dia(s.date_start), l);
  }
  return itens.map((x): PassoPlano => {
    const ts = doDia.get(x.date) ?? [];
    if (ts.length === 0)
      return { date: x.date, ok: false, motivo: "sem tarifa desta categoria no calendário do HQ" };
    if (ts.length > 1)
      return { date: x.date, ok: false, motivo: "mais de uma tarifa no HQ para este dia" };
    const t = ts[0]!;
    if (!vazio(t.locations) || !vazio(t.tour_operators))
      return { date: x.date, ok: false, motivo: "tarifa com local ou operador no HQ: alterar lá" };
    const hqAtual = Number(t.daily_rate);
    if (!(hqAtual > 0)) return { date: x.date, ok: false, motivo: "tarifa do HQ sem diária" };
    if (Math.abs(hqAtual / x.atual - 1) > TOL_ATUAL)
      return {
        date: x.date,
        ok: false,
        motivo: `a tarifa no HQ está ${usd(hqAtual)}, não ${usd(x.atual)} como no painel (mudou depois da última leitura?)`,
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
