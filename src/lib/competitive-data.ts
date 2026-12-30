import { useQuery } from "@tanstack/react-query";
import { rateKey, unirCategoria } from "@/lib/categoria";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { fetchAll } from "./fetch-all";
import { addDays } from "./occupancy-pace";
import {
  MAX_AGE_DAYS,
  emprestarRentcars,
  nomeConcorrente,
  overrideCategory,
  parseExtras,
  type Equivalence,
  type OurRate,
  type Snapshot,
} from "./competitiveness";

// Tabelas da migração 0058 ainda não estão em types.ts (gerado): cliente sem tipos, como em pricing-forecast.ts.
const supabase = typedClient as unknown as SupabaseClient;

/** Coleta completa (inclui os campos que só a tabela comparativa mostra). */
export type SnapshotRow = Snapshot & {
  id: string;
  source: string;
  sourceUrl: string | null;
  protections: string | null;
  mileage: string | null;
  cancellation: string | null;
  /** Preço já vem com taxas (ex.: Florida, cujo site só mostra o valor com taxas). */
  taxesIncluded: boolean;
};

type RawSnapshot = {
  id: string;
  source: string;
  source_url: string | null;
  location: string;
  normalized_category: string | null;
  source_category: string | null;
  collected_at: string;
  pickup_at: string;
  return_at: string;
  total_price: number | null;
  daily_price: number | null;
  currency: string;
  available: boolean | null;
  equivalence: Equivalence;
  protections: string | null;
  mileage: string | null;
  cancellation_policy: string | null;
  equivalence_notes: string | null;
  taxes_included: boolean | null;
  competitors: { name: string } | null;
};

// O banco devolve no máximo 1.000 linhas por consulta: tudo é lido paginado (fetchAll), em ordem estável.
// Coletas: só as dos últimos MAX_AGE_DAYS + 1 dias. Coleta mais velha que MAX_AGE_DAYS já sai da comparação (comparable),
// então trazê-la só pesava: com 30 dias eram ~34 páginas de ~1 MB e a aba Competitividade levava dezenas de segundos para abrir.
export const JANELA_COLETAS_DIAS = MAX_AGE_DAYS + 1;
// Coleta roda 2x/dia: não precisa baixar tudo de novo a cada troca de aba.
const CACHE_MS = 5 * 60_000;
// Tela aberta o dia todo: busca a coleta nova sem depender do aviso ao vivo (live-updates.ts).
const RENOVAR_MS = 30 * 60_000;

// Só as fontes que o usuário mantém (2026-12-14): Rentcars, Florida, Allycar e UP. Coleta direta antiga (Alamo, National, Europcar...) e DiscoverCars ficam fora.
export const COLETAS_VALIDAS = /\(rentcars\)|^(florida rental car|allycar|up rent a car)$/i;

export async function carregarColetas(db: SupabaseClient = supabase): Promise<SnapshotRow[]> {
  const desde = new Date(Date.now() - JANELA_COLETAS_DIAS * 86400000).toISOString();
  const { data, error } = await fetchAll(
    (from, to) =>
      db
        .from("competitor_price_snapshots")
        .select(
          "id,source,source_url,location,normalized_category,source_category,collected_at,pickup_at,return_at,total_price,daily_price,currency,available,equivalence,protections,mileage,cancellation_policy,equivalence_notes,taxes_included,competitors(name)",
        )
        .gte("collected_at", desde)
        // Sem categoria nossa a coleta não entra em tela nenhuma (~80% das linhas, quase tudo DiscoverCars sem par):
        // trazê-las deixava a leitura em ~84 páginas e o Mercado ficava "sem cotação" enquanto carregava.
        .not("normalized_category", "is", null)
        .order("collected_at", { ascending: false })
        .order("id")
        .range(from, to),
    LOTE_PAGINAS,
  );
  if (error) throw error;
  const coletas: SnapshotRow[] = ((data ?? []) as unknown as RawSnapshot[])
    .filter((r) => COLETAS_VALIDAS.test(r.competitors?.name ?? ""))
    .map((r) => ({
      id: r.id,
      competitor: nomeConcorrente(r.competitors?.name ?? "—"),
      sourceCategory: r.source_category,
      category: unirCategoria(
        overrideCategory(r.competitors?.name ?? "—", r.source_category, r.normalized_category),
      ), // só categorias nossas: coleta sem categoria mapeada fica sem categoria e não entra na tela
      location: r.location,
      collectedAt: r.collected_at,
      pickupAt: r.pickup_at,
      returnAt: r.return_at,
      totalPrice: r.total_price == null ? null : Number(r.total_price),
      dailyPrice: r.daily_price == null ? null : Number(r.daily_price),
      currency: r.currency,
      available: r.available,
      equivalence: r.equivalence,
      source: r.source,
      sourceUrl: r.source_url,
      protections: r.protections,
      mileage: r.mileage,
      cancellation: r.cancellation_policy,
      notes: r.equivalence_notes ?? null,
      // coletas são imutáveis: as da Florida gravadas em 29/11 antes da coluna ser preenchida só têm a nota
      taxesIncluded:
        r.taxes_included === true ||
        /o site (não mostra sem taxas|só mostra o valor com taxas)/.test(r.equivalence_notes ?? ""),
    }));
  return emprestarRentcars(coletas);
}

export function useCompetitorSnapshots() {
  return useQuery({
    queryKey: ["competitor-snapshots"],
    staleTime: CACHE_MS,
    refetchInterval: RENOVAR_MS,
    queryFn: () => carregarColetas(),
  });
}

