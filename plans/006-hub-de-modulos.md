# 006 — Hub de módulos (placas)
Canon public-2026.11.06-1 · checksum 2ff9cedd3abd8868acb8ea7c4fffa3b32cd6ed6971788ad3aca4a1a8d19ab78f · 14/12/2026
Arquivos: `src/components/ModuleSelection.tsx`, bloco `.placa` de `src/styles.css`. Não tocar em `ui/*`, rotas nem regras de acesso.
Flags: parte A nenhuma; parte B **REQUIRES-APPROVAL**.

## A. Correções sem decisão pendente
| Regra | Origem | Problema | Alvo |
|---|---|---|---|
| ST-4 | julgamento | Carregando, a página usa `max-w-2xl` e pula para `max-w-6xl` quando o acesso chega | largura cheia e 4 blocos provisórios em 2 colunas durante a carga, esperando também o e-mail |
| KR-1 | julgamento | Linha com raio 12px dentro de filete com raio ~11px | placa `1.5rem`; linha `rounded-sm` (8px = 24 − 16 de padding) |
| KR-10 | julgamento | Clique encolhe a 0.98 | `scale(0.96)` |
| KR-11 | julgamento | Ícone 24px e seta 20px: traços de espessura diferente | ambos `size-5` |
| B-2 | detector | `text-white` em 5 lugares | `color: var(--primary-foreground)` em `.placa`; descrição com `opacity-80` |
| KR-7 | julgamento | Título não cabe numa linha a 390px | `text-lg sm:text-2xl`; continua em duas linhas, quebrando entre grupos de palavras (a regra aceita quando não cabe) |

## B. Decisões do dono
1. **DEC-2 / DEC-1, filete branco.** Sem ele os grupos continuam claros. Rota 1: manter, como assinatura da placa de rodovia. Rota 2: apagar `outline` e `outline-offset` de `.placa`; fica mais sóbrio e perde a referência.
2. **KR-20:** resolvido; o dono pediu para tirar as descrições dos módulos.

## Descartados
B-4 (lucide direto é a convenção do projeto), DS-2a (são as definições dos próprios tokens) e E-5 (raio 24px: é a placa, não um cartão, e a regra KR-1 pede raio externo maior).

## Verificação
Telas 1440 e 390, carregando, foco por teclado; `npx tsc --noEmit -p .`; `npx eslint`.
