// Período de retirada e devolução que o cliente escreveu na conversa ("27/12 a 02/01", "dia 5/1 até 12/1/27").
// shortcut: só lê datas com barra ou hífen (dd/mm); "5 de janeiro" fica de fora. Ampliar se a cobertura for baixa.

/** As duas primeiras datas válidas do texto, em AAAA-MM-DD. Sem ano: a próxima ocorrência a partir de hoje. */
export function periodoNoTexto(
  texto: string,
  hoje = new Date(),
): { de: string; ate: string } | null {
  const base = Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate());
  const datas: number[] = [];
  for (const m of texto.matchAll(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/g)) {
    const [d, mes] = [Number(m[1]), Number(m[2])];
    if (d < 1 || d > 31 || mes < 1 || mes > 12) continue;
    let ano = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : hoje.getUTCFullYear();
    let t = Date.UTC(ano, mes - 1, d);
    if (new Date(t).getUTCDate() !== d) continue; // 31/02
    if (!m[3] && t < base) t = Date.UTC(++ano, mes - 1, d);
    if (t < base || t > base + 400 * 864e5) continue;
    datas.push(t);
    if (datas.length === 2) break;
  }
  if (datas.length < 2) return null;
  const a = datas[0]!;
  let b = datas[1]!;
  if (b < a)
    b = Date.UTC(
      new Date(b).getUTCFullYear() + 1,
      new Date(b).getUTCMonth(),
      new Date(b).getUTCDate(),
    );
  if (b - a > 90 * 864e5) return null;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { de: iso(a), ate: iso(b) };
}
