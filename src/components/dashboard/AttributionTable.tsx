import { useMemo, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { brl, usd2, pct, type computeAttribution, type ReservationRow } from "@/lib/analytics";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  SortHeader,
  channelColor,
  sortRows,
  type SortState,
} from "@/components/dashboard/SortHeader";

type Row = ReturnType<typeof computeAttribution>[number];
type Key =
  | "utm"
  | "investimento"
  | "leads"
  | "cpl"
  | "reservas"
  | "conversao"
  | "faturamento"
  | "roas"
  | "cac";

const HELP: Record<Key, string> = {
  utm: "Canal (e campanha, quando o lead veio com UTM) de onde veio o lead ou a reserva.\nSem UTM não dá para saber a campanha: a linha mostra só o canal, pela origem registrada no CRM ou no HQ. O detalhe por campanha está na tabela de baixo, com os números das plataformas.",
  investimento:
    "Quanto foi gasto em anúncios nessa linha no período (Meta Ads e Google Ads, em dólar).",
  leads:
    "Oportunidades criadas no CRM (ClickMassa; antes de 15/06/2026, Kommo) com essa origem/campanha no período.",
  cpl: "Custo por lead: investimento ÷ leads.\nQuanto custou, em média, cada oportunidade.",
  reservas: "Reservas confirmadas no HQ atribuídas a essa origem/campanha, criadas no período.",
  conversao: "Reservas ÷ leads.\nDe cada 100 oportunidades, quantas viraram reserva.",
  faturamento: "Soma do valor das reservas confirmadas dessa linha no HQ.",
  roas: 'Retorno sobre o investimento em mídia: faturamento ÷ investimento.\n2,00x = cada US$ 1 investido trouxe US$ 2 em reservas.\n"—" = sem investimento ou sem lead/reserva rastreado.',
  cac: 'Custo de aquisição de cliente: investimento ÷ reservas.\nQuanto custou cada reserva fechada.\n"—" = sem investimento ou nenhuma reserva com essa campanha.',
};

/** "Meta Ads / campanha" → canal + campanha. */
// Rótulos de "sem campanha" (lead/reserva sem UTM): nesses casos a linha é só o canal.
const SEM_CAMPANHA = new Set(["todas as campanhas (por origem)", "por origem", "sem rastreamento"]);

/** "Meta Ads / campanha" → canal + campanha; sem campanha destrinchada, só o canal. */
const split = (utm: string) => {
  const i = utm.indexOf(" / ");
  if (i < 0) return { canal: utm, campanha: null };
  const canal = utm.slice(0, i);
  const campanha = utm.slice(i + 3);
  return SEM_CAMPANHA.has(campanha.toLowerCase()) ? { canal, campanha: null } : { canal, campanha };
};

const roasFmt = (v: number | null) => (v == null ? "—" : `${v.toFixed(2).replace(".", ",")}x`);

