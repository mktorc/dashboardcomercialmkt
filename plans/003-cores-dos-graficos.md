# 003 — Cores de gráfico fora dos tokens
Status: executado parcial na branch unslop/001-tokens-de-status (Competitividade.tsx:120-150 e SEG_CORES mantidos de propósito) · TOUCHES-DS
Regras: B-1 (1), DS-2a (3), US-004 · detector
## Problema
Hex cru: `FaixaPrecoEpoca.tsx:59 CORES`, `DetalheData.tsx:42-43,524`, `DemandaPreco.tsx:72,679,685,713`, `PickupChart.tsx:232`, `Competitividade.tsx:120-122`. Já existem `--chart-1..5` em `src/styles.css:91+`, mas os gráficos não usam.
## Alvo
Usar `var(--chart-N)` nas séries categóricas (mercado/locações/ADR, anos anteriores). Para linha de alerta (`#dc2626`) usar `var(--destructive)`; `#f59e0b` → `var(--warning)` (depende do plano 001). Rampa azul de `SEG_CORES` (6 tons de um mesmo matiz) → derivar com `color-mix(in oklch, var(--chart-2) X%, transparent)` ou manter, se o dono quiser sequencial azul (decidir ao executar; se mudar o matiz, vira REQUIRES-APPROVAL).
## Passos
1. Garantir `--chart-4`/`--chart-5` definidos (conferir styles.css). 2. Substituir cada constante. 3. grep `#[0-9a-fA-F]{6}` em precificacao/ deve voltar vazio (exceto SEG_CORES, se mantida e documentada).
## Verificação
Gráficos de Demanda, Faixa por época, Pickup e Detalhe da data: print antes/depois; legenda e série com cores distintas entre si e contra o fundo.
