/**
 * Índice da aba Documentação: as seções, a ordem e DE ONDE cada uma parte (`parteDe`). O "Leva a" de cada seção é calculado
 * daqui (o inverso), então as duas pontas de uma ligação nunca discordam. O texto fica em components/precificacao/Documentacao.tsx.
 */
export type SecaoDocId =
  | "objetivo"
  | "dados"
  | "meta"
  | "previsto"
  | "ocupacao"
  | "mercado"
  | "historico"
  | "decisao"
  | "ritmo"
  | "baixar"
  | "desconto"
  | "aumento"
  | "travas"
  | "quando"
  | "confianca"
  | "fila"
  | "cartao"
  | "exemplo"
  | "depois"
  | "aberto"
  | "glossario";

export type SecaoDoc = {
  id: SecaoDocId;
  titulo: string;
  grupo: string;
  /** A resposta em uma frase, para quem só vai ler isto. */
  resumo: string;
  parteDe: SecaoDocId[];
};

export const SECOES_DOC: SecaoDoc[] = [
  {
    id: "objetivo",
    titulo: "O objetivo",
    grupo: "Ponto de partida",
    resumo:
      "Faturar mais por carro do que no melhor ano que já tivemos, em cada data e categoria. Toda regra daqui existe para isso.",
    parteDe: [],
  },
  {
    id: "dados",
    titulo: "De onde vêm os dados",
    grupo: "Ponto de partida",
    resumo: "Reservas e frota do HQ, nossa tarifa no site e o preço dos concorrentes.",
    parteDe: [],
  },
  {
    id: "meta",
    titulo: "A meta: o melhor ano",
    grupo: "O dinheiro",
    resumo:
      "Dos 2 últimos anos, vale o que mais faturou por carro naquela época. Pode não ser o que mais lotou.",
    parteDe: ["objetivo", "dados"],
  },
  {
    id: "previsto",
    titulo: "O previsto: onde vamos terminar",
    grupo: "O dinheiro",
    resumo: "O que já está reservado mais o que ainda costuma entrar, se o preço não mudar.",
    parteDe: ["dados", "meta"],
  },
  {
    id: "ocupacao",
    titulo: "Sinal de ocupação",
    grupo: "Os três sinais",
    resumo:
      "Estamos vendendo mais ou menos carros do que o melhor ano tinha vendido a esta altura?",
    parteDe: ["dados", "meta"],
  },
  {
    id: "mercado",
    titulo: "Sinal de mercado",
    grupo: "Os três sinais",
    resumo: "Nossa tarifa está acima, igual ou abaixo do preço do meio dos concorrentes?",
    parteDe: ["dados"],
  },
  {
    id: "historico",
    titulo: "Sinal do nosso histórico",
    grupo: "Os três sinais",
    resumo: "Nossa tarifa está na faixa de preço que mais rendeu por carro nesta época?",
    parteDe: ["dados"],
  },
  {
    id: "decisao",
    titulo: "Baixar, manter ou subir",
    grupo: "A decisão",
    resumo:
      "A ocupação diz para que lado olhar. O previsto contra a meta diz se é preciso mexer no preço.",
    parteDe: ["meta", "previsto", "ocupacao"],
  },
  {
    id: "ritmo",
    titulo: "No ritmo, mas faturando menos",
    grupo: "A decisão",
    resumo:
      "Se vendemos igual ao melhor ano e faturamos menos, a diária está baixa: o preço dos carros livres sobe um pouco.",
    parteDe: ["decisao", "previsto", "ocupacao", "mercado", "historico"],
  },
  {
    id: "baixar",
    titulo: "Baixar ou revisar canais",
    grupo: "A decisão",
    resumo:
      "Só baixamos quando o preço pode ser o problema. Se já somos baratos, o problema é outro.",
    parteDe: ["decisao", "mercado", "historico"],
  },
  {
    id: "desconto",
    titulo: "Quanto baixar",
    grupo: "A decisão",
    resumo: "Quanto maior o atraso, maior o desconto, até o ponto em que a meta ainda é possível.",
    parteDe: ["baixar", "ocupacao", "meta"],
  },
  {
    id: "aumento",
    titulo: "Quanto subir",
    grupo: "A decisão",
    resumo: "Quanto maior o adiantamento, maior o aumento. Se vai faltar carro, sobe mais.",
    parteDe: ["decisao", "ritmo", "ocupacao", "previsto"],
  },
  {
    id: "travas",
    titulo: "O que pode segurar a mudança",
    grupo: "A decisão",
    resumo: "Época que costuma esgotar, dia isolado, piso de preço e mudança recente. Nesta ordem.",
    parteDe: ["desconto", "aumento"],
  },
  {
    id: "quando",
    titulo: "Quando agir",
    grupo: "A fila",
    resumo: "Só entra em “Decidir hoje” a data em que mexer no preço agora muda o resultado.",
    parteDe: ["dados"],
  },
  {
    id: "confianca",
    titulo: "Confiança",
    grupo: "A fila",
    resumo: "Alta quando os sinais concordam com a decisão, baixa quando algum discorda.",
    parteDe: ["ocupacao", "mercado", "historico", "decisao"],
  },
  {
    id: "fila",
    titulo: "A ordem da fila",
    grupo: "A fila",
    resumo: "Primeiro onde mais dinheiro depende das vendas dos próximos 14 dias.",
    parteDe: ["meta", "previsto", "quando", "confianca"],
  },
  {
    id: "cartao",
    titulo: "Como ler um cartão",
    grupo: "Na prática",
    resumo: "Cada parte do cartão e a seção que explica de onde ela sai.",
    parteDe: ["decisao", "desconto", "aumento", "travas", "fila"],
  },
  {
    id: "exemplo",
    titulo: "Um exemplo do começo ao fim",
    grupo: "Na prática",
    resumo: "Uma decisão real, com a conta de cada passo.",
    parteDe: ["previsto", "baixar", "desconto", "travas", "fila"],
  },
  {
    id: "depois",
    titulo: "Depois que você decide",
    grupo: "Na prática",
    resumo: "O preço vai para o HQ, e a aba Resultados confere se funcionou.",
    parteDe: ["cartao"],
  },
  {
    id: "aberto",
    titulo: "O que ainda não fecha",
    grupo: "Consulta",
    resumo: "Pontos em que a lógica tem limite ou em que uma regra não conversa com a outra.",
    parteDe: ["decisao", "previsto", "mercado"],
  },
  {
    id: "glossario",
    titulo: "Glossário",
    grupo: "Consulta",
    resumo: "As palavras que aparecem nas telas.",
    parteDe: [],
  },
];

