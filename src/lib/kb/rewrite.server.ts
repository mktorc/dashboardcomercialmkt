// Reescrita da pergunta antes da busca: o atendente escreve como o cliente fala
// ("quanto fica bloqueado no cartão?") e o documento usa o termo interno ("caução").
// Uma chamada curta ao Gemini devolve termos de busca; se demorar ou falhar, segue sem eles.

const PROMPT = `Você ajuda a buscar documentos internos de uma locadora de carros em Orlando (EUA) que atende brasileiros.
Transforme a pergunta do atendente em termos de busca: palavras-chave, sinônimos e os termos técnicos que um manual interno usaria.
Pense no assunto real por trás da pergunta (ex.: "valor bloqueado no cartão" = caução, depósito, pré-autorização; "se bater o carro" = sinistro, franquia, seguro).
Inclua termos em português e, se fizer sentido, em inglês ou espanhol.
Responda SÓ com os termos separados por vírgula, no máximo 15, sem explicação.`;

export async function rewriteQuery(
  apiKey: string,
  question: string,
  previous: string,
  timeoutMs = 2000,
): Promise<string> {
  const { callWithFallback } = await import("./gemini.server");
  const text = previous
    ? `Pergunta anterior (contexto): ${previous.slice(0, 500)}\nPergunta: ${question}`
    : `Pergunta: ${question}`;
  const work = (async () => {
    const res = await callWithFallback(
      apiKey,
      (model) =>
        fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: PROMPT }] },
              contents: [{ role: "user", parts: [{ text }] }],
              generationConfig: { maxOutputTokens: 200, temperature: 0 },
            }),
            signal: AbortSignal.timeout(timeoutMs),
          },
        ),
      300,
      true,
    );
    if (!res.ok) return "";
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    return (data.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? "")
      .join("")
      .replace(/\s+/g, " ")
      .slice(0, 400)
      .trim();
  })();
  const timeout = new Promise<string>((r) => setTimeout(() => r(""), timeoutMs));
  try {
    return await Promise.race([work.catch(() => ""), timeout]);
  } catch {
    return "";
  }
}
