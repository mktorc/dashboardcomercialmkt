import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ChevronDown, Minus } from "lucide-react";
import { ABA_DO_PILAR } from "@/components/precificacao/foco";
import { VOTO_TXT, type Escolha, type Leitura, type Voto } from "@/lib/leitura-decisao";
import type { PilarNome } from "@/components/precificacao/foco";
import { dinheiro } from "@/lib/decisao";

const COR_ESCOLHA: Record<Escolha, string> = {
  baixar: "text-info",
  manter: "text-foreground",
  subir: "text-success",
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
      {l.alem ? <span className="text-warning">+ {l.alem}</span> : null}
    </div>
  );
}

/** A meta em três números, na mesma barra: já reservado hoje → previsto → o melhor ano. Tudo em faturamento por carro por dia. */
function LinhaMeta({ m, moeda }: { m: NonNullable<Leitura["meta"]>; moeda: string }) {
  const ano = /^\d/.test(m.ano) ? `melhor ano, ${m.ano}` : m.ano;
  const largura = (v: number) =>
    `${m.alvo > 0 ? Math.min(100, Math.max(0, (v / m.alvo) * 100)) : 0}%`;
  const cor = m.bate ? "bg-success" : "bg-warning";
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5">
          <span className={`size-2 rounded-full ${cor}`} aria-hidden />
          Hoje <b className="tabular-nums">{dinheiro(m.hoje, moeda)}</b>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className={`size-2 rounded-full opacity-40 ${cor}`} aria-hidden />
          Previsto <b className="tabular-nums">{dinheiro(m.previsto, moeda)}</b>
          <span className="text-muted-foreground">({Math.round(m.pct)}% da meta)</span>
        </span>
        <span>
          Meta <b className="tabular-nums">{dinheiro(m.alvo, moeda)}</b>{" "}
          <span className="text-muted-foreground">por carro/dia ({ano})</span>
        </span>
      </div>
      <div
        className="relative h-2 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`Hoje ${dinheiro(m.hoje, moeda)}, previsto ${dinheiro(m.previsto, moeda)}, meta ${dinheiro(m.alvo, moeda)} por carro por dia`}
      >
        <div
          className={`absolute inset-y-0 left-0 opacity-40 ${cor}`}
          style={{ width: largura(m.previsto) }}
        />
        <div className={`absolute inset-y-0 left-0 ${cor}`} style={{ width: largura(m.hoje) }} />
      </div>
    </div>
  );
}

/** Colorido só quando empurra o preço; âmbar quando empurra para o lado contrário da decisão. */
const corVoto = (voto: Voto, escolha: Escolha) =>
  voto === "manter" || voto === "sem-dado"
    ? "text-muted-foreground"
    : voto === escolha
      ? COR_ESCOLHA[escolha]
      : "text-warning";

function ChipVoto({ voto, escolha }: { voto: Voto; escolha: Escolha }) {
  const Icone = ICONE_VOTO[voto];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium ${corVoto(voto, escolha)}`}
    >
      <Icone className="size-3.5" aria-hidden />
      {VOTO_TXT[voto]}
    </span>
  );
}

const SINAL_CURTO: Record<Leitura["sinais"][number]["nome"], string> = {
  Ocupação: "Ocupação",
  Mercado: "Mercado",
  "Nosso histórico": "Histórico",
};

/** Os três sinais em setas, para a linha da fila: o texto de cada um fica no balão e no detalhe. */
export function VotosCurtos({ l }: { l: Leitura }) {
  return (
    <span className="flex gap-3">
      {l.sinais.map((s) => {
        const Icone = ICONE_VOTO[s.voto];
        return (
          <span
            key={s.nome}
            title={`${s.nome}: ${s.texto} (${VOTO_TXT[s.voto]})`}
            className={`flex flex-col items-center gap-0.5 ${corVoto(s.voto, l.escolha)} ${s.voto === "sem-dado" ? "opacity-50" : ""}`}
          >
            <Icone className="size-4" aria-label={VOTO_TXT[s.voto]} />
            <span className="text-xs text-muted-foreground">{SINAL_CURTO[s.nome]}</span>
          </span>
        );
      })}
    </span>
  );
}

/** Previsto contra a meta numa barra curta. */
export function BarraMeta({ m }: { m: Leitura["meta"] }) {
  if (!m) return <span className="text-xs text-muted-foreground">sem meta</span>;
  const cor = m.bate ? "bg-success" : "bg-warning";
  const largura = (v: number) =>
    `${m.alvo > 0 ? Math.min(100, Math.max(0, (v / m.alvo) * 100)) : 0}%`;
  return (
    <span
      className="block space-y-1"
      title="Claro: previsto se o preço não mudar. Cheio: já reservado."
    >
      <span className="relative block h-2 overflow-hidden rounded-full bg-muted">
        <span
          className={`absolute inset-y-0 left-0 opacity-40 ${cor}`}
          style={{ width: largura(m.previsto) }}
        />
        <span className={`absolute inset-y-0 left-0 ${cor}`} style={{ width: largura(m.hoje) }} />
      </span>
      <span className="block text-xs text-muted-foreground">{Math.round(m.pct)}% da meta</span>
    </span>
  );
}

/**
 * O corpo da decisão, igual no cartão da fila e no detalhe da data: dinheiro (previsto × meta) e o que cada sinal pede.
 * A conclusão e o resto ficam em "Ver detalhes".
 */
export function CorpoDecisao({
  l,
  moeda,
  onPorque,
  aberto = false,
  aviso,
  acoes,
  children,
}: {
  l: Leitura;
  moeda: string;
  onPorque?: ((p: PilarNome) => void) | undefined;
  /** Detalhes já abertos (painel da data). */
  aberto?: boolean;
  /** Ressalva sobre os dados, ao lado de "Ver detalhes". */
  aviso?: string | undefined;
  /** Botões da decisão, na mesma linha de "Ver detalhes". */
  acoes?: ReactNode;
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
      <div onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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
          {aviso ? <span className="text-xs text-warning">{aviso}</span> : null}
          {acoes ? <div className="ml-auto">{acoes}</div> : null}
        </div>
        {ver ? (
          <div className="mt-3 space-y-3 text-xs">
            <p className="text-sm">{l.conclusao}</p>
            {l.meta ? (
              <p className="text-muted-foreground">
                Faturamento por carro por dia, na frota toda. Hoje = já reservado. Previsto = como
                termina se o preço não mudar.
              </p>
            ) : null}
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
