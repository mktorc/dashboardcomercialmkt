# 002 — Faixa lateral colorida nos cartões (side-tab)
Status: executado (rota A escolhida pelo dono em 14/12) · não toca o DS
Regras: DEC-1/DEC-2 (julgamento, soft), KR-5 (borda para estado) · judgement
## Problema
`FilaDecisoes.tsx:872-878` e `GestaoOcupacao.tsx:634-641`: `<span className="absolute inset-y-0 left-0 w-1 ${JANELA_BARRA|BARRA_NIVEL}" />` com `pl-5`/`pl-2.5` no cartão. É o tell clássico de "accent border" lateral.
## Decisão do dono (antes do Passo 1)
- **Rota A (recomendada para a Fila):** trocar a faixa por um ponto de 8px (`size-2 rounded-full`) ao lado do título + texto do nível ("Janela curta"); remove `overflow-hidden`/`pl-5`. Mantém a cor como sinal, sem faixa.
- **Rota B:** manter a faixa. O comentário em `GestaoOcupacao.tsx:637` mostra que foi escolha deliberada (fundo saturado cansava). Tradeoff: no calendário, a faixa é a leitura rápida por dia; ponto pequeno em célula de 64px perde força.
Dono escolhe por tela (Fila e Calendário podem ter rotas diferentes).
## Passos (Rota A)
1. Fila: apagar o `<span absolute…>`, trocar `p-4 pl-5` por `p-4`, adicionar `<span className={`size-2 shrink-0 rounded-full ${JANELA_BARRA[...]}`} aria-hidden />` antes de `cab.titulo`. 2. Calendário: pôr o mesmo ponto ao lado do dia do mês; `pl-2.5` → `p-1.5`.
## Fora do escopo
Cores das constantes (feitas no plano 001), lógica de nível.
## Verificação
Print da Fila e do Calendário nos 3 níveis + dia sem benchmark; daltonismo: o nível continua legível sem depender só da cor (texto/tooltip).
