/**
 * Chave de comparação de categoria: sem acentos, minúsculas e só letras e números ("Fullsize Suv" = "Fullsize SUV" = "full size suv").
 * Casa a tarifa (our_rate_snapshots) com a ocupação (payload do HQ) e com as coletas de concorrentes; a categoria exibida segue como veio.
 */
export const normCategoria = (c: string | null | undefined) =>
  (c ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Chave "data|categoria normalizada" dos mapas de tarifa e de coletas. */
export const rateKey = (date: string, category: string | null | undefined) =>
  `${date}|${normCategoria(category)}`;

/**
 * SUV Executive 7 e 8 lugares são o mesmo carro (Suburban/Yukon XL), com a mesma tarifa: uma categoria só no Planejamento de frota
 * (16/12/2026) e na Precificação (30/12/2026). O HQ e o banco seguem com as duas; a união é feita na leitura.
 */
const UNIR: Record<string, string> = {
  "SUV Executive 7 Seats": "SUV Executive",
  "SUV Executive 8 Seats": "SUV Executive",
};
export const unirCategoria = <T extends string | null | undefined>(c: T): T =>
  ((c && UNIR[c]) ?? c) as T;
/** Nomes no HQ e no banco de uma categoria nossa (SUV Executive → as duas; as demais, ela mesma). */
export const nomesHq = (c: string): string[] => {
  const nomes = Object.keys(UNIR).filter((n) => UNIR[n] === unirCategoria(c));
  return nomes.length ? nomes : [c];
};
