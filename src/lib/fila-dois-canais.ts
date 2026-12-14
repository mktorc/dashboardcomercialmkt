// Cliente que chama no Instagram e no WhatsApp: reconhece o número que ele digita na conversa.
export type AvisoDoisCanais = {
  dono: string; // vendedor do primeiro contato: fica com o cliente
  com: string; // com quem o outro atendimento está agora
  canal: "WhatsApp" | "Instagram"; // atendimento a transferir
  nome: string | null; // nome do contato nesse canal
};

/** Jeitos de escrever o mesmo número do WhatsApp: com e sem código do país e, no Brasil, com e sem o 9. */
export function formasDoNumero(whats: string | null | undefined): string[] {
  const d = (whats ?? "").replace(/\D/g, "");
  if (d.length < 10) return [];
  const br = d.match(/^55(\d{2})9?(\d{8})$/);
  if (br)
    return ["55", ""].flatMap((pais) => [`${pais}${br[1]}9${br[2]}`, `${pais}${br[1]}${br[2]}`]);
  return /^1\d{10}$/.test(d) ? [d, d.slice(1)] : [d];
}

/** Telefones digitados numa mensagem (com DDD). Links e códigos longos não contam. */
export function numerosNoTexto(texto: string | null | undefined): string[] {
  const limpo = (texto ?? "").replace(/https?:\/\/\S+/gi, " ");
  const achados = limpo.match(/(?<![\w/])\+?\(?\d(?:[ ().-]{0,3}\d){9,14}(?![\w/])/g) ?? [];
  const numeros = achados.flatMap((a) => {
    const d = a.replace(/\D/g, "").replace(/^0+/, "");
    const valido =
      d.length === 10 ||
      d.length === 11 ||
      /^55\d{10,11}$/.test(d) ||
      (a[0] === "+" && d.length > 9);
    return valido ? [d] : [];
  });
  return [...new Set(numeros)];
}
