// Sugestões para a aba Regras: o sistema propõe, o usuário aprova. Nada aqui muda regra sozinho.
import { grupoDe, NA_JANELA, regrasDe, type Decisao, type DecisaoConfig } from "./decisao";
import type { PaceRow } from "./occupancy-pace";
import type { LinhaCalibracao } from "./resultado-decisoes";

/** Mínimo de decisões avaliadas em cada faixa comparada para propor um ajuste. */
export const AMOSTRA_MIN = 20;
/** Diferença (p.p. de "deu certo") abaixo da qual duas faixas contam como iguais. */
export const EMPATE_PP = 5;
/** Sugestão ignorada não volta por estes dias. */
export const IGNORAR_DIAS = 30;

export type CampoAjustavel = "baixarFortePct" | "baixarMedioPct" | "subirFortePct";

export type SugestaoAjuste = {
  chave: string;
  campo: CampoAjustavel;
  titulo: string;
  de: number;
  para: number;
  porque: string;
};

const taxa = (l: LinhaCalibracao | undefined) => (l && l.n ? (l.ok / l.n) * 100 : null);
const pctTxt = (v: number) => `${Math.round(v)}%`;

/**
 * Propõe ajustes dos degraus pelo resultado das sugestões seguidas:
 * - Baixar: cortes de 13%+ não deram mais certo que os de 8–12% → degrau forte desce 3 p.p.;
 *   deram bem mais certo (≥ 15 p.p.) → degrau médio sobe 2 p.p. (o médio está fraco).
 * - Subir: subidas de 13%+ mantiveram o ritmo em 80%+ → sobe 3 p.p.; em menos de 50% → desce 3 p.p.
 */
export function sugerirAjustes(
  calib: LinhaCalibracao[],
  regras0: Partial<DecisaoConfig> | null | undefined,
  ignoradas: Record<string, string> = {},
  hoje = new Date().toISOString().slice(0, 10),
): SugestaoAjuste[] {
  const r = regrasDe(regras0);
  const f = (g: "baixar" | "subir", faixa: string) =>
    calib.find((l) => l.grupo === g && l.faixa === faixa);
  const out: SugestaoAjuste[] = [];
  const b8 = f("baixar", "8% a 12%");
  const b13 = f("baixar", "13% ou mais");
  const t8 = taxa(b8);
  const t13 = taxa(b13);
  if (b8 && b13 && b8.n >= AMOSTRA_MIN && b13.n >= AMOSTRA_MIN && t8 != null && t13 != null) {
    if (t13 <= t8 + EMPATE_PP && r.baixarFortePct - 3 > r.baixarMedioPct) {
      out.push({
        chave: `baixarFortePct:${r.baixarFortePct}->${r.baixarFortePct - 3}`,
        campo: "baixarFortePct",
        titulo: "Degrau forte do Baixar",
        de: r.baixarFortePct,
        para: r.baixarFortePct - 3,
        porque: `Os ${b13.n} cortes de 13% ou mais fecharam o gap em ${pctTxt(t13)} das vezes, quase o mesmo que os ${b8.n} de 8% a 12% (${pctTxt(t8)}). Cortar mais não trouxe mais reservas, só baixou a receita.`,
      });
    } else if (t13 >= t8 + 15 && r.baixarMedioPct + 2 < r.baixarFortePct) {
      out.push({
        chave: `baixarMedioPct:${r.baixarMedioPct}->${r.baixarMedioPct + 2}`,
        campo: "baixarMedioPct",
        titulo: "Degrau médio do Baixar",
        de: r.baixarMedioPct,
        para: r.baixarMedioPct + 2,
        porque: `Os cortes de 13% ou mais fecharam o gap em ${pctTxt(t13)} das vezes, contra ${pctTxt(t8)} dos de 8% a 12% (${b8.n} decisões). O degrau médio parece fraco demais.`,
      });
    }
  }
  const s13 = f("subir", "13% ou mais");
  const ts = taxa(s13);
  if (s13 && s13.n >= AMOSTRA_MIN && ts != null) {
    if (ts >= 80)
      out.push({
        chave: `subirFortePct:${r.subirFortePct}->${r.subirFortePct + 3}`,
        campo: "subirFortePct",
        titulo: "Subir forte",
        de: r.subirFortePct,
        para: r.subirFortePct + 3,
        porque: `As ${s13.n} subidas de 13% ou mais mantiveram o ritmo de vendas em ${pctTxt(ts)} das vezes: há espaço para subir mais.`,
      });
    else if (ts < 50 && r.subirFortePct - 3 >= 5)
      out.push({
        chave: `subirFortePct:${r.subirFortePct}->${r.subirFortePct - 3}`,
        campo: "subirFortePct",
        titulo: "Subir forte",
        de: r.subirFortePct,
        para: r.subirFortePct - 3,
        porque: `As ${s13.n} subidas de 13% ou mais só mantiveram o ritmo em ${pctTxt(ts)} das vezes: estão espantando reservas.`,
      });
  }
  const limite = (iso: string) =>
    new Date(Date.parse(iso) + IGNORAR_DIAS * 86400000).toISOString().slice(0, 10);
  return out.filter((x) => !(ignoradas[x.chave] && limite(ignoradas[x.chave]!) > hoje));
}

