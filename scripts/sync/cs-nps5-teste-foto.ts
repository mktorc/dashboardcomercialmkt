// Manda AGORA a mensagem da nota 5 com a foto, só aos contatos de teste (CONTATOS_TESTE_NPS5).
// O contato precisa ter escrito nas últimas 24 h (janela do WhatsApp).
// Uso: bun --env-file=.env.local scripts/sync/cs-nps5-teste-foto.ts
import { testarFotoNps5 } from "@/lib/sync/cs-mensagens.server";

testarFotoNps5().then(
  (r) => {
    console.log(JSON.stringify(r));
    process.exit(r.every((x) => !x["erro"]) ? 0 : 1);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
