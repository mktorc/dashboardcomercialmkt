import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ChevronDown, Minus } from "lucide-react";
import { ABA_DO_PILAR } from "@/components/precificacao/foco";
import { VOTO_TXT, type Escolha, type Leitura, type Voto } from "@/lib/leitura-decisao";
import type { PilarNome } from "@/components/precificacao/foco";
import { dinheiro } from "@/lib/decisao";

const COR_ESCOLHA: Record<Escolha, string> = {
  baixar: "text-sky-600 dark:text-sky-400",
  manter: "text-foreground",
  subir: "text-emerald-600 dark:text-emerald-400",
};
const ICONE_VOTO = { baixar: ArrowDown, manter: Minus, subir: ArrowUp, "sem-dado": Minus };

/** A decisão, em uma linha: o que fazer, de quanto para quanto. */
export function TituloDecisao({ l }: { l: Leitura }) {
  const Icone = ICONE_VOTO[l.escolha];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span
        className={`inline-flex items-center gap-1.5 text-lg font-semibold ${COR_ESCOLHA[l.escolha]}`}
      >
        <Icone className="size-5" aria-hidden />
        {l.titulo}
      </span>
      {l.de ? (
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          {l.para ? (
            <>
              <span className="text-muted-foreground">{l.de}</span>
              <ArrowRight className="size-3.5 text-muted-foreground" aria-label="para" />
              <b>{l.para}</b>
            </>
          ) : (
            <span>{l.de}</span>
          )}
        </span>
      ) : null}
      {l.alem ? <span className="text-amber-600 dark:text-amber-400">+ {l.alem}</span> : null}
    </div>
  );
}

/** A meta: faturamento por carro por dia previsto × o do melhor ano. */
function LinhaMeta({ m, moeda }: { m: NonNullable<Leitura["meta"]>; moeda: string }) {
  const ano = /^\d/.test(m.ano) ? `melhor ano (${m.ano})` : m.ano;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span>
          Previsto <b className="tabular-nums">{dinheiro(m.previsto, moeda)}</b> por carro/dia
        </span>
        <span className="text-muted-foreground">
          Meta: {ano}, <b className="tabular-nums text-foreground">{dinheiro(m.alvo, moeda)}</b>
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${Math.round(m.pct)}% da meta`}
      >
        <div
          className={`h-full rounded-full ${m.bate ? "bg-emerald-500" : "bg-amber-500"}`}
          style={{ width: `${Math.min(100, Math.max(2, m.pct))}%` }}
        />
      </div>
      <div className="text-xs text-muted-foreground">
        {m.bate
          ? `${Math.round(m.pct)}% da meta no ritmo e preço de hoje`
          : `${Math.round(m.pct)}% da meta no ritmo e preço de hoje: faltam ${dinheiro(Math.max(1, Math.round(m.alvo) - Math.round(m.previsto)), moeda)} por carro/dia`}
      </div>
    </div>
  );
}

function ChipVoto({ voto, escolha }: { voto: Voto; escolha: Escolha }) {
  const Icone = ICONE_VOTO[voto];
  // Colorido só quando empurra o preço; âmbar quando empurra para o lado contrário da decisão.
  const cor =
    voto === "manter" || voto === "sem-dado"
      ? "text-muted-foreground"
      : voto === escolha
        ? COR_ESCOLHA[escolha]
        : "text-amber-600 dark:text-amber-400";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium ${cor}`}>
      <Icone className="size-3.5" aria-hidden />
      {VOTO_TXT[voto]}
    </span>
  );
}

/**
 * O corpo da decisão, igual no cartão da fila e no detalhe da data: dinheiro (previsto × meta), o que cada sinal pede e a conclusão.
 * O resto fica em "Ver detalhes".
 */
export function CorpoDecisao({
  l,
  moeda,
  onPorque,
  aberto = false,
  children,
}: {
  l: Leitura;
  moeda: string;
  onPorque?: ((p: PilarNome) => void) | undefined;
  /** Detalhes já abertos (painel da data). */
  aberto?: boolean;
  /** Mais conteúdo dentro dos detalhes (curva, dia a dia, confiança). */
  children?: ReactNode;
}) {
  const [ver, setVer] = useState(aberto);
  return (
    <div className="space-y-3">
      {l.meta ? <LinhaMeta m={l.meta} moeda={moeda} /> : null}
      <ul className="divide-y divide-border border-y border-border">
        {l.sinais.map((s) => (
          <li key={s.nome} className="flex items-start justify-between gap-3 py-1.5">
            <span className="min-w-0">
              {onPorque ? (
                <button
                  type="button"
                  className="font-medium underline-offset-2 hover:underline"
                  title={`Abrir ${ABA_DO_PILAR[s.nome].nome} nesta data e categoria`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPorque(s.nome);
                  }}
                >
                  {s.nome}
                </button>
              ) : (
                <span className="font-medium">{s.nome}</span>
              )}
              <span className="text-muted-foreground">: {s.texto}</span>
            </span>
            <ChipVoto voto={s.voto} escolha={l.escolha} />
          </li>
        ))}
      </ul>
      <p>{l.conclusao}</p>
      <div onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs font-medium text-link hover:underline"
          aria-expanded={ver}
          onClick={() => setVer((v) => !v)}
        >
          <ChevronDown
            className={`size-3.5 transition-transform ${ver ? "rotate-180" : ""}`}
            aria-hidden
          />
          {ver ? "Esconder detalhes" : "Ver detalhes"}
        </button>
        {ver ? (
          <div className="mt-2 space-y-3 text-xs">
            <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[9rem_1fr]">
              {l.detalhes.map((d) => (
                <div key={d.nome} className="contents">
                  <dt className="text-muted-foreground">{d.nome}</dt>
                  <dd>{d.texto}</dd>
                </div>
              ))}
            </dl>
            {children}
          </div>
        ) : null}
      </div>
    </div>
  );
}
