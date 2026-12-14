import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { usd2, type AdRow } from "@/lib/analytics";
import { Segmented } from "@/components/dashboard/Segmented";
import { SortHeader } from "@/components/dashboard/SortHeader";

type Canal = "Meta Ads" | "Google Ads";

export type CampaignRow = {
  canal: Canal;
  campanha: string;
  investimento: number;
  impressoes: number;
  cliques: number;
  /** Meta: conversas iniciadas no WhatsApp; Google: conversões. Números da plataforma. */
  leads: number;
};

type SortKey =
  "campanha" | "investimento" | "impressoes" | "cpm" | "cliques" | "cpc" | "leads" | "cpl";
type Recorte = "todas" | "normais" | "black";

/** Campanha de Black Friday = "black" no nome (ex.: "BLACK FRIDAY/26", "PMAX- Black Friday/26"). */
export const isBlackFriday = (nome: string) => /black/i.test(nome);

/** Soma as métricas de cada campanha no período (dados da própria plataforma, sem depender de UTM). */
export function computeCampaigns(meta: AdRow[], google: AdRow[]): CampaignRow[] {
  const map = new Map<string, CampaignRow>();
  const add = (rows: AdRow[], canal: Canal, leadsOf: (r: AdRow) => number) =>
    rows.forEach((r) => {
      const key = `${canal}\u0000${r.campaign_name}`;
      const row = map.get(key) ?? {
        canal,
        campanha: r.campaign_name,
        investimento: 0,
        impressoes: 0,
        cliques: 0,
        leads: 0,
      };
      row.investimento += Number(r.spend) || 0;
      row.impressoes += Number(r.impressions) || 0;
      row.cliques += Number(r.clicks) || 0;
      row.leads += leadsOf(r);
      map.set(key, row);
    });
  add(meta, "Meta Ads", (r) => Number(r.conversations) || 0);
  add(google, "Google Ads", (r) => Number(r.conversions) || 0);
  return [...map.values()];
}

const HELP: Record<SortKey, string> = {
  campanha:
    "Nome da campanha como está no Meta Ads ou no Google Ads. Clique na linha para selecionar a campanha e somar só as escolhidas.",
  investimento:
    "Quanto foi gasto na campanha no período, em dólar (valor informado pela plataforma).",
  impressoes: "Quantas vezes o anúncio apareceu na tela. A mesma pessoa pode contar várias vezes.",
  cpm: "Custo por mil impressões: investimento ÷ impressões × 1.000.\nQuanto custa aparecer mil vezes. Mede o custo de alcance, não de resultado.",
  cliques: "Cliques no anúncio informados pela plataforma.",
  cpc: "Custo por clique: investimento ÷ cliques.\nQuanto custou, em média, cada clique.",
  leads:
    "Resultado informado pela própria plataforma.\nMeta: conversas iniciadas no WhatsApp.\nGoogle: conversões.\nNão é o mesmo número de leads do CRM.",
  cpl: 'Custo por lead: investimento ÷ leads desta tabela.\n"—" = a campanha não gerou lead no período.',
};

const CANAL_COR: Record<Canal, string> = {
  "Meta Ads": "var(--chart-4)",
  "Google Ads": "var(--chart-3)",
};

const keyOf = (r: CampaignRow) => `${r.canal}\u0000${r.campanha}`;
const int = (v: number) => Math.round(v).toLocaleString("pt-BR");
const pct = (v: number) =>
  v.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 0 });
const ratio = (a: number, b: number) => (b ? a / b : null);
const money = (v: number | null) => (v == null ? "—" : usd2(v));

type Totais = { investimento: number; impressoes: number; cliques: number; leads: number };
const soma = (list: CampaignRow[]): Totais =>
  list.reduce(
    (t, r) => ({
      investimento: t.investimento + r.investimento,
      impressoes: t.impressoes + r.impressoes,
      cliques: t.cliques + r.cliques,
      leads: t.leads + r.leads,
    }),
    { investimento: 0, impressoes: 0, cliques: 0, leads: 0 },
  );

