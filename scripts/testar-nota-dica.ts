/**
 * Testa a dica da Fila. Sem --ticket só mostra o texto; com --ticket=ID grava a nota interna nesse atendimento
 * (use um atendimento seu, nunca de cliente) e depois confere no ClickMassa que ela entrou como nota.
 * --ver=ticket:contato só MOSTRA a nota completa que esse atendimento receberia (lê as datas da conversa).
 * Uso: npx tsx scripts/testar-nota-dica.ts --canal="Campanha Meta" [--ticket=123] [--ver=457804:302563]
 */
import {
  gravarNota,
  periodoDoAtendimento,
  textoDica,
  textoDisponibilidade,
} from "@/lib/sync/fila-nota-dica.server";

const arg = (k: string) =>
  new RegExp(`--${k}=([^\\s]+(?: [^-][^\\s]*)*)`).exec(process.argv.slice(2).join(" "))?.[1];
const canal = arg("canal") ?? "Campanha Meta";
const texto = await textoDica(canal);
console.log(texto ?? `(sem dica para ${canal})`);
const ver = arg("ver")?.split(":").map(Number);
if (ver?.length === 2) {
  const p = await periodoDoAtendimento(ver[0]!, ver[1]!);
  console.log(
    p ? await textoDisponibilidade(p.de, p.ate) : "(cliente ainda não escreveu as datas)",
  );
}
const ticket = Number(arg("ticket"));
if (texto && ticket) console.log((await gravarNota(ticket, `[TESTE] ${texto}`)) ?? "nota gravada");
