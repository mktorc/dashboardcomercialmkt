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
    id: "sem_disponibilidade",
    nome: "Sem carro nas datas",
    frase: "A falta de carro nas datas pedidas",
    desc: "a frota estava esgotada para as datas ou a categoria pedida; o cliente queria alugar e não havia carro",
  },
  {
    id: "modelo_carro",
    nome: "Modelo / tamanho do carro",
    frase: "A dúvida sobre o modelo do carro",
    desc: "dúvida ou preferência sobre modelo, tamanho, lugares, malas, estado ou tipo do carro (havia carro disponível)",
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

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** O mesmo número de dias logo antes do período escolhido. */
export function periodoAnterior(from: string, to: string) {
  const ini = new Date(`${from}T00:00:00`);
  const dias = Math.round((new Date(`${to}T00:00:00`).getTime() - ini.getTime()) / 864e5) + 1;
  const ate = new Date(ini);
  ate.setDate(ate.getDate() - 1);
  const de = new Date(ate);
  de.setDate(de.getDate() - dias + 1);
  return { de: iso(de), ate: iso(ate), dias };
}

/** Dica curta por objeção (do roteiro de objeções), para a nota interna da Fila. */
export const DICA_OBJECAO: Record<string, string> = {
  sem_disponibilidade:
    "Se faltar a categoria pedida, ofereça na mesma mensagem a mais próxima disponível (inclusive superior), outra data ou horário, ou lista de espera com prazo.",
  modelo_carro:
    "Pergunte quantas pessoas e malas e indique a categoria que comporta; explique que o modelo exato depende da frota do dia.",
  concorrente:
    'Antes de aceitar o "já aluguei" ou o "achei mais barato", peça a cotação do concorrente e compare item por item (seguros, motorista, taxas).',
  preco:
    "Mostre o que está incluso e a diária, não só o total; pergunte o valor que o cliente tinha em mente e ofereça categoria menor ou outra forma de pagamento.",
  indecisao:
    "Combine dia e hora para retomar e ofereça reservar com o sinal para travar tarifa e disponibilidade.",
  logistica: "Confirme o local de retirada e devolução antes de mandar a cotação.",
  pagamento: "Responda logo com o valor à vista e parcelado, em real e em dólar, e explique o IOF.",
  taxas_extras:
    "Diga de início o que está incluso e o que é cobrado à parte (pedágio, estacionamento).",
  seguro: "Explique as coberturas incluídas no valor antes de o cliente perguntar.",
  caucao_cartao:
    "Explique a caução no cartão logo no início e as alternativas se o cliente não tiver cartão internacional.",
  motorista:
    "Peça a CNH de todos os motoristas e explique as regras de idade e documento logo de início.",
  confianca:
    "Mande as avaliações dos clientes e explique que o atendimento é brasileiro do início ao fim.",
};

/** Categorias do HQ: o carro que o cliente pediu, para a demanda recusada do Planejamento de frota. */
export const CARROS_HQ = [
  "Midsize Sedan",
  "Midsize Suv",
  "Fullsize Suv",
  "Mini Van 8 Seats",
  "SUV Executive 7 Seats",
  "SUV Executive 8 Seats",
  "Van 12 Seats",
  "Luxury",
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
    carro_pedido?: string;
    retirada_pedida?: string;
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
