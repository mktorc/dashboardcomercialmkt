// Objeções dos clientes nas conversas do ClickMassa: categorias (usadas pelo Gemini e pela tela) e transcrição.

export const CATEGORIAS = [
  {
    id: "preco",
    nome: "Preço / achou caro",
    frase: "O preço",
    desc: "valor da diária ou total alto",
  },
  {
    id: "concorrente",
    nome: "Comparando com outra locadora",
    frase: "A comparação com outra locadora",
    desc: "citou outra locadora, site ou cotação",
  },
  {
    id: "caucao_cartao",
    nome: "Caução / cartão de crédito",
    frase: "A caução no cartão",
    desc: "bloqueio, limite, não tem cartão internacional",
  },
  {
    id: "pagamento",
    nome: "Forma de pagamento",
    frase: "A forma de pagamento",
    desc: "parcelamento, pix, sinal, câmbio, IOF",
  },
  {
    id: "seguro",
    nome: "Seguro / proteção",
    frase: "O seguro",
    desc: "dúvida ou resistência sobre seguros e coberturas",
  },
  {
    id: "taxas_extras",
    nome: "Taxas e extras",
    frase: "As taxas e extras",
    desc: "pedágio, cadeirinha, motorista adicional, taxa de aeroporto",
  },
  {
    id: "motorista",
    nome: "Motorista / documentos",
    frase: "A documentação do motorista",
    desc: "idade, CNH, PID, habilitação",
  },
  {
    id: "carro_disponibilidade",
    nome: "Carro / disponibilidade",
    frase: "O carro ou a disponibilidade",
    desc: "categoria, modelo, tamanho, falta de carro",
  },
  {
    id: "logistica",
    nome: "Retirada e devolução",
    frase: "A retirada e devolução",
    desc: "local, horário, transfer, aeroporto",
  },
  {
    id: "confianca",
    nome: "Confiança na empresa",
    frase: "A confiança na empresa",
    desc: "medo de golpe, avaliações, empresa pequena",
  },
  {
    id: "indecisao",
    nome: "Viagem indefinida",
    frase: "A viagem ainda indefinida",
    desc: "ainda não tem passagem/datas, vai pensar, consultar alguém",
  },
  {
    id: "outro",
    nome: "Outro",
    frase: "Uma objeção fora das categorias",
    desc: "objeção que não cabe nas anteriores",
  },
] as const;

export type CategoriaId = (typeof CATEGORIAS)[number]["id"];
/** Para abrir frase: "O preço é a objeção que mais aparece." */
export const FRASE_CATEGORIA = Object.fromEntries(CATEGORIAS.map((c) => [c.id, c.frase])) as Record<
  string,
  string
>;
export const NOME_CATEGORIA = Object.fromEntries(CATEGORIAS.map((c) => [c.id, c.nome])) as Record<
  string,
  string
>;

export type Analise = {
  resumo: string;
  interesse: string;
  resultado: string;
  nota_atendimento: number;
  objecoes: {
    categoria: CategoriaId;
    fala_cliente: string;
    resposta_vendedor?: string;
    contornou: "sim" | "parcial" | "nao" | "sem_resposta";
    sugestao?: string;
  }[];
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});

/** Conversa em texto para o Gemini: só mensagens com texto, sem notas internas, sem a assinatura "*Nome*:". */
export function montarTranscricao(payload: unknown) {
  const ticket = obj(obj(payload)["ticket"]);
  const msgs = (Array.isArray(ticket["messages"]) ? ticket["messages"] : []).map(obj);
  let falasCliente = 0;
  const linhas: string[] = [];
  for (const m of msgs) {
    if (m["note"] || m["isDeleted"]) continue;
    const texto = String(m["body"] ?? m["caption"] ?? "")
      .replace(/^\*[^*\n]{1,40}\*:\s*\n?/, "")
      .trim();
    if (!texto || /^https?:\/\/\S+$/.test(texto)) continue;
    const cliente = !m["fromMe"];
    if (cliente) falasCliente++;
    const hora = String(m["createdAt"] ?? "")
      .slice(0, 16)
      .replace("T", " ");
    linhas.push(`[${hora}] ${cliente ? "CLIENTE" : "VENDEDOR"}: ${texto.slice(0, 1500)}`);
  }
  const fechado = Number(ticket["closedAt"]);
  return {
    // shortcut: corta conversas enormes no fim; aumentar se aparecerem atendimentos longos sem análise boa.
    texto: linhas.join("\n").slice(-40_000),
    falasCliente,
    canal: (obj(ticket["whatsapp"])["name"] as string | undefined) ?? null,
    finalizadoEm: Number.isFinite(fechado) && fechado > 0 ? new Date(fechado).toISOString() : null,
  };
}
