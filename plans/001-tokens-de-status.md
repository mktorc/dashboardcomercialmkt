# 001 — Tokens semânticos de status (success / warning / info)
Status: executado em unslop/001-tokens-de-status (sem commit) · TOUCHES-DS
Regra: US-004 (corrigir na fonte do DS), B-2 (detector, vermelho, 44 ocorrências), DEC-6 · canon public-2026.11.06-1 (2ff9cedd…ab78f) · detector B-2
## Problema
`src/styles.css` só tem `--destructive`; não há token de sucesso/alerta/info. O painel usa paleta Tailwind crua para status:
text-amber-300 (19x), text-red-400 (12x), text-amber-400 (12x), text-emerald-400 (10x), text-red-300, text-emerald-300, text-sky-300, border-red-500/70, bg-amber-500…
Ex.: `Competitividade.tsx:552 <span className="text-red-400">`, `FilaDecisoes.tsx:678 text-emerald-400`, `CapturaReservas.tsx:213 text-amber-300`.
## Alvo
1. Em `src/styles.css`, no bloco `@theme inline` (junto de `--color-destructive`) e em `:root`/dark, criar `--success`, `--warning`, `--info` (+ `-foreground`), em oklch, com contraste ≥ 4.5:1 sobre `--card` (oklch(0.22 0.03 155)). Sugestão: success oklch(0.78 0.16 150), warning oklch(0.82 0.15 85), info oklch(0.78 0.10 235).
2. Mapear: emerald/green → `text-success`; amber/orange/yellow → `text-warning`; red → `text-destructive`; sky/blue → `text-info`. Variantes de fundo/borda: `bg-warning/10`, `border-warning/50` (mesmas opacidades de hoje).
## Convenção do repo
`FilaDecisoes.tsx:600` já usa `text-destructive`; seguir o mesmo padrão.
## Passos
1. Editar styles.css (item 1). 2. `grep -nE "(text|bg|border)-(emerald|green|amber|orange|yellow|red|sky|blue)-[0-9]+" src/components/precificacao/*.tsx` e trocar cada ocorrência pelo token. Onde havia um tom claro/escuro por tema (ex.: `text-amber-600` sem `dark:`), usar o token único. 3. Repetir o grep: deve voltar vazio.
## Fora do escopo
Cores dos gráficos (ver 003). Outros módulos fora de `precificacao/`. Não mudar lógica nem textos.
## Verificação
grep vazio; abrir Fila de decisões, Competitividade e Dinheiro na mesa no tema real e comparar antes/depois (print); conferir contraste dos 3 tokens. Superfícies não cobertas: outros módulos que reusam as mesmas classes.
