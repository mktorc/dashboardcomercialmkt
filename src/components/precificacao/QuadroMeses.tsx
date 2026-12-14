import { useRef, useState } from "react";
import { AlertTriangle, ChevronDown, ExternalLink } from "lucide-react";
import { Card } from "@/components/ui/card";
import { BarraAcoes, ChipsAcao } from "@/components/precificacao/ChipsAcao";
import { InfoTip } from "@/components/precificacao/DemandaPreco";
import { usePromocoesAereas, type DataPromo } from "@/components/precificacao/usePromocoesAereas";
import { normCategoria } from "@/lib/categoria";
import type { Decisao } from "@/lib/decisao";
import { contarAcoes, leituraDoMes } from "@/lib/decisao-apoio";
import {
  TODAS,
  mesTxt,
  nomeCategoria,
  pickupSemanal,
  varTxt,
  type Alerta,
  type LinhaPickup,
  type LinhaQuinzena,
  type LinhaSazonal,
  type Reserva,
} from "@/lib/demanda-preco";
import { dataBR, tomVar, usd } from "@/lib/pricing-format";

const COLUNAS =
  "grid grid-cols-3 items-center gap-x-3 gap-y-1.5 lg:grid-cols-[3.5rem_5rem_6rem_7rem_7rem_5rem_minmax(8rem,1.1fr)_minmax(10rem,1.5fr)_1rem]";

