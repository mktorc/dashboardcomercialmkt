import { COR_ACAO, GRUPO_TXT } from "@/lib/decisao";
import type { GrupoAcao } from "@/lib/decisao";
import type { ContagemAcoes } from "@/lib/decisao-apoio";

/** O que a fila manda num recorte: "6 Baixar", "1 Manter", nas cores da fila. */
export function ChipsAcao({ acoes }: { acoes: ContagemAcoes }) {
  if (!acoes.length) return <span className="text-xs text-muted-foreground">sem decisão</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {acoes.map((a) => (
        <span
          key={a.g}
          className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-xs tabular-nums text-foreground ${COR_ACAO[a.g]}`}
        >
          {a.n} {a.g === "acao-comercial" ? "Revisar canais" : GRUPO_TXT[a.g]}
        </span>
      ))}
    </span>
  );
}

const COR_BARRA: Record<GrupoAcao, string> = {
  baixar: "bg-info",
  subir: "bg-success",
  "acao-comercial": "bg-warning",
  verificar: "bg-muted-foreground/50",
  manter: "bg-muted-foreground/20",
};
const CURTO: Partial<Record<GrupoAcao, string>> = {
  baixar: "baixar",
  subir: "subir",
  "acao-comercial": "canais",
};

/** A mesma contagem em barra, para recortes com muitas datas: o texto só cita as ações de preço e de canais. */
export function BarraAcoes({ acoes }: { acoes: ContagemAcoes }) {
  if (!acoes.length) return <span className="text-xs text-muted-foreground">sem decisão</span>;
  return (
    <div className="space-y-1" title={acoes.map((a) => `${a.n} ${GRUPO_TXT[a.g]}`).join(" · ")}>
      <div className="flex h-2 gap-px overflow-hidden rounded-full">
        {acoes.map((a) => (
          <span key={a.g} className={COR_BARRA[a.g]} style={{ flexGrow: a.n }} />
        ))}
      </div>
      <div className="text-xs text-muted-foreground">
        {acoes
          .filter((a) => CURTO[a.g])
          .map((a) => `${a.n} ${CURTO[a.g]}`)
          .join(" · ") || "só manter"}
      </div>
    </div>
  );
}
