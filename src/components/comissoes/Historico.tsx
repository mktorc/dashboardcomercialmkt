import { useMemo, useState } from "react";
import { Pencil } from "lucide-react";
import { Carregando, Erro, Vazio } from "./Estados";
import { EditarComissaoDialog } from "./EditarComissaoDialog";
import { FiltroColuna, type OpcaoFiltro } from "./FiltroColuna";
import { FiltrosBar } from "./FiltrosBar";
import { StatusBadge, ROTULO_STATUS } from "./StatusBadge";
import {
  filtrosVazios,
  useNotasParceiros,
  useParceiros,
  usePerfil,
  useReservas,
} from "@/lib/comissoes/hooks";
import { data, moeda } from "@/lib/comissoes/format";
import { listarHistorico } from "@/lib/comissoes/service";
import {
  descontoPct,
  podeEditarComissao,
  precisaValidar,
  statusDaReserva,
  temAjusteManual,
  type Filtros,
  type Reserva,
  type StatusExibicao,
} from "@/lib/comissoes/types";

type FiltroDesconto = "com" | "sem" | "a_validar" | "validado";

const ORDEM_STATUS: StatusExibicao[] = ["retida", "liberada", "bloqueada", "paga"];

const COR_STATUS: Record<StatusExibicao, string> = {
  retida: "text-violet-400",
  liberada: "text-blue-400",
  bloqueada: "text-amber-400",
  paga: "text-emerald-400",
};

function casaDesconto(r: Reserva, f: FiltroDesconto) {
  const tem = r.desconto > 0;
  if (f === "com") return tem;
  if (f === "sem") return !tem;
  if (f === "a_validar") return tem && r.exige_validacao && !r.desconto_validado_em;
  return tem && r.exige_validacao && !!r.desconto_validado_em;
}

const th = "px-3 py-2.5 font-medium";
const td = "px-3 py-2.5";