const reais = (v: number) => `R$ ${v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
const diaMes = (iso: string) => dataBR(iso).slice(0, 5);
/** Semanas até cobrir os 6 meses do quadro. */
const SEMANAS_QUADRO = 27;

function Rotulo({ children }: { children: React.ReactNode }) {
  return <span className="block text-xs text-muted-foreground lg:hidden">{children}</span>;
}

/** Os próximos meses numa tabela só: procura, frota, reservas, preço, passagem e o que a fila manda; clique abre o mês. */
export function QuadroMeses({
  rs,
  saz,
  pk,
  alertas,
  hoje,
  quinzenas,
  decisoes,
  carregandoFila,
  mesSel,
  onMes,
  categoriaFoco,
  onVerNaFila,
}: {
  rs: Reserva[];
  saz: LinhaSazonal[];
  pk: LinhaPickup[];
  alertas: Alerta[];
  hoje: string;
  /** Ocupação da frota inteira por quinzena do ano. */
  quinzenas: LinhaQuinzena[] | null;
  /** As decisões da fila nas próximas datas. */
  decisoes: Decisao[];
  carregandoFila: boolean;
  mesSel: string | null;
  onMes: (mes: string | null) => void;
  /** "Por quê?" do pilar Demanda: a categoria destacada no mês aberto. */
  categoriaFoco: string | null;
  onVerNaFila?: ((categoria: string | null, mes: string) => void) | undefined;
}) {
  const meses = [...new Set(pk.map((p) => p.mes))];
  const promo = usePromocoesAereas({ from: hoje, to: `${meses.at(-1) ?? hoje.slice(0, 7)}-31` });
  const linhas = meses.map((mes) => {
    const i = Number(mes.slice(5, 7)) - 1;
    const p = pk.find((x) => x.mes === mes && x.categoria === TODAS);
    const occ = [quinzenas?.[i * 2], quinzenas?.[i * 2 + 1]]
      .map((x) => x?.ocupacao)
      .filter((x): x is number => x != null);
    const ds = decisoes.filter((d) => d.date.startsWith(mes));
    const acoes = contarAcoes(ds);
    const frota = occ.length ? occ.reduce((a, x) => a + x, 0) / occ.length : null;
    const reservas = p?.razao != null ? p.razao - 1 : null;
    return {
      mes,
      p,
      ds,
      acoes,
      frota,
      reservas,
      procura: saz[i]?.procura ?? null,
      passagens: (promo.data ?? []).filter((x) => x.ida.startsWith(mes)),
      leitura: leituraDoMes({
        varReservas: reservas,
        acoes,
        precoAtrasDaProcura: saz[i]?.leitura.includes("menos") ?? false,
        frota,
      }),
    };
  });
  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center gap-1.5">
        <h2 className="font-semibold">Os próximos meses</h2>
        <InfoTip>
          <span className="block">
            <b>Procura</b>: quanto o mês costuma ficar acima ou abaixo de um mês comum. <b>Frota</b>
            : ocupação média do mês nos anos anteriores. <b>Reservas</b> e <b>Diária</b>: o que já
            foi vendido, contra o ano passado na mesma data.
          </span>
          <span className="mt-1 block">
            Em âmbar, as reservas apontam para um lado e a fila para o outro. Não é erro: a fila
            olha data a data e compara com o melhor ano. É onde vale abrir o mês e conferir.
          </span>
        </InfoTip>
      </div>
      <div
        className={`hidden border-b border-border pb-1 text-xs text-muted-foreground lg:grid ${COLUNAS}`}
      >
        <span>Mês</span>
        <span>Procura</span>
        <span>Frota</span>
        <span>Reservas</span>
        <span>Diária</span>
        <span>Passagem</span>
        <span>Na fila</span>
        <span>O que olhar</span>
        <span />
      </div>
      {linhas.map((l) => {
        const on = mesSel === l.mes;
        const menor = Math.min(...l.passagens.map((x) => x.preco ?? Infinity));
        const procura = l.procura == null ? null : l.procura - 1;
        return (
          <div key={l.mes} className="border-b border-border last:border-0">
            <div
              onClick={() => onMes(on ? null : l.mes)}
              className={`cursor-pointer py-2.5 text-sm tabular-nums hover:bg-muted/40 ${COLUNAS}`}
            >
              <button
                type="button"
                aria-expanded={on}
                className="col-span-3 text-left font-medium lg:col-span-1"
              >
                {mesTxt(l.mes)}
              </button>
              <span>
                <Rotulo>Procura</Rotulo>
                {varTxt(procura)}
              </span>
              <span>
                <Rotulo>Frota</Rotulo>
                {l.frota == null ? (
                  "—"
                ) : (
                  <span className="flex items-center gap-1.5">
                    <span className="h-1.5 w-8 overflow-hidden rounded-full bg-muted">
                      <span
                        className={`block h-full ${l.frota >= 0.9 ? "bg-warning" : "bg-success/70"}`}
                        style={{ width: `${Math.round(l.frota * 100)}%` }}
                      />
                    </span>
                    {Math.round(l.frota * 100)}%
                  </span>
                )}
              </span>
              <span title={`${l.p?.otb ?? 0} hoje, ${l.p?.otbAnoAnterior ?? "—"} no ano passado`}>
                <Rotulo>Reservas</Rotulo>
                {l.p?.otb ?? 0} <span className={tomVar(l.reservas)}>{varTxt(l.reservas)}</span>
              </span>
              <span title={`Ano passado: ${usd(l.p?.adrAnoAnterior ?? null)}`}>
                <Rotulo>Diária</Rotulo>
                {usd(l.p?.adr ?? null)}{" "}
                <span className={tomVar(l.p?.varAdr ?? null)}>{varTxt(l.p?.varAdr ?? null)}</span>
              </span>
              <span title={`${new Set(l.passagens.map((x) => x.ida)).size} datas em promoção`}>
                <Rotulo>Passagem</Rotulo>
                {Number.isFinite(menor) ? reais(menor) : "—"}
              </span>
              <div className="col-span-3 lg:col-span-1">
                {carregandoFila ? (
                  <span className="text-xs text-muted-foreground">carregando…</span>
                ) : (
                  <BarraAcoes acoes={l.acoes} />
                )}
              </div>
              <span
                className={`col-span-3 text-xs lg:col-span-1 ${l.leitura?.discorda ? "text-warning" : "text-muted-foreground"}`}
              >
                {l.leitura?.discorda ? (
                  <AlertTriangle className="mr-1 inline size-3.5 align-text-bottom" aria-hidden />
                ) : null}
                {l.leitura?.texto}
              </span>
              <ChevronDown
                aria-hidden
                className={`hidden size-4 text-muted-foreground transition-transform lg:block ${on ? "rotate-180" : ""}`}
              />
            </div>
            {on ? (
              <DetalheMes
                mes={l.mes}
                rs={rs}
                hoje={hoje}
                pk={pk.filter((p) => p.mes === l.mes && p.categoria !== TODAS)}
                alertas={alertas.filter((a) => a.mes === l.mes)}
                ds={l.ds}
                passagens={l.passagens}
                categoriaFoco={categoriaFoco}
                onVerNaFila={onVerNaFila}
              />
            ) : null}
          </div>
        );
      })}
    </Card>
  );
}

/** O mês aberto: categoria por categoria, semana a semana, os sinais e as passagens mais baratas. */
function DetalheMes({
  mes,
  rs,
  hoje,
  pk,
  alertas,
  ds,
  passagens,
  categoriaFoco,
  onVerNaFila,
}: {
  mes: string;
  rs: Reserva[];
  hoje: string;
  pk: LinhaPickup[];
  alertas: Alerta[];
  ds: Decisao[];
  passagens: DataPromo[];
  categoriaFoco: string | null;
  onVerNaFila?: ((categoria: string | null, mes: string) => void) | undefined;
}) {
  const [cat, setCat] = useState<string>(TODAS);
  const rolou = useRef(false);
  const categorias = pk.filter((p) => p.otb > 0 || (p.otbAnoAnterior ?? 0) > 0);
  // Semanas que tocam o mês (a primeira e a última podem dividir com o mês vizinho).
  const semanas = pickupSemanal(rs, hoje, cat, SEMANAS_QUADRO).filter((s) => {
    const fim = new Date(Date.parse(`${s.inicio}T00:00:00Z`) + 6 * 86400000).toISOString();
    return s.inicio.startsWith(mes) || fim.startsWith(mes);
  });
  const max = Math.max(1, ...semanas.map((s) => Math.max(s.otb, s.finalAnoAnterior ?? 0)));
  const baratas = [...passagens]
    .filter((x) => x.preco != null)
    .sort((a, b) => a.preco! - b.preco!)
    .filter((x, i, l) => l.findIndex((y) => y.ida === x.ida) === i)
    .slice(0, 3);
  return (
    <div className="space-y-5 border-t border-border bg-muted/20 px-3 py-4">
      {alertas.length ? (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">
            O que o mês inteiro sugere{" "}
            <span className="font-normal text-muted-foreground">(quem decide a data é a fila)</span>
          </h3>
          <ul className="space-y-1 text-sm">
            {alertas.map((a, i) => (
              <li key={i}>
                <b className="font-medium">{a.acao}</b>
                {a.categoria === TODAS ? "" : ` · ${nomeCategoria(a.categoria)}`}
                <span className="text-muted-foreground">: {a.motivo}.</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[1.3fr_1fr]">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Por categoria</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm tabular-nums">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 font-normal">Categoria</th>
                  <th className="font-normal">Reservas</th>
                  <th className="font-normal">Diária</th>
                  <th className="font-normal">Na fila</th>
                </tr>
              </thead>
              <tbody>
                {categorias.map((p) => {
                  const foco =
                    categoriaFoco != null &&
                    normCategoria(categoriaFoco) === normCategoria(p.categoria);
                  const v = p.razao != null ? p.razao - 1 : null;
                  return (
                    <tr
                      key={p.categoria}
                      ref={
                        foco
                          ? (el) => {
                              if (el && !rolou.current) {
                                rolou.current = true;
                                el.scrollIntoView({ block: "center" });
                              }
                            }
                          : undefined
                      }
                      onClick={() => setCat((c) => (c === p.categoria ? TODAS : p.categoria))}
                      className={`cursor-pointer border-t border-border hover:bg-muted/40 ${cat === p.categoria || foco ? "bg-primary/30" : ""}`}
                    >
                      <td className="py-1.5 pr-2">
                        <button
                          type="button"
                          className="text-left"
                          aria-pressed={cat === p.categoria}
                        >
                          {nomeCategoria(p.categoria)}
                        </button>
                      </td>
                      <td className="pr-2" title={`Ano passado: ${p.otbAnoAnterior ?? "—"}`}>
                        {p.otb} <span className={tomVar(v)}>{v == null ? "" : varTxt(v)}</span>
                      </td>
                      <td className="pr-2" title={`Ano passado: ${usd(p.adrAnoAnterior)}`}>
                        {usd(p.adr)}{" "}
                        <span className={tomVar(p.varAdr)}>
                          {p.varAdr == null ? "" : varTxt(p.varAdr)}
                        </span>
                      </td>
                      <td>
                        <ChipsAcao
                          acoes={contarAcoes(
                            ds.filter(
                              (d) => normCategoria(d.category) === normCategoria(p.categoria),
                            ),
                          )}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {onVerNaFila ? (
            <button
              type="button"
              className="text-xs font-medium text-link hover:underline"
              onClick={() => onVerNaFila(cat === TODAS ? null : cat, mes)}
            >
              Decidir {cat === TODAS ? mesTxt(mes) : `${nomeCategoria(cat)} em ${mesTxt(mes)}`} nas
              Prioridades →
            </button>
          ) : null}
        </section>
        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            Semana a semana{cat === TODAS ? "" : ` · ${nomeCategoria(cat)}`}
            <InfoTip>
              Barra cheia: reservas de hoje para retiradas na semana. Barra clara: quantas a mesma
              semana teve no fim, no ano passado; a distância é o que ainda costuma entrar. O %
              compara com o ano passado na mesma data. Carnaval e Semana Santa mudam de data: perto
              deles, uma variação grande pode ser só isso.
            </InfoTip>
          </h3>
          <ul className="space-y-1.5 text-xs tabular-nums">
            {semanas.map((s) => (
              <li key={s.inicio} className="flex items-center gap-2">
                <span className="w-11 shrink-0 text-muted-foreground">{diaMes(s.inicio)}</span>
                <span
                  className="relative h-4 flex-1 overflow-hidden rounded bg-muted/50"
                  title={`${s.otb} hoje · ${s.otbAnoAnterior ?? "—"} na mesma data do ano passado · ${s.finalAnoAnterior ?? "—"} no fim`}
                >
                  <span
                    className="absolute inset-y-0 left-0 bg-success/25"
                    style={{ width: `${((s.finalAnoAnterior ?? 0) / max) * 100}%` }}
                  />
                  <span
                    className="absolute inset-y-0 left-0 bg-success/80"
                    style={{ width: `${(s.otb / max) * 100}%` }}
                  />
                </span>
                <span className="w-6 text-right">{s.otb}</span>
                <span className={`w-10 text-right ${tomVar(s.variacao)}`}>
                  {varTxt(s.variacao)}
                </span>
              </li>
            ))}
          </ul>
          {baratas.length ? (
            <p className="pt-1 text-xs text-muted-foreground">
              Passagens mais baratas:{" "}
              {baratas.map((x, i) => (
                <span key={x.ida}>
                  {i ? " · " : ""}
                  <a
                    href={x.link}
                    target="_blank"
                    rel="noreferrer"
                    className="text-foreground hover:underline"
                  >
                    {diaMes(x.ida)} {reais(x.preco!)}{" "}
                    <ExternalLink className="inline size-3" aria-label="abrir a promoção" />
                  </a>
                </span>
              ))}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