export function CampaignTable({
  meta,
  google,
  loading,
}: {
  meta: AdRow[];
  google: AdRow[];
  loading: boolean;
}) {
  const [recorte, setRecorte] = useState<Recorte>("todas");
  const [canal, setCanal] = useState<"all" | Canal>("all");
  const [busca, setBusca] = useState("");
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [soSelecionadas, setSoSelecionadas] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({
    key: "investimento",
    dir: -1,
  });

  const all = useMemo(() => computeCampaigns(meta, google), [meta, google]);
  const temBlack = all.some((r) => isBlackFriday(r.campanha));
  // Seleção de campanhas que não existem mais no período não conta.
  const sel = useMemo(
    () => new Set(all.map(keyOf).filter((k) => selecionadas.has(k))),
    [all, selecionadas],
  );

  const doCanal = all.filter((r) => canal === "all" || r.canal === canal);

  const rows = useMemo(() => {
    const termos = busca
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    return doCanal
      .filter((r) =>
        recorte === "todas"
          ? true
          : recorte === "black"
            ? isBlackFriday(r.campanha)
            : !isBlackFriday(r.campanha),
      )
      .filter((r) => !termos.length || termos.some((t) => r.campanha.toLowerCase().includes(t)))
      .filter((r) => !soSelecionadas || !sel.size || sel.has(keyOf(r)))
      .map((r) => ({
        ...r,
        cpm: ratio(r.investimento * 1000, r.impressoes),
        cpc: ratio(r.investimento, r.cliques),
        cpl: ratio(r.investimento, r.leads),
      }))
      .sort((a, b) => {
        const va = a[sort.key];
        const vb = b[sort.key];
        if (va === null || vb === null) return (vb === null ? 1 : 0) - (va === null ? 1 : 0);
        const cmp =
          typeof va === "string" ? va.localeCompare(vb as string) : (va as number) - (vb as number);
        return cmp * sort.dir;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, busca, canal, recorte, sort, sel, soSelecionadas]);

  // Com campanhas marcadas, resumo e total contam só elas; sem marcação, tudo que está listado.
  const base = sel.size ? rows.filter((r) => sel.has(keyOf(r))) : rows;
  const total = soma(base);
  const totalPeriodo = soma(doCanal);
  const parcial = base.length !== doCanal.length;
  const maxInvest = Math.max(...rows.map((r) => r.investimento), 0);

  const toggle = (k: string) =>
    setSelecionadas((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const todasVisiveisMarcadas = rows.length > 0 && rows.every((r) => sel.has(keyOf(r)));
  const toggleTodas = () =>
    setSelecionadas((s) => {
      const n = new Set(s);
      rows.forEach((r) => (todasVisiveisMarcadas ? n.delete(keyOf(r)) : n.add(keyOf(r))));
      return n;
    });
  const limpar = () => {
    setSelecionadas(new Set());
    setSoSelecionadas(false);
  };

  const Th = (props: {
    k: SortKey;
    label: string;
    title?: string;
    left?: boolean;
    className?: string;
  }) => (
    <SortHeader
      k={props.k}
      label={props.label}
      help={HELP[props.k]}
      left={props.left ?? false}
      className={props.className ?? ""}
      sort={sort}
      onSort={setSort}
    />
  );

  const recorteNome =
    recorte === "normais"
      ? "Campanhas sem Black Friday"
      : recorte === "black"
        ? "Campanhas de Black Friday"
        : "Todas as campanhas";
  const resumoTitulo = sel.size
    ? `${sel.size} campanha${sel.size > 1 ? "s" : ""} selecionada${sel.size > 1 ? "s" : ""}`
    : `${recorteNome}${canal === "all" ? "" : ` do ${canal}`}${busca.trim() ? ` com “${busca.trim()}”` : ""}`;

  const cpl = ratio(total.investimento, total.leads);
  const cpc = ratio(total.investimento, total.cliques);
  const cpm = ratio(total.investimento * 1000, total.impressoes);

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 px-5 pt-5 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Investimento e leads por campanha
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Números das próprias plataformas, sem depender de UTM. Leads no Meta são conversas
              iniciadas no WhatsApp; no Google, conversões. Marque campanhas para somar só elas.
            </p>
          </div>
          {loading ? <span className="text-xs text-muted-foreground">Carregando…</span> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {temBlack ? (
            <Segmented
              label="Recorte de campanhas"
              value={recorte}
              onChange={setRecorte}
              options={[
                { value: "todas", label: "Todas" },
                { value: "normais", label: "Sem Black Friday" },
                { value: "black", label: "Só Black Friday" },
              ]}
            />
          ) : null}
          <Segmented
            label="Canal"
            value={canal}
            onChange={setCanal}
            options={[
              { value: "all", label: "Meta + Google" },
              { value: "Meta Ads", label: "Meta" },
              { value: "Google Ads", label: "Google" },
            ]}
          />
          <div className="relative ml-auto w-full sm:w-60">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar campanha"
              aria-label="Buscar campanha pelo nome"
              className="h-9 pl-8 text-sm"
            />
          </div>
        </div>

        {/* Resumo: responde direto "quanto investi / quantos leads" sem somar linha a linha. */}
        <div className="rounded-lg bg-secondary/50 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">{resumoTitulo}</p>
            {sel.size ? (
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
            ) : null}
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
            <Metric
              label="Investimento"
              value={usd2(total.investimento)}
              sub={
                parcial && totalPeriodo.investimento
                  ? `${pct(total.investimento / totalPeriodo.investimento)} de ${usd2(totalPeriodo.investimento)}`
                  : undefined
              }
              strong
            />
            <Metric
              label="Leads"
              value={int(total.leads)}
              sub={
                parcial && totalPeriodo.leads
                  ? `${pct(total.leads / totalPeriodo.leads)} de ${int(totalPeriodo.leads)}`
                  : undefined
              }
              strong
            />
            <Metric label="Custo por lead" value={money(cpl)} strong />
            <Metric
              label="Custo por clique"
              value={money(cpc)}
              sub={`${int(total.cliques)} cliques`}
            />
            <Metric
              label="Custo por mil impressões"
              value={money(cpm)}
              sub={`${int(total.impressoes)} impressões`}
            />
            <Metric label="Campanhas" value={String(base.length)} />
          </dl>
        </div>
      </div>

      <div className="overflow-x-auto border-t border-border">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="w-10 py-2.5 pl-5 pr-1">
                <input
                  type="checkbox"
                  aria-label="Selecionar todas as campanhas listadas"
                  checked={todasVisiveisMarcadas}
                  onChange={toggleTodas}
                  className="size-4 cursor-pointer accent-chart-2 [color-scheme:dark]"
                />
              </th>
              <Th k="campanha" label="Campanha" left />
              <Th k="investimento" label="Investimento" className="w-[18%]" />
              <Th k="impressoes" label="Impressões" className="hidden xl:table-cell" />
              <Th
                k="cpm"
                label="CPM"
                title="Custo por mil impressões"
                className="hidden lg:table-cell"
              />
              <Th k="cliques" label="Cliques" className="hidden xl:table-cell" />
              <Th k="cpc" label="CPC" title="Custo por clique" className="hidden md:table-cell" />
              <Th k="leads" label="Leads" />
              <Th k="cpl" label="Custo por lead" className="pr-5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const k = keyOf(r);
              const marcada = sel.has(k);
              return (
                <tr
                  key={k}
                  onClick={() => toggle(k)}
                  className={`cursor-pointer border-b border-border/60 last:border-0 ${
                    marcada ? "bg-secondary/60" : "hover:bg-secondary/30"
                  } ${sel.size && !marcada ? "text-muted-foreground" : ""}`}
                >
                  <td className="py-2.5 pl-5 pr-1" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${r.campanha}`}
                      checked={marcada}
                      onChange={() => toggle(k)}
                      className="size-4 cursor-pointer accent-chart-2 [color-scheme:dark]"
                    />
                  </td>
                  <td className="py-2.5 pr-3 pl-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={`font-medium ${sel.size && !marcada ? "" : "text-foreground"}`}
                      >
                        {r.campanha}
                      </span>
                      {isBlackFriday(r.campanha) ? (
                        <span className="shrink-0 rounded bg-foreground px-1.5 py-px text-xs font-semibold text-background">
                          Black Friday
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span
                        className="size-2 rounded-full"
                        style={{ background: CANAL_COR[r.canal] }}
                        aria-hidden
                      />
                      {r.canal}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="tabular-nums">{usd2(r.investimento)}</div>
                    {/* Barra: investimento relativo à maior campanha listada. */}
                    <div className="ml-auto mt-1 h-1 w-full max-w-[120px] rounded-full bg-secondary">
                      <div
                        className="ml-auto h-1 rounded-full"
                        style={{
                          width: `${maxInvest ? (r.investimento / maxInvest) * 100 : 0}%`,
                          background: CANAL_COR[r.canal],
                        }}
                      />
                    </div>
                  </td>
                  <td className="hidden px-3 py-2.5 text-right tabular-nums text-muted-foreground xl:table-cell">
                    {int(r.impressoes)}
                  </td>
                  <td className="hidden px-3 py-2.5 text-right tabular-nums lg:table-cell">
                    {money(r.cpm)}
                  </td>
                  <td className="hidden px-3 py-2.5 text-right tabular-nums text-muted-foreground xl:table-cell">
                    {int(r.cliques)}
                  </td>
                  <td className="hidden px-3 py-2.5 text-right tabular-nums md:table-cell">
                    {money(r.cpc)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{int(r.leads)}</td>
                  <td className="py-2.5 pl-3 pr-5 text-right tabular-nums">{money(r.cpl)}</td>
                </tr>
              );
            })}
            {!rows.length && !loading ? (
              <tr>
                <td colSpan={9} className="px-5 py-10 text-center text-sm text-muted-foreground">
                  Nenhuma campanha com investimento nesse período e filtro. Troque o período ou
                  limpe a busca.
                </td>
              </tr>
            ) : null}
          </tbody>
          {base.length > 1 ? (
            <tfoot>
              <tr className="border-t border-border bg-secondary/40 font-semibold text-foreground">
                <td className="py-3 pl-5 pr-1" />
                <td className="py-3 pl-2 pr-3">{sel.size ? "Total das selecionadas" : "Total"}</td>
                <td className="px-3 py-3 text-right tabular-nums">{usd2(total.investimento)}</td>
                <td className="hidden px-3 py-3 text-right tabular-nums xl:table-cell">
                  {int(total.impressoes)}
                </td>
                <td className="hidden px-3 py-3 text-right tabular-nums lg:table-cell">
                  {money(cpm)}
                </td>
                <td className="hidden px-3 py-3 text-right tabular-nums xl:table-cell">
                  {int(total.cliques)}
                </td>
                <td className="hidden px-3 py-3 text-right tabular-nums md:table-cell">
                  {money(cpc)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{int(total.leads)}</td>
                <td className="py-3 pl-3 pr-5 text-right tabular-nums">{money(cpl)}</td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </Card>
  );
}

function Metric({
  label,
  value,
  sub,
  strong,
}: {
  label: string;
  value: string;
  sub?: string | undefined;
  strong?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={`tabular-nums text-foreground ${strong ? "text-xl font-semibold" : "text-base font-medium"}`}
      >
        {value}
      </dd>
      {sub ? <dd className="text-xs tabular-nums text-muted-foreground">{sub}</dd> : null}
    </div>
  );
}