/** Ocupação a partir da qual uma data passada conta como "encheu" para o piso sugerido. */
export const PISO_OCUPACAO = 0.8;
export const PISO_MIN_DATAS = 10;

/**
 * Piso sugerido por categoria: a menor diária média (10º percentil) entre as datas passadas que encheram a frota (80%+).
 * Abaixo disso, a categoria nunca precisou ir para vender bem. É a diária paga nas reservas do HQ, não a cotação do site.
 */
export function pisosSugeridos(
  linhas: PaceRow[],
  hoje: string,
): Record<string, { valor: number; datas: number }> {
  const por = new Map<string, number[]>();
  for (const r of linhas) {
    if (r.d >= hoje) continue;
    const frota = r.g ?? r.f;
    if (!frota || r.a.length / frota < PISO_OCUPACAO) continue;
    const pagos = (r.m ?? []).filter((x) => x > 0);
    if (!pagos.length) continue;
    const media = pagos.reduce((a, b) => a + b, 0) / pagos.length;
    const l = por.get(r.c) ?? [];
    l.push(media);
    por.set(r.c, l);
  }
  const out: Record<string, { valor: number; datas: number }> = {};
  for (const [c, xs] of por) {
    if (xs.length < PISO_MIN_DATAS) continue;
    const ord = [...xs].sort((a, b) => a - b);
    out[c] = { valor: Math.floor(ord[Math.floor(ord.length * 0.1)]!), datas: xs.length };
  }
  return out;
}

export type EfeitoRegras = {
  /** Datas × categorias na janela de ação (as que a fila decide hoje) e quantas mudariam. */
  total: number;
  mudam: number;
  /** "passam a baixar", "baixam mais"…, da maior para a menor. */
  grupos: { texto: string; n: number }[];
};
type Comparavel = Pick<Decisao, "date" | "category" | "acao" | "sugerido" | "captura">;

/** O que muda na fila de hoje trocando as regras: a mesma data decidida com as de agora e com as do rascunho. */
export function efeitoRegras(antes: Comparavel[], depois: Comparavel[]): EfeitoRegras {
  const novo = new Map(depois.map((d) => [`${d.date}|${d.category}`, d]));
  const n = new Map<string, number>();
  let total = 0;
  for (const a of antes) {
    const b = novo.get(`${a.date}|${a.category}`);
    if (!b || !NA_JANELA(a.captura?.janela ?? null)) continue;
    total++;
    const [ga, gb] = [grupoDe(a.acao), grupoDe(b.acao)];
    const [pa, pb] = [a.sugerido?.min ?? null, b.sugerido?.min ?? null];
    const verbo = { baixar: "baixar", subir: "subir" } as Record<string, string>;
    let t: string | null = null;
    if (ga !== gb)
      t = verbo[gb]
        ? `passam a ${verbo[gb]}`
        : verbo[ga]
          ? `deixam de ${verbo[ga]}`
          : "mudam de ação";
    else if (pa != null && pb != null && Math.abs(pa - pb) >= 1)
      t =
        ga === "baixar"
          ? pb < pa
            ? "baixam mais"
            : "baixam menos"
          : pb > pa
            ? "sobem mais"
            : "sobem menos";
    if (t) n.set(t, (n.get(t) ?? 0) + 1);
  }
  const grupos = [...n].map(([texto, q]) => ({ texto, n: q })).sort((x, y) => y.n - x.n);
  return { total, mudam: grupos.reduce((s, g) => s + g.n, 0), grupos };
}
