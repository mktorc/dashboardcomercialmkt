# 007 — Dashboards: Marketing, Comercial Gerencial e Operacional
Canon public-2026.11.06-1 · checksum 2ff9cedd3abd8868acb8ea7c4fffa3b32cd6ed6971788ad3aca4a1a8d19ab78f · 14/12/2026 · TOUCHES-DS (`src/components/dashboard/`)
| Regra | Origem | Problema | Correção |
|---|---|---|---|
| XP-33 | julgamento | Sem dados, o card dizia "+US$ 0 acima", "Meta não definida" e "Nenhuma oportunidade" | meta e ritmo só com dado; textos de carregando e de falha |
| KR-20 | julgamento | Eixos arredondados ($2k, $3k, $5k); 5.4% junto de 4,6 p.p. | `usdAxis`; `pct` com vírgula |
| US-004 | julgamento | 5 vendedores em verdes parecidos, cor diferente em cada gráfico; linha sumia em dia zerado | `colorByName` com `--cat-N`; dia sem registro = 0 |
| DS-2a, B-2 | detector | hex e paleta Tailwind cruas | `chart-theme.tsx`, tokens de status |
| B-8a | julgamento | botão dentro de botão em "Oportunidades sem tarefas" | botão separado, abaixo do título |
| DEC-1, DEC-2, DEC-3, DEC-8 | julgamento | filete no topo, ícone em caixinha, barra lateral nos títulos, card dentro de card | removidos; `SectionHeading` único |
| B-3, DEC-6 | detector | textos de 8 a 11px; selo de variação com contraste baixo | mínimo 12px (11px em rótulo de gráfico); `success`/`destructive` |
| ST-5 | julgamento | rótulos em maiúsculas | caixa normal |
Mantido: laranja de "longe da meta" (terceiro nível, sem token), gradiente do cabeçalho (igual aos outros módulos), B-4 (convenção do projeto).
Pendente do dono: `sql-para-gravar/operacional_publico_colunas.sql`.
