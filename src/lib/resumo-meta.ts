import { brl } from "@/lib/analytics";

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
export const nomeDoMes = (ym: string) => MESES[Number(ym.slice(5, 7)) - 1] ?? "";
export const diasNoMes = (ym: string) =>
  new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();

/** Dias que sobram depois de hoje, só quando o recorte termina no mês corrente. */
export const diasRestantes = (to: string, hoje: string) =>
  to.slice(0, 7) === hoje.slice(0, 7) ? Math.max(0, diasNoMes(to) - Number(hoje.slice(8, 10))) : 0;

/** A frase de abertura do painel: quanto falta, e quanto por dia para chegar. Datas em yyyy-mm-dd. */
export function resumoMeta({
  vendido,
  meta,
  from,
  to,
  hoje,
}: {
  vendido: number;
  meta: number;
  from: string;
  to: string;
  hoje: string;
}) {
  // Recorte que não começa no dia 1º não se compara com a meta do mês inteiro.
  if (meta <= 0 || !from.endsWith("-01"))
    return {
      titulo: `${brl(vendido)} vendidos no período`,
      detalhe: null,
      comparavel: false,
      projecao: null,
    };
  const alvo = from.slice(0, 7) === to.slice(0, 7) ? `de ${nomeDoMes(to)}` : "do período";
  const falta = meta - vendido;
  if (falta <= 0)
    return {
      titulo: `Meta ${alvo} batida`,
      detalhe: `${brl(vendido)} vendidos, ${brl(-falta)} acima da meta de ${brl(meta)}.`,
      comparavel: true,
      projecao: null,
    };
  // shortcut: ritmo linear do mês até hoje, só a partir do 3º dia, quando já há base.
  const passados = Number(hoje.slice(8, 10));
  const projecao =
    to >= hoje && to.slice(0, 7) === hoje.slice(0, 7) && passados >= 3
      ? (vendido / passados) * diasNoMes(to)
      : null;
  const base = `${brl(vendido)} vendidos de ${brl(meta)}.`;
  // Dias que sobram depois de hoje, só quando o recorte termina no mês corrente.
  const dias = diasRestantes(to, hoje);
  if (dias <= 0)
    return {
      titulo: `${to >= hoje ? "Faltam" : "Faltaram"} ${brl(falta)} para a meta ${alvo}`,
      detalhe: base,
      comparavel: true,
      projecao: null,
    };
  return {
    projecao,
    titulo: `Faltam ${brl(falta)} para a meta ${alvo}`,
    detalhe: `${base} Para chegar lá: ${brl(falta / dias)} por dia ${dias === 1 ? "no dia que resta" : `nos ${dias} dias que restam`}.`,
    comparavel: true,
  };
}

/** Dia a dia acumulado até `to`; a linha esperada segue até o fim do mês. */
export function serieAcumulada(
  porDia: Record<string, string | number>[],
  from: string,
  to: string,
  hoje: string,
  esperadoAte: (dia: string) => number,
) {
  const fim = `${to.slice(0, 7)}-${String(diasNoMes(to)).padStart(2, "0")}`;
  const limite = to < hoje ? to : hoje;
  let soma = 0;
  const serie: { dia: string; vendido: number | null; esperado: number | null }[] = [];
  for (let t = Date.parse(from), i = 0; t <= Date.parse(fim); t += 86_400_000, i++) {
    const iso = new Date(t).toISOString().slice(0, 10);
    Object.entries(porDia[i] ?? {}).forEach(([k, v]) => {
      if (k !== "dia") soma += Number(v) || 0;
    });
    serie.push({
      dia: `${iso.slice(8)}/${iso.slice(5, 7)}`,
      vendido: iso <= limite ? soma : null,
      esperado: esperadoAte(iso),
    });
  }
  return serie;
}