export default function Historico() {
  const [filtros, setFiltros] = useState<Filtros>(filtrosVazios);
  const parceiros = useParceiros();
  const notas = useNotasParceiros();
  const { podeEditar } = usePerfil();
  const { linhas: todas, carregando, erro, recarregar } = useReservas(listarHistorico, filtros);
  const [visao, setVisao] = useState<"reserva" | "parceiro">("reserva");
  const [status, setStatus] = useState<StatusExibicao | "">("");
  const [desconto, setDesconto] = useState<FiltroDesconto | "">("");
  const [editando, setEditando] = useState<Reserva | null>(null);

  const linhas = useMemo(
    () =>
      todas.filter(
        (r) =>
          (!status || statusDaReserva(r) === status) && (!desconto || casaDesconto(r, desconto)),
      ),
    [todas, status, desconto],
  );

  // contagens de cada opção levam em conta o outro filtro de coluna
  const opcoesStatus = useMemo<OpcaoFiltro<StatusExibicao>[]>(() => {
    const base = desconto ? todas.filter((r) => casaDesconto(r, desconto)) : todas;
    return ORDEM_STATUS.map((s) => ({
      valor: s,
      rotulo: ROTULO_STATUS[s],
      qtd: base.filter((r) => statusDaReserva(r) === s).length,
    }));
  }, [todas, desconto]);

  const opcoesDesconto = useMemo<OpcaoFiltro<FiltroDesconto>[]>(() => {
    const base = status ? todas.filter((r) => statusDaReserva(r) === status) : todas;
    const n = (f: FiltroDesconto) => base.filter((r) => casaDesconto(r, f)).length;
    return [
      { valor: "com", rotulo: "Com desconto", qtd: n("com") },
      { valor: "sem", rotulo: "Sem desconto", qtd: n("sem") },
      { valor: "a_validar", rotulo: "A validar", qtd: n("a_validar") },
      { valor: "validado", rotulo: "Validado", qtd: n("validado") },
    ];
  }, [todas, status]);

  const totais = useMemo(() => {
    const t: Record<StatusExibicao, number> = { retida: 0, paga: 0, liberada: 0, bloqueada: 0 };
    for (const r of linhas) t[statusDaReserva(r)] += r.valor_repasse;
    return t;
  }, [linhas]);

  const porParceiro = useMemo(() => {
    const mapa = new Map<
      string,
      { parceiro: string; reservas: number } & Record<StatusExibicao, number>
    >();
    for (const r of linhas) {
      const g = mapa.get(r.commission_partner) ?? {
        parceiro: r.commission_partner,
        reservas: 0,
        retida: 0,
        paga: 0,
        liberada: 0,
        bloqueada: 0,
      };
      g.reservas++;
      g[statusDaReserva(r)] += r.valor_repasse;
      mapa.set(r.commission_partner, g);
    }
    return [...mapa.values()].sort((a, b) => a.parceiro.localeCompare(b.parceiro, "pt-BR"));
  }, [linhas]);

  const filtroColunaAtivo = !!(status || desconto);
  const filtrosColuna = (
    <>
      <FiltroColuna titulo="Desconto" valor={desconto} opcoes={opcoesDesconto} onChange={setDesconto} />
      <FiltroColuna titulo="Status" valor={status} opcoes={opcoesStatus} onChange={setStatus} />
    </>
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Histórico de Comissões
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Todas as reservas importadas do HQ, com a checagem total pago × rack rate.
          </p>
        </div>
        {!carregando && !erro && linhas.length > 0 && (
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {ORDEM_STATUS.map((s) => (
              <div key={s}>
                <dt className="text-xs text-muted-foreground">{ROTULO_STATUS[s]}</dt>
                <dd className={`font-semibold tabular-nums ${COR_STATUS[s]}`}>{moeda(totais[s])}</dd>
              </div>
            ))}
          </dl>
        )}
      </header>

      <FiltrosBar filtros={filtros} parceiros={parceiros} onChange={setFiltros}>
        <div
          role="tablist"
          aria-label="Visão"
          className="inline-flex rounded-md border border-border bg-card p-0.5 text-sm"
        >
          {(
            [
              ["reserva", "Por reserva"],
              ["parceiro", "Por parceiro"],
            ] as const
          ).map(([id, rotulo]) => (
            <button
              key={id}
              role="tab"
              onClick={() => setVisao(id)}
              aria-selected={visao === id}
              className={`rounded px-3 py-1.5 font-medium transition-colors ${visao === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
      </FiltrosBar>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 text-sm">
          <span className={`text-muted-foreground ${carregando ? "invisible" : ""}`}>
            <span className="font-medium tabular-nums text-foreground">{linhas.length}</span>{" "}
            {linhas.length === 1 ? "reserva" : "reservas"}
            {filtroColunaAtivo && (
              <span className="tabular-nums"> de {todas.length}</span>
            )}
          </span>
          {visao === "parceiro" && (
            <span className="flex items-center gap-3 text-xs text-muted-foreground">
              {filtrosColuna}
            </span>
          )}
          {filtroColunaAtivo && (
            <button
              onClick={() => {
                setStatus("");
                setDesconto("");
              }}
              className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Limpar filtros da tabela
            </button>
          )}
        </div>

        {carregando ? (
          <Carregando />
        ) : erro ? (
          <Erro mensagem={erro} onRetry={recarregar} />
        ) : visao === "parceiro" ? (
          porParceiro.length === 0 ? (
            <Vazio mensagem="Nenhuma reserva encontrada com os filtros atuais." />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm tabular-nums">
                <thead className="bg-muted/30 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className={th}>Parceiro</th>
                    <th className={`${th} text-right`}>Reservas</th>
                    {ORDEM_STATUS.map((s) => (
                      <th key={s} className={`${th} text-right`}>
                        {ROTULO_STATUS[s]}
                      </th>
                    ))}
                    <th className={`${th} text-right`}>Total</th>
                    <th className={th}>Notas internas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {porParceiro.map((g) => (
                    <tr key={g.parceiro} className="transition-colors hover:bg-muted/30">
                      <td className={`${td} font-medium`}>{g.parceiro}</td>
                      <td className={`${td} text-right`}>{g.reservas}</td>
                      {ORDEM_STATUS.map((s) => (
                        <td
                          key={s}
                          className={`${td} text-right ${g[s] ? COR_STATUS[s] : "text-muted-foreground/50"}`}
                        >
                          {g[s] ? moeda(g[s]) : "—"}
                        </td>
                      ))}
                      <td className={`${td} text-right font-semibold`}>
                        {moeda(g.retida + g.paga + g.liberada + g.bloqueada)}
                      </td>
                      <td className={`${td} max-w-xs whitespace-pre-line text-xs text-muted-foreground`}>
                        {notas[g.parceiro] ?? ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="min-w-full text-sm tabular-nums">
              <thead className="sticky top-0 z-10 bg-card text-left text-xs uppercase tracking-wide text-muted-foreground shadow-[0_1px_0_var(--border)]">
                <tr>
                  <th className={th}>Reserva</th>
                  <th className={th}>Parceiro</th>
                  <th className={`${th} text-right`}>Total pago</th>
                  <th className={`${th} text-right`}>Rack rate</th>
                  <th className={`${th} text-right`}>Diferença</th>
                  <th className={`${th} text-right`}>Comissão</th>
                  <th className={`${th} text-right`}>Manual charge</th>
                  <th className={th}>
                    <FiltroColuna
                      titulo="Desconto"
                      valor={desconto}
                      opcoes={opcoesDesconto}
                      onChange={setDesconto}
                    />
                  </th>
                  <th className={th}>
                    <FiltroColuna
                      titulo="Status"
                      valor={status}
                      opcoes={opcoesStatus}
                      onChange={setStatus}
                    />
                  </th>
                  <th className={th}>Paga em</th>
                  <th className={th}>
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {linhas.length === 0 && (
                  <tr>
                    <td colSpan={11}>
                      <Vazio
                        mensagem={
                          filtroColunaAtivo
                            ? "Nenhuma reserva com esse status/desconto."
                            : "Nenhuma reserva encontrada com os filtros atuais."
                        }
                      />
                    </td>
                  </tr>
                )}
                {linhas.map((r) => {
                  const dif = r.total_paid - r.rack_rate;
                  return (
                    <tr key={r.id} className="transition-colors hover:bg-muted/30">
                      <td className={td}>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium">{r.hq_reservation_id}</span>
                          {r.hq_status === "cancelled" && (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-foreground/80">
                              Cancelada
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {data(r.created_at)}
                          {r.seller_name ? ` · ${r.seller_name}` : ""}
                        </div>
                      </td>
                      <td className={td}>{r.commission_partner}</td>
                      <td className={`${td} text-right`}>
                        {moeda(r.total_paid)}
                        {r.total_price !== r.total_paid && (
                          <div className="text-xs text-muted-foreground">
                            de {moeda(r.total_price)}
                          </div>
                        )}
                      </td>
                      <td className={`${td} text-right text-muted-foreground`}>
                        {moeda(r.rack_rate)}
                      </td>
                      <td
                        className={`${td} text-right font-medium ${dif >= 0 ? "text-emerald-400" : "text-destructive"}`}
                      >
                        {dif >= 0 ? "+" : ""}
                        {moeda(dif)}
                      </td>
                      <td className={`${td} whitespace-nowrap text-right font-medium`}>
                        {moeda(r.valor_comissao)}
                        {temAjusteManual(r) && (
                          <span className="ml-1.5 rounded bg-accent/20 px-1.5 py-0.5 text-[11px] font-normal text-accent">
                            Manual
                          </span>
                        )}
                      </td>
                      <td className={`${td} whitespace-nowrap text-right`}>
                        {r.manual_charge > 0 ? (
                          <>
                            {moeda(r.manual_charge)}
                            {r.incluir_manual_charge && (
                              <div className="text-[11px] text-accent">no repasse</div>
                            )}
                          </>
                        ) : (
                          <span className="text-muted-foreground/50">—</span>
                        )}
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        {r.desconto > 0 ? (
                          <span className={precisaValidar(r) ? "text-amber-400" : ""}>
                            {descontoPct(r).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
                            {r.exige_validacao && (
                              <span className="block text-[11px] text-muted-foreground">
                                {r.desconto_validado_em ? "validado" : "a validar"}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/50">—</span>
                        )}
                      </td>
                      <td className={td}>
                        <StatusBadge status={statusDaReserva(r)} />
                      </td>
                      <td className={`${td} whitespace-nowrap text-muted-foreground`}>
                        {r.paga_em ? data(r.paga_em) : "—"}
                      </td>
                      <td className={`${td} text-right`}>
                        {podeEditar && podeEditarComissao(r) && (
                          <button
                            onClick={() => setEditando(r)}
                            title="Editar comissão"
                            aria-label={`Editar comissão da reserva ${r.hq_reservation_id}`}
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                          >
                            <Pencil className="size-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <EditarComissaoDialog
        reserva={editando}
        onClose={() => setEditando(null)}
        onSalvo={recarregar}
      />
    </div>
  );
}
