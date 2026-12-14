/**
 * Os dois erros de preço da aba Mesa e pátio numa lista só: vender barato e cedo demais (mesa) e ficar com carro parado com preço
 * alto (pátio). Aqui só se diz se o erro de um mês está acontecendo de novo agora; as contas ficam em dinheiro-mesa e dinheiro-patio.
 */
import type { AcaoMesa } from "./dinheiro-mesa";
import { PATIO_PADRAO } from "./dinheiro-patio";

/** agora = está acontecendo de novo; olho = ainda pode acontecer; nao = este ano não está se repetindo. */
export type Repete = "agora" | "olho" | "nao";

export function repeteMesa(tipo: AcaoMesa["tipo"]): Repete {
  if (tipo === "repetindo" || tipo === "acelerado") return "agora";
  if (tipo === "atrasado" || tipo === "passou" || tipo === "sem-padrao") return "nao";
  return "olho";
}

/** `acima`: tarifa de hoje, já convertida em diária paga, ÷ diária normal do mês − 1; null sem tarifa publicada. */
export function repetePatio(acima: number | null): Repete {
  if (acima == null) return "olho";
  return acima >= PATIO_PADRAO.precoAcima ? "agora" : acima > 0 ? "olho" : "nao";
}

/** "12 pontos acima do normal", "37 pontos abaixo do normal" ou "no normal": o lado sempre escrito, nunca só o sinal. */
export function contraNormal(pp: number): string {
  const n = Math.abs(Math.round(pp));
  return n === 0
    ? "no normal"
    : `${n} ${n === 1 ? "ponto" : "pontos"} ${pp > 0 ? "acima" : "abaixo"} do normal`;
}