export const secaoDoc = (id: SecaoDocId) => SECOES_DOC.find((s) => s.id === id)!;
/** Seções que partem desta (o inverso de `parteDe`). */
export const levaA = (id: SecaoDocId) =>
  SECOES_DOC.filter((s) => s.parteDe.includes(id)).map((s) => s.id);
export const GRUPOS_DOC = [...new Set(SECOES_DOC.map((s) => s.grupo))];

/** Sem acento e em minúsculas, com o MESMO comprimento (para achar o trecho no texto original). */
export const semAcento = (t: string) =>
  [...t]
    .map((c) => (c.length === 1 ? (c.normalize("NFD")[0] ?? c) : "  "))
    .join("")
    .toLowerCase();

/** Trecho do texto em volta da primeira vez que a busca aparece; null se não aparece. */
export function trecho(texto: string, busca: string, margem = 60) {
  const q = semAcento(busca.trim());
  if (q.length < 2) return null;
  const i = semAcento(texto).indexOf(q);
  if (i < 0) return null;
  const de = Math.max(0, i - margem);
  const ate = Math.min(texto.length, i + q.length + margem);
  return {
    antes: `${de > 0 ? "…" : ""}${texto.slice(de, i)}`,
    achado: texto.slice(i, i + q.length),
    depois: `${texto.slice(i + q.length, ate)}${ate < texto.length ? "…" : ""}`,
  };
}
