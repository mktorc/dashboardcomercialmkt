// Regras do aviso "fila sem vendedor" (sem banco nem rede, para testar).
export const INTERVALO_ALERTA_MS = 30 * 60_000;

/** Avisa se chegou lead depois do último aviso e já passaram 30 min dele. */
export function deveAvisar(chegadas: string[], ultimoAviso: string | null, agora: number): boolean {
  if (!chegadas.length) return false;
  if (!ultimoAviso) return true;
  const ultimo = Date.parse(ultimoAviso);
  return agora - ultimo >= INTERVALO_ALERTA_MS && chegadas.some((c) => Date.parse(c) > ultimo);
}

export function textoAviso(n: number): string {
  return n === 1
    ? "1 lead esperando e nenhum vendedor recebendo. Ligue alguém na fila."
    : `${n} leads esperando e nenhum vendedor recebendo. Ligue alguém na fila.`;
}
