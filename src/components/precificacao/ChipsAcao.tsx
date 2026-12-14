import { COR_ACAO, GRUPO_TXT } from "@/lib/decisao";
import type { ContagemAcoes } from "@/lib/decisao-apoio";

/** O que a fila manda num recorte: "6 Baixar", "1 Manter", nas cores da fila. */
export function ChipsAcao({ acoes }: { acoes: ContagemAcoes }) {
  if (!acoes.length) return <span className="text-xs text-muted-foreground">sem decisão</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {acoes.map((a) => (
        <span
          key={a.g}
          className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-xs tabular-nums ${COR_ACAO[a.g]}`}
        >
          {a.n} {a.g === "acao-comercial" ? "Revisar canais" : GRUPO_TXT[a.g]}
        </span>
      ))}
    </span>
  );
}
