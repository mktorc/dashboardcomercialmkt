/**
 * Ocupação ao vivo: refaz as linhas de hoje em diante do ritmo de reservas com as tabelas que o webhook do HQ grava na hora
 * (reservation_segments, reservations e fleet_vehicles). O histórico, as canceladas e o calendário continuam vindo da publicação
 * diária. Mesmas regras de scripts/precificacao/ritmo.py.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { horaNY } from "./demanda-preco";
import { fetchAll } from "./fetch-all";
import { addDays, unirCategorias, type PacePayload, type PaceRow } from "./occupancy-pace";

export type TrechoVivo = {
  reservation_id: string;
  pick_up_at: string;
  return_at: string;
  vehicle_id: number | null;
  vehicle_class_id: number | null;
};
export type ReservaViva = { reservation_id: string; created_at: string; rack_rate: number | null };
export type CarroVivo = {
  id: number;
  entry_date: string;
  exit_date: string | null;
  vehicle_class_id: number | null;
  class_label: string | null;
};
export type DadosVivos = { trechos: TrechoVivo[]; reservas: ReservaViva[]; frota: CarroVivo[] };

const MAX_ANT = 400;
/** Trechos anteriores à posição publicada que ainda entram no rateio do preço (troca de carro no meio do aluguel). */
const RATEIO_DIAS = 120;
const dia = (iso: string) => iso.slice(0, 10);
// Horários do HQ como estão gravados, sem converter de fuso.
const diaMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const diasEntre = (de: string, ate: string) => Math.round((diaMs(ate) - diaMs(de)) / 86400000);
const minutos = (iso: string) => Math.floor(Date.parse(iso) / 60000);

/**
 * Payload publicado com as linhas de `payload.hoje` em diante refeitas e `hoje` avançado. null quando falta algum dado (leitura sem
 * permissão volta vazia): quem chama fica com o publicado, nunca com uma ocupação zerada.
 * shortcut: cancelamento feito hoje sai da ocupação na hora, mas só entra em `x` na próxima publicação diária (o banco não guarda a data).
 */
export function aplicarAoVivo(
  payload: PacePayload,
  { trechos, reservas, frota }: DadosVivos,
  hoje: string,
): PacePayload | null {
  if (!trechos.length || !reservas.length || !frota.length) return null;
  const de = payload.hoje;
  const nomes = new Map<number, string>();
  const classeDoCarro = new Map<number, number>();
  for (const v of frota) {
    if (v.vehicle_class_id == null) continue;
    classeDoCarro.set(v.id, v.vehicle_class_id);
    if (v.class_label && payload.categorias.includes(v.class_label))
      nomes.set(v.vehicle_class_id, v.class_label);
  }
  const categoria = (t: TrechoVivo) => {
    const c = (t.vehicle_id != null ? classeDoCarro.get(t.vehicle_id) : null) ?? t.vehicle_class_id;
    return c == null ? undefined : nomes.get(c);
  };
  const reserva = new Map(reservas.map((r) => [r.reservation_id, r]));
  const totalDias = new Map<string, number>();
  for (const t of trechos)
    totalDias.set(
      t.reservation_id,
      (totalDias.get(t.reservation_id) ?? 0) + diasEntre(dia(t.pick_up_at), dia(t.return_at)) + 1,
    );

  const diarias = new Map<string, [number, number][]>();
  const vivos: [number, number, number][] = [];
  for (const t of trechos) {
    const c = categoria(t);
    const r = reserva.get(t.reservation_id);
    const fim = dia(t.return_at);
    if (!c || !r || fim < de) continue;
    vivos.push([payload.categorias.indexOf(c), minutos(t.pick_up_at), minutos(t.return_at)]);
    const rack = Number(r.rack_rate) || 0;
    const preco = rack > 0 ? Math.round((rack / totalDias.get(t.reservation_id)!) * 10) / 10 : 0;
    const criada = dia(r.created_at);
    const ini = dia(t.pick_up_at);
    for (let d = ini > de ? ini : de; d <= fim && d <= payload.ate; d = addDays(d, 1)) {
      const k = `${d}|${c}`;
      const a = Math.max(-1, Math.min(diasEntre(criada, d), MAX_ANT));
      const l = diarias.get(k);
      if (l) l.push([a, preco]);
      else diarias.set(k, [[a, preco]]);
    }
  }

  const canceladas = new Map(
    payload.linhas.filter((l) => l.d >= de && l.x).map((l) => [`${l.d}|${l.c}`, l.x!]),
  );
  const linhas: PaceRow[] = payload.linhas.filter((l) => l.d < de);
  for (let d = de; d <= payload.ate; d = addDays(d, 1))
    for (const c of payload.categorias) {
      const f = frota.filter(
        (v) =>
          v.vehicle_class_id != null &&
          nomes.get(v.vehicle_class_id) === c &&
          dia(v.entry_date) <= d &&
          (!v.exit_date || d < dia(v.exit_date)),
      ).length;
      if (!f) continue;
      const par = (diarias.get(`${d}|${c}`) ?? []).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      const x = canceladas.get(`${d}|${c}`);
      linhas.push({
        d,
        c,
        f,
        a: par.map((p) => p[0]),
        ...(par.some((p) => p[1]) ? { m: par.map((p) => p[1]) } : {}),
        ...(x ? { x } : {}),
      });
    }
  return {
    ...payload,
    hoje: hoje > de ? hoje : de,
    linhas,
    // Os já devolvidos ficam como publicados: incluem os carros depois vendidos, que o banco não guarda.
    ...(payload.t ? { t: [...payload.t.filter((t) => t[2] < minutos(de)), ...vivos] } : {}),
  };
}