/** Páginas pedidas de uma vez nas leituras grandes (coletas, tarifas). */
const LOTE_PAGINAS = 14;
/**
 * Leituras da nossa tarifa que entram: as dos últimos dias (a coleta roda 2x/dia e a mudança recente olha 5 dias), todo o
 * calendário do HQ (lido uma vez, cobre as datas que o site ainda não cotou) e as retiradas do último mês (consulta ao passado).
 * As releituras antigas eram metade do volume, cresciam todo dia e não mudam nenhum resultado.
 */
const JANELA_TARIFAS_DIAS = 14;
const PASSADO_TARIFAS_DIAS = 30;

/** Nossa tarifa de tabela: a publicação mais recente de cada data e categoria. */
export async function carregarNossas(db: SupabaseClient = supabase): Promise<OurRate[]> {
  const dia = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
  const hoje = dia(0).slice(0, 10);
  const { data, error } = await fetchAll(
    (from, to) =>
      db
        .from("our_rate_snapshots")
        .select("pickup_date,category,daily_rate,currency,source,collected_at,season")
        .or(
          `collected_at.gte.${dia(JANELA_TARIFAS_DIAS)},source.neq.site_cotacao,and(pickup_date.lt.${hoje},pickup_date.gte.${dia(PASSADO_TARIFAS_DIAS).slice(0, 10)})`,
        )
        .order("collected_at", { ascending: false })
        .order("id")
        .range(from, to),
    LOTE_PAGINAS,
  );
  if (error) throw error;
  for (const r of (data ?? []) as { category: string }[]) r.category = unirCategoria(r.category);
  // Por data e categoria vale a diária do próprio dia no HQ (a que se muda no HQ): calendário, depois temporada. Sem ela, a
  // cotação do site, que é a média de 7 diárias. Dentro da mesma fonte, a mais recente (a lista vem do mais novo para o mais antigo).
  const prefer = (source: string) =>
    source === "hq_rate_calendar" ? 2 : source === "hq_temporada" ? 1 : 0;
  const best = new Map<string, { rate: OurRate; source: string }>();
  for (const r of (data ?? []) as {
    pickup_date: string;
    category: string;
    daily_rate: number;
    currency: string;
    source: string;
    season: string | null;
    collected_at: string;
  }[]) {
    const k = rateKey(r.pickup_date, r.category);
    const cur = best.get(k);
    if (cur && prefer(cur.source) >= prefer(r.source)) continue;
    best.set(k, {
      source: r.source,
      rate: {
        pickupDate: r.pickup_date,
        category: r.category,
        dailyRate: Number(r.daily_rate),
        currency: r.currency,
        extras: parseExtras(r.season),
        source: r.source,
        // O HQ só grava quando muda: a data da linha é a da mudança, não a da última leitura.
        ...(r.source === "site_cotacao" ? { collectedAt: r.collected_at } : {}),
      },
    });
  }
  // Mudança recente: tarifa de hoje × a última leitura (mesma fonte) de antes da janela; a mudança aconteceu na primeira
  // leitura da janela já com o valor novo. Evita sugerir outro corte enquanto o anterior não teve tempo de agir.
  const desde = new Date(Date.now() - JANELA_MUDANCA_DIAS * 86400000).toISOString();
  const hist = new Map<string, { rate: number; at: string }[]>();
  for (const r of (data ?? []) as {
    pickup_date: string;
    category: string;
    daily_rate: number;
    source: string;
    collected_at: string;
  }[]) {
    const k = `${rateKey(r.pickup_date, r.category)}|${r.source}`;
    const l = hist.get(k) ?? [];
    l.push({ rate: Number(r.daily_rate), at: r.collected_at });
    hist.set(k, l);
  }
  for (const [k, b] of best) {
    const antiga = (fonte: string) => {
      const l = hist.get(`${k}|${fonte}`) ?? []; // do mais novo para o mais antigo
      return { l, ref: l.find((x) => x.at < desde) };
    };
    let { l, ref } = antiga(b.source);
    // HQ recém-gravado, sem leitura de antes da janela: vale a cotação do site, a média de 7 diárias. Com a semana toda no mesmo
    // preço, a média é a diária e dá para comparar direto (pega a mudança que o site ainda não leu).
    const semHistorico = !ref;
    if (semHistorico) ({ l, ref } = antiga("site_cotacao"));
    if (!ref || !(ref.rate > 0)) continue;
    const { pickupDate, category, dailyRate } = b.rate;
    const semanaIgual = Array.from({ length: 7 }, (_, i) => addDays(pickupDate, i)).every(
      (d) => best.get(rateKey(d, category))?.rate.dailyRate === dailyRate,
    );
    const agora = semHistorico && !semanaIgual ? l[0]!.rate : dailyRate;
    const pct = (agora / ref.rate - 1) * 100;
    if (Math.abs(pct) < 5) continue;
    const janela = l.filter((x) => x.at >= desde).reverse();
    const de = ref.rate;
    const em = janela.find((x) => Math.abs(x.rate / de - 1) * 100 >= 5)?.at ?? null;
    b.rate.mudancaPct = pct;
    b.rate.mudancaEm = em;
  }
  return [...best.values()].map((b) => b.rate);
}

export function useOurRates() {
  return useQuery({
    queryKey: ["our-rate-snapshots"],
    staleTime: CACHE_MS,
    refetchInterval: RENOVAR_MS,
    queryFn: () => carregarNossas(),
  });
}

/** Dias que uma mudança de preço tem para agir antes de a fila sugerir outra no mesmo sentido. */
export const JANELA_MUDANCA_DIAS = 5;

/** Data da última coleta da nossa tarifa (para o painel de saúde dos dados). */
export function useOurRateFreshness() {
  return useQuery({
    queryKey: ["our-rate-freshness"],
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase
        .from("our_rate_snapshots")
        .select("collected_at")
        .order("collected_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      return ((data ?? []) as { collected_at: string }[])[0]?.collected_at ?? null;
    },
  });
}
