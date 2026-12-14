# 005 — Detalhes menores
Status: aberto · sem DS · sem fork
- **ST-11 (feito na branch unslop/001-tokens-de-status):** `RegrasPrecificacao.tsx:219` e `Prioridades.tsx:657` usam 💡; `FilaDecisoes.tsx:599-600,678` usam ✓ ✗. Trocar por `Lightbulb`, `Check`, `X` do lucide (o repo já usa lucide).
- **G-6:** `PrecificacaoSidebar.tsx:105` anima `width,padding` (200ms). Aceitável em sidebar recolhível; deixar como está (descartado na verificação, sem plano).
- **B-3 (60 valores arbitrários):** a maioria é largura de tabela (`w-[14%]`, `min-w-[520px]`): legítima. Não agir, salvo `text-[Npx]` (plano 004).
- **B-4 (import direto do lucide, 16 arquivos):** a regra pede adaptador de ícones; o repo inteiro importa direto. Sistêmico e fora do escopo: não planejar aqui.
- **H-1 (em dash):** são `"—"` de valor vazio ("sem dado"), não prosa: descartado.
- **B-6a:** `FilaDecisoes`, `HistoricoPrecos`, `SeuPadrao` usam useQuery; conferir se tratam carregando/erro/vazio (não verificado em profundidade).
## Verificação
grep por emoji vazio em precificacao/; build limpo.
