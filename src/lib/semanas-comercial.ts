import { quedaFora } from "@/lib/avisos-marketing";

/** Oportunidades mínimas na semana para dar veredito (por vendedor, a semana tem poucas). */
export const MINIMO_SEMANA = 15;

const DIA = 86_400_000;
const BRT = 3 * 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type Semana = {
  inicio: string;
  fim: string;
  /** Semana corrente, ainda não terminou. */
  parcial: boolean;
  dias: number;
  oportunidades: number;
  reservas: number;
  faturamento: number;
  conversao: number;
};

/** As últimas `n` semanas (segunda a domingo), da corrente para trás. Datas em yyyy-mm-dd. */
export function semanasComercial(
  oportunidades: { created_at: string }[],
  reservas: { created_at: string; status: string; rack_rate?: number | null }[],
  hoje: string,
  n = 6,
): Semana[] {
  const h = Date.parse(`${hoje}T00:00:00Z`);
  const segunda = h - ((new Date(h).getUTCDay() + 6) % 7) * DIA;
  const semanas = Array.from({ length: n }, (_, i) => {
    const ini = segunda - i * 7 * DIA;
    const fim = Math.min(ini + 6 * DIA, h);
    return {
      inicio: iso(ini),
      fim: iso(fim),
      parcial: fim < ini + 6 * DIA,
      dias: Math.round((fim - ini) / DIA) + 1,
      oportunidades: 0,
      reservas: 0,
      faturamento: 0,
      conversao: 0,
    };
  });
  const achar = (dia: string) => semanas.find((s) => dia >= s.inicio && dia <= s.fim);
  // Oportunidades pelo dia de Brasília, como no resto do painel; reservas pela data gravada.
  oportunidades.forEach((o) => {
    const s = achar(iso(Date.parse(o.created_at) - BRT));
    if (s) s.oportunidades++;
  });
  reservas.forEach((r) => {
    if (r.status !== "confirmed") return;
    const s = achar(r.created_at.slice(0, 10));
    if (!s) return;
    s.reservas++;
    s.faturamento += r.rack_rate ?? 0;
  });
  semanas.forEach((s) => (s.conversao = s.oportunidades ? s.reservas / s.oportunidades : 0));
  return semanas;
}

/**
 * A semana corrente contra as 4 anteriores somadas: melhor ou pior só quando a conversão
 * foge da oscilação comum (mesmo teste dos avisos); senão, dentro do normal.
 */
export function vereditoSemana(semanas: Semana[]) {
  const [atual, ...resto] = semanas;
  const base = resto.slice(0, 4);
  if (!atual || base.length < 4 || atual.oportunidades < MINIMO_SEMANA) return null;
  const n0 = base.reduce((t, s) => t + s.oportunidades, 0);
  const x0 = base.reduce((t, s) => t + s.reservas, 0);
  const { oportunidades: n1, reservas: x1 } = atual;
  const p1 = x1 / n1;
  const p0 = n0 ? x0 / n0 : 0;
  const tipo = quedaFora(n1, x1, n0, x0, MINIMO_SEMANA)
    ? "pior"
    : quedaFora(n0, x0, n1, x1, MINIMO_SEMANA)
      ? "melhor"
      : "normal";
  return { tipo, p1, p0 } as const;
}