export function AttributionTable({
  rows,
  semOrigem,
  loading,
}: {
  rows: Row[];
  /** Reservas da linha "Sem origem", para listar quais são. */
  semOrigem: ReservationRow[];
  loading: boolean;
}) {
  const [listaAberta, setListaAberta] = useState(false);
  const [sort, setSort] = useState<SortState<Key>>({ key: "investimento", dir: -1 });
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [soSelecionadas, setSoSelecionadas] = useState(false);
  // Seleção de linhas que sumiram no período atual não conta.
  const sel = useMemo(
    () => new Set(rows.map((r) => r.utm).filter((k) => selecionadas.has(k))),
    [rows, selecionadas],
  );
  const sorted = useMemo(
    () => sortRows(soSelecionadas && sel.size ? rows.filter((r) => sel.has(r.utm)) : rows, sort),
    [rows, sort, sel, soSelecionadas],
  );
  const toggle = (k: string) =>
    setSelecionadas((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const todasMarcadas = sorted.length > 0 && sorted.every((r) => sel.has(r.utm));
  const toggleTodas = () =>
    setSelecionadas((s) => {
      const n = new Set(s);
      sorted.forEach((r) => (todasMarcadas ? n.delete(r.utm) : n.add(r.utm)));
      return n;
    });
  const limpar = () => {
    setSelecionadas(new Set());
    setSoSelecionadas(false);
  };

  const comPista = semOrigem.filter((r) => r.lead_origin?.trim()).length;
  // Poucos canais concentram quase tudo; o resto abre no botão. O total sempre soma todos.
  const [todos, setTodos] = useState(false);
  const visiveis = todos || sel.size ? sorted : sorted.slice(0, PRIMEIROS);

  // Com linhas marcadas, o total soma só elas.
  const t = (sel.size ? rows.filter((r) => sel.has(r.utm)) : rows).reduce(
    (a, r) => ({
      investimento: a.investimento + r.investimento,
      leads: a.leads + r.leads,
      reservas: a.reservas + r.reservas,
      faturamento: a.faturamento + r.faturamento,
    }),
    { investimento: 0, leads: 0, reservas: 0, faturamento: 0 },
  );
  const maxFat = Math.max(...rows.map((r) => r.faturamento), 0);

  const H = (props: { k: Key; label: string; left?: boolean; className?: string }) => (
    <SortHeader {...props} help={HELP[props.k]} sort={sort} onSort={setSort} />
  );

  return (
    <section className="-mx-4 sm:-mx-5">
      <div className="flex flex-wrap items-start justify-between gap-2 px-5 pb-4">
        <div>
          <h2 className="text-2xl font-bold text-foreground">Canais</h2>
          <p className="max-w-[75ch] text-sm text-muted-foreground">
            Do anúncio à reserva: investimento em mídia, oportunidades no CRM e reservas confirmadas
            no HQ. Clique na interrogação de cada coluna para ver como ela é calculada.
          </p>
        </div>
        {loading ? <span className="text-xs text-muted-foreground">Carregando…</span> : null}
      </div>
      {sel.size ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-secondary/50 px-5 py-2">
          <p className="text-xs font-medium text-foreground">
            {sel.size} linha{sel.size > 1 ? "s" : ""} selecionada{sel.size > 1 ? "s" : ""}: o total
            soma só elas
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSoSelecionadas((v) => !v)}
              className="h-7 rounded-md border border-border px-2.5 text-xs text-foreground hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {soSelecionadas ? "Mostrar todas na tabela" : "Mostrar só as selecionadas"}
            </button>
            <button
              type="button"
              onClick={limpar}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3" aria-hidden /> Limpar seleção
            </button>
          </div>
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="w-10 py-2.5 pl-5 pr-1">
                <input
                  type="checkbox"
                  aria-label="Selecionar todas as linhas listadas"
                  checked={todasMarcadas}
                  onChange={toggleTodas}
                  className="size-4 cursor-pointer accent-chart-2 [color-scheme:dark]"
                />
              </th>
              <H k="utm" label="Canal / campanha" left className="pl-2" />
              <H k="investimento" label="Investimento" />
              <H k="leads" label="Leads" />
              <H k="cpl" label="CPL" />
              <H k="reservas" label="Reservas" />
              <H k="conversao" label="Conversão" />
              <H k="faturamento" label="Faturamento" />
              <H k="roas" label="ROAS" />
              <H k="cac" label="CAC" className="pr-5" />
            </tr>
          </thead>
          <tbody>
            {visiveis.map((r) => {
              const { canal, campanha } = split(r.utm);
              const marcada = sel.has(r.utm);
              return (
                <tr
                  key={r.utm}
                  onClick={() => toggle(r.utm)}
                  className={`cursor-pointer border-b border-border/60 last:border-0 ${
                    marcada ? "bg-secondary/60" : "hover:bg-secondary/30"
                  } ${sel.size && !marcada ? "opacity-60" : ""}`}
                >
                  <td className="py-2.5 pl-5 pr-1" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${campanha ?? canal}`}
                      checked={marcada}
                      onChange={() => toggle(r.utm)}
                      className="size-4 cursor-pointer accent-chart-2 [color-scheme:dark]"
                    />
                  </td>
                  <td className="max-w-[340px] py-2.5 pl-2 pr-3">
                    {campanha ? (
                      <>
                        <p className="truncate font-medium text-foreground" title={campanha}>
                          {campanha}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ background: channelColor(canal) }}
                            aria-hidden
                          />
                          {canal}
                        </p>
                      </>
                    ) : (
                      <p className="flex items-center gap-2 font-medium text-foreground">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ background: channelColor(canal) }}
                          aria-hidden
                        />
                        <span className="truncate" title={canal}>
                          {canal}
                        </span>
                      </p>
                    )}
                  </td>
                  <Num v={r.investimento ? brl(r.investimento) : null} />
                  <Num v={r.leads ? r.leads.toLocaleString("pt-BR") : null} />
                  <Num v={r.leads && r.investimento ? usd2(r.cpl) : null} />
                  <Num v={r.reservas ? r.reservas.toLocaleString("pt-BR") : null} />
                  <Num v={r.leads ? pct(r.conversao) : null} />
                  <td className="px-3 py-2.5 text-right">
                    <div className="tabular-nums text-foreground">
                      {r.faturamento ? brl(r.faturamento) : <Dash />}
                    </div>
                    {r.faturamento ? (
                      <div className="ml-auto mt-1 h-1 w-full max-w-[110px] rounded-full bg-secondary">
                        <div
                          className="ml-auto h-1 rounded-full"
                          style={{
                            width: `${maxFat ? (r.faturamento / maxFat) * 100 : 0}%`,
                            background: "var(--chart-2)",
                          }}
                        />
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {r.roas == null ? (
                      <Dash />
                    ) : (
                      <span
                        className={r.roas >= 1 ? "font-medium text-foreground" : "text-foreground"}
                      >
                        {roasFmt(r.roas)}
                      </span>
                    )}
                  </td>
                  <Num v={r.cac == null ? null : brl(r.cac)} className="pr-5" />
                </tr>
              );
            })}
            {!rows.length && !loading ? (
              <tr>
                <td colSpan={10} className="px-5 py-10 text-center text-sm text-muted-foreground">
                  Nenhum investimento, lead ou reserva no período. Troque o período no topo da
                  página.
                </td>
              </tr>
            ) : null}
          </tbody>
          {rows.length > 1 ? (
            <tfoot>
              <tr className="border-t border-border bg-secondary/40 font-semibold text-foreground">
                <td className="py-3 pl-5 pr-1" />
                <td className="py-3 pl-2 pr-3">{sel.size ? "Total das selecionadas" : "Total"}</td>
                <Num v={brl(t.investimento)} />
                <Num v={t.leads.toLocaleString("pt-BR")} />
                <Num v={t.leads && t.investimento ? usd2(t.investimento / t.leads) : null} />
                <Num v={t.reservas.toLocaleString("pt-BR")} />
                <Num v={t.leads ? pct(t.reservas / t.leads) : null} />
                <Num v={brl(t.faturamento)} />
                <Num v={t.investimento ? roasFmt(t.faturamento / t.investimento) : null} />
                <Num
                  v={t.investimento && t.reservas ? brl(t.investimento / t.reservas) : null}
                  className="pr-5"
                />
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {sorted.length > PRIMEIROS && !sel.size ? (
        <button
          type="button"
          onClick={() => setTodos((v) => !v)}
          className="mx-5 mt-2 inline-flex min-h-10 items-center text-sm font-medium text-link hover:underline"
        >
          {todos ? "Mostrar só os principais" : `Ver os ${sorted.length} canais`}
        </button>
      ) : null}
      {semOrigem.length ? (
        <div className="mx-5 mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-4">
          <p className="min-w-0 flex-1 basis-72 text-base text-foreground">
            {semOrigem.length === 1
              ? "1 reserva sem origem soma "
              : `${semOrigem.length} reservas sem origem somam `}
            <b className="font-semibold">
              {brl(semOrigem.reduce((soma, r) => soma + r.total_amount, 0))}
            </b>
            .
            {comPista
              ? ` ${comPista === 1 ? "Uma delas tem" : `${comPista} delas têm`} o canal no cadastro do lead.`
              : ""}
          </p>
          <button
            type="button"
            onClick={() => setListaAberta(true)}
            className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-link hover:underline"
          >
            Ver quais são <ArrowRight aria-hidden className="size-4" />
          </button>
        </div>
      ) : null}
      <Dialog open={listaAberta} onOpenChange={setListaAberta}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Reservas sem origem ({semOrigem.length})</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Para a reserva entrar no canal certo, preencha o parceiro de comissão dela no HQ. A
            última coluna mostra a origem do lead com o mesmo telefone ou e-mail.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 text-left font-medium">Reserva</th>
                  <th className="py-2 pr-3 text-left font-medium">Criada em</th>
                  <th className="py-2 pr-3 text-left font-medium">Vendedor</th>
                  <th className="py-2 pr-3 text-right font-medium">Dias</th>
                  <th className="py-2 pr-3 text-right font-medium">Valor</th>
                  <th className="py-2 text-left font-medium">Origem do lead</th>
                </tr>
              </thead>
              <tbody>
                {[...semOrigem]
                  .sort((a, b) => b.total_amount - a.total_amount)
                  .map((r, i) => (
                    <tr key={r.reservation_id ?? i} className="border-t border-border/60">
                      <td className="py-2.5 pr-3 font-medium text-foreground">
                        {r.reservation_id ?? "—"}
                      </td>
                      <td className="py-2.5 pr-3">
                        {new Date(r.created_at).toLocaleDateString("pt-BR")}
                      </td>
                      <td className="py-2.5 pr-3">{r.seller_name ?? "—"}</td>
                      <td className="py-2.5 pr-3 text-right">{r.rental_days}</td>
                      <td className="py-2.5 pr-3 text-right text-foreground">
                        {brl(r.total_amount)}
                      </td>
                      <td className="py-2.5 font-medium text-foreground">
                        {r.lead_origin?.trim() || (
                          <span className="font-normal text-muted-foreground">
                            nenhum lead com origem
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>
      <p className="max-w-[90ch] px-5 py-3 text-sm text-muted-foreground">
        Meta Ads e Google Ads usam as mesmas reservas dos números do topo (parceiro de comissão no
        HQ, mês a mês). O total soma todas as linhas, inclusive leads e reservas de origens sem
        investimento (orgânico, indicação etc.); por isso o ROAS e o CAC do total podem diferir do
        topo, que conta só Meta + Google.
      </p>
    </section>
  );
}

const PRIMEIROS = 6;
const Dash = () => <span className="text-muted-foreground">—</span>;

function Num({ v, className = "" }: { v: string | null; className?: string }) {
  return (
    <td className={`px-3 py-2.5 text-right tabular-nums ${className}`}>
      {v == null ? <Dash /> : v}
    </td>
  );
}