/** O ritmo publicado e, por cima, as reservas de agora, já com as categorias unidas (SUV Executive). `vivoEm`: hora da leitura ao vivo; null = não deu, vale o publicado. */
export type Ritmo = { generated_at: string; payload: PacePayload; vivoEm: string | null };

export async function ritmoAoVivo(
  db: SupabaseClient,
  publicado: { generated_at: string; payload: PacePayload },
): Promise<Ritmo> {
  try {
    const vivo = aplicarAoVivo(
      publicado.payload,
      await carregarAoVivo(db, publicado.payload.hoje),
      horaNY(new Date()).slice(0, 10),
    );
    if (vivo)
      return { ...publicado, payload: unirCategorias(vivo), vivoEm: new Date().toISOString() };
  } catch (e) {
    console.error("Ocupação ao vivo indisponível, usando a publicada:", e);
  }
  return { ...publicado, payload: unirCategorias(publicado.payload), vivoEm: null };
}

export async function carregarAoVivo(db: SupabaseClient, de: string): Promise<DadosVivos> {
  const desde = addDays(de, -RATEIO_DIAS);
  const [trechos, reservas, frota] = await Promise.all([
    fetchAll(
      (a, b) =>
        db
          .from("reservation_segments")
          .select("reservation_id,pick_up_at,return_at,vehicle_id,vehicle_class_id")
          .eq("status", "confirmed")
          .gte("return_at", desde)
          .order("reservation_id")
          .order("seq")
          .range(a, b),
      2,
    ),
    fetchAll(
      (a, b) =>
        db
          .from("reservations")
          .select("reservation_id,created_at,rack_rate")
          .eq("status", "confirmed")
          .gte("return_at", desde)
          .order("id")
          .range(a, b),
      2,
    ),
    fetchAll((a, b) =>
      db
        .from("fleet_vehicles")
        .select("id,entry_date,exit_date,vehicle_class_id,class_label")
        .order("id")
        .range(a, b),
    ),
  ]);
  const erro = trechos.error ?? reservas.error ?? frota.error;
  if (erro) throw erro;
  return {
    trechos: trechos.data as TrechoVivo[],
    reservas: reservas.data as ReservaViva[],
    frota: frota.data as CarroVivo[],
  };
}
