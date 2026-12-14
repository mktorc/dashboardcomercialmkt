# 004 — `div` com onClick e texto minúsculo
Status: executado parcial na branch unslop/001-tokens-de-status (textos e input feitos; div clicável adiado: era fork do dono)
Regras: B-8a (7, vermelho), KR-3/KR-3d (julgamento), TY-1
## Problema
B-8a: `onClick={(e)=>e.stopPropagation()}` em `<div>`: `FilaDecisoes.tsx:198,726` (+3), `DinheiroNaMesa.tsx:620`, `LeituraDecisao.tsx` (1). Os `div` só barram a propagação para o cartão `role="button"`; não são controles. Cartão com botões dentro de `role="button"` aninha interativos (FilaDecisoes:868-872).
`text-[10px]` (19x) e `text-[11px]` (12x): abaixo do mínimo legível; `FilaDecisoes.tsx:1370 h-7 w-16` é alvo pequeno.
## Alvo
1. Cartão da Fila: trocar `role="button"` por um `<button>` só no título (ou "Abrir") e deixar o cartão como `<article>`; remover os `stopPropagation` (3-5 sítios). Se o dono preferir cartão inteiro clicável, manter e marcar os `div` com comentário `// só barra o clique do cartão`.
2. Textos: `text-[10px]`/`text-[11px]` → `text-xs` (12px), salvo rótulo de célula do calendário (`GestaoOcupacao.tsx` D-n), onde 11px é aceitável.
3. `h-7` do input: `h-9` (desktop) e botões de ação ≥ 32px de altura.
## Passos
Executar 1-3 arquivo a arquivo; rodar `npm run build` (ou tsc) e navegar com Tab pela Fila: foco visível e ordem lógica.
## Fora do escopo
Lógica de abrir/fechar, estilos de cor.
## Verificação
Teclado: Tab/Enter abre a decisão; clicar em "Aplicar" não abre o detalhe. Print mobile (390px) da Fila.
