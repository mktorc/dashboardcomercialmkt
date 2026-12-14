import { ArrowRight, Calculator, Check, CircleHelp, Flag, TriangleAlert } from "lucide-react";
import { InfoPopover } from "@/components/dashboard/KpiCard";
import { Contra, DeltaBadge, Titulo } from "@/components/dashboard/painel";
import type { Aviso, CanalAviso } from "@/lib/avisos-marketing";
import { cn } from "@/lib/utils";
import { brl, pct, usd2, type MarketingFunnel } from "@/lib/analytics";

const n = (v: number) => v.toLocaleString("pt-BR");

/** Números do topo, já na regra de Meta + Google (ou da origem filtrada). */
export type KpisMarketing = {
  spend: number;
  metaSpend: number;
  googleSpend: number;
  teamSpend: number;
  cplLeads: number;
  cpl: number;
  convWon: number;
  conversion: number;
  ticket: number;
  revenue: number;
  reservations: number;
  cac: number | null;
  cacPct: number | null;
  cacReservations: number;
  cacRevenue: number;
  roas: number;
  roasRevenue: number;
};

/** A abertura: o caminho do dinheiro, do investimento ao faturamento, com o custo de cada trecho. */
export function RotaInvestimento({
  k,
  anterior,
  origem,
  comEquipe,
  meta,
}: {
  k: KpisMarketing;
  anterior: KpisMarketing | null;
  origem: string | null;
  comEquipe: boolean;
  /** Meta do mês, só quando o recorte é comparável com ela. */
  meta: { roas: number; mes: string } | null;
}) {
  const de = origem ?? "Meta e Google";
  const paradas = [
    {
      valor: brl(k.spend),
      nome: comEquipe ? "investidos, com a equipe" : "investidos em mídia",
      trecho: k.cplLeads ? `${usd2(k.cpl)} por oportunidade` : null,
    },
    {
      valor: n(k.cplLeads),
      nome: "oportunidades",
      trecho: k.cplLeads ? `${pct(k.conversion)} viraram reserva` : null,
    },
    {
      valor: n(k.cacReservations),
      nome: "reservas",
      trecho: k.cacReservations ? `${brl(k.cacRevenue / k.cacReservations)} por reserva` : null,
    },
    { valor: brl(k.roasRevenue), nome: "em faturamento", trecho: null },
  ].slice(k.spend > 0 ? 0 : 1); // sem mídia, a rota começa nas oportunidades
  const fim = paradas.length - 1;
  return (
    <section aria-label="Retorno do investimento" className="placa">
      <div className="px-3 py-3 sm:px-6 sm:py-5">
        <h2 className="max-w-[32ch] text-3xl font-bold leading-tight sm:text-5xl">
          {k.spend > 0
            ? `Cada US$ 1 investido voltou ${usd2(k.roas)}`
            : `${brl(k.roasRevenue)} em reservas de ${de}`}
        </h2>
        <p className="mt-3 max-w-[95ch] text-base sm:text-lg">
          {k.spend > 0
            ? `Só conta o faturamento das reservas de ${de}.${anterior && anterior.spend > 0 ? ` No período anterior, cada US$ 1 voltou ${usd2(anterior.roas)}.` : ""}`
            : "Sem investimento em mídia registrado para esta origem no período."}
        </p>
        {meta && k.spend > 0 ? (
          <p className="mt-3 flex items-center gap-2 text-base font-semibold sm:text-lg">
            {k.roas >= meta.roas ? (
              <Check aria-hidden className="size-5 shrink-0" />
            ) : (
              <TriangleAlert aria-hidden className="size-5 shrink-0" />
            )}
            Meta de {meta.mes}: {usd2(meta.roas)}.{" "}
            {k.roas >= meta.roas
              ? "Batida até aqui."
              : `Com este investimento, faltam ${brl(meta.roas * k.spend - k.roasRevenue)} em reservas.`}
          </p>
        ) : null}
        <ol className={cn("mt-8 grid", fim === 3 ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
          {paradas.map((p, i) => (
            <li
              key={p.nome}
              className="relative border-l-2 border-dashed border-white/60 pb-6 pl-5 last:border-transparent last:pb-0 sm:border-0 sm:p-0"
            >
              <span
                aria-hidden
                className="absolute -left-[7px] top-2 size-3 rounded-full bg-white sm:hidden"
              />
              <p className="text-2xl font-semibold leading-none sm:text-3xl">{p.valor}</p>
              <p className="mt-1 text-base">{p.nome}</p>
              <div
                aria-hidden
                className={`pista mt-4 hidden sm:block ${i ? "rounded-l-none" : ""} ${i < fim ? "rounded-r-none" : ""}`}
              >
                {i < fim ? (
                  <span className="absolute left-3 top-1/2 size-5 -translate-y-1/2 rounded-full border-4 border-background bg-white" />
                ) : (
                  <span className="flex h-full items-center bg-[var(--brand-vivid)] px-3 text-accent-foreground">
                    <Flag className="size-5" />
                  </span>
                )}
              </div>
              {p.trecho ? <p className="mt-2 text-base font-semibold">{p.trecho}</p> : null}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Quedas fora do normal no funil, logo abaixo da abertura. Sem queda, não aparece nada. */
export function Avisos({ avisos, abrir }: { avisos: Aviso[]; abrir: (c: CanalAviso) => void }) {
  if (!avisos.length) return null;
  return (
    <section aria-label="Merece atenção">
      <Titulo ajuda="Quedas em relação ao período anterior que não se explicam por oscilação normal.">
        Merece atenção
      </Titulo>
      <ul className="divide-y divide-border">
        {avisos.map((a) => (
          <li key={a.texto} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4 first:pt-0">
            <TriangleAlert aria-hidden className="size-6 shrink-0 text-warning" />
            <div className="min-w-0 flex-1 basis-60">
              <p className="text-lg font-semibold text-foreground">{a.texto}</p>
              <p className="text-base text-muted-foreground">{a.detalhe}</p>
            </div>
            <button
              type="button"
              onClick={() => abrir(a.canal)}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-link hover:underline"
            >
              Ver no funil <ArrowRight aria-hidden className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Custos e taxas do período, com o anterior e a divisão entre Meta e Google. */
export function Eficiencia({
  k,
  anterior,
  meta,
  google,
  periodoAnterior,
  origem,
  metaCac,
}: {
  k: KpisMarketing;
  anterior: KpisMarketing | null;
  /** Só em "Todas as origens". */
  meta: Canal | null;
  google: Canal | null;
  periodoAnterior: string;
  origem: string | null;
  metaCac: number | null;
}) {
  const escopo = origem ? "" : " de Meta + Google";
  const porCanal = (f: (c: Canal) => string) =>
    meta && google ? { meta: f(meta), google: f(google) } : null;
  const itens = [
    {
      pago: true,
      nome: "Investimento",
      valor: brl(k.spend),
      antes: anterior ? brl(anterior.spend) : null,
      delta: <DeltaBadge current={k.spend} previous={anterior?.spend} neutro />,
      canais: origem ? null : { meta: brl(k.metaSpend), google: brl(k.googleSpend) },
      ajuda:
        "Gasto do Meta Ads e do Google Ads no período (mais a equipe de marketing, se a opção estiver marcada).",
      conta: `Meta ${brl(k.metaSpend)} + Google ${brl(k.googleSpend)}${k.teamSpend ? ` + Equipe ${brl(k.teamSpend)}` : ""} = ${brl(k.spend)}`,
    },
    {
      pago: true,
      nome: "Custo por oportunidade (CPL)",
      valor: usd2(k.cpl),
      antes: anterior ? usd2(anterior.cpl) : null,
      delta: <DeltaBadge current={k.cpl} previous={anterior?.cpl} invert />,
      canais: porCanal((c) => usd2(c.cpl)),
      ajuda: "Investimento ÷ oportunidades criadas no período.",
      conta: `${brl(k.spend)} ÷ ${n(k.cplLeads)} oportunidades criadas${escopo} = ${usd2(k.cpl)}\nOportunidades: ClickMassa desde 15/06/2026; antes, leads do Kommo da origem.`,
    },
    {
      pago: false,
      nome: "Conversão",
      valor: pct(k.conversion),
      antes: anterior ? pct(anterior.conversion) : null,
      delta: <DeltaBadge current={k.conversion} previous={anterior?.conversion} mode="pp" />,
      canais: porCanal((c) => pct(c.conversion)),
      ajuda: "Ganhas ÷ oportunidades criadas no período.",
      conta: `${n(k.convWon)} ganhas ÷ ${n(k.cplLeads)} oportunidades criadas${escopo} = ${pct(k.conversion)}`,
    },
    {
      pago: true,
      nome: "Custo por reserva (CAC)",
      valor: k.cac == null ? "—" : brl(k.cac),
      antes: anterior?.cac == null ? null : brl(anterior.cac),
      delta: <DeltaBadge current={k.cac} previous={anterior?.cac} invert />,
      canais: porCanal((c) => (c.cac == null ? "—" : brl(c.cac))),
      ajuda: `Quanto custa conquistar cada reserva.${k.cacPct == null ? "" : `\nEquivale a ${pct(k.cacPct)} do faturamento em rack rate dessas reservas.`}`,
      conta: `${brl(k.spend)} ÷ ${n(k.cacReservations)} reservas${escopo} = ${k.cac == null ? "—" : brl(k.cac)}\nCAC percentual: ${brl(k.spend)} ÷ ${brl(k.cacRevenue)} = ${k.cacPct == null ? "—" : pct(k.cacPct)}`,
    },
    {
      pago: false,
      nome: "Ticket médio",
      valor: brl(k.ticket),
      antes: anterior ? brl(anterior.ticket) : null,
      delta: <DeltaBadge current={k.ticket} previous={anterior?.ticket} />,
      canais: porCanal((c) => brl(c.ticket)),
      ajuda: `Faturamento ÷ reservas confirmadas${origem ? " da origem" : " de todas as origens, não só Meta e Google"}.`,
      conta: `${brl(k.revenue)} ÷ ${n(k.reservations)} reservas = ${brl(k.ticket)}`,
    },
  ].filter((i) => !i.pago || k.spend > 0 || (anterior?.spend ?? 0) > 0);
  return (
    <section>
      <Titulo nota={`Comparado com ${periodoAnterior}.`}>Custo e eficiência</Titulo>
      <dl className="divide-y divide-border">
        {itens.map((i) => (
          <div key={i.nome} className="flex items-start justify-between gap-4 py-4 first:pt-1">
            <dt>
              <span className="flex items-center gap-1.5 text-base font-medium text-foreground">
                {i.nome}
                <InfoPopover icon={CircleHelp} ariaLabel={`O que é ${i.nome}`} text={i.ajuda} />
                <InfoPopover
                  icon={Calculator}
                  ariaLabel={`Cálculo de ${i.nome} com os dados do período`}
                  text={i.conta}
                />
              </span>
              {i.nome.includes("CAC") && metaCac && k.cac != null ? (
                <span className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                  meta {brl(metaCac)}
                  <Contra bom={k.cac <= metaCac}>
                    {brl(Math.abs(k.cac - metaCac))} {k.cac <= metaCac ? "abaixo" : "acima"}
                  </Contra>
                </span>
              ) : null}
              {i.canais ? (
                <span className="mt-1 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                  <span>
                    Meta <b className="font-semibold text-foreground">{i.canais.meta}</b>
                  </span>
                  <span>
                    Google <b className="font-semibold text-foreground">{i.canais.google}</b>
                  </span>
                </span>
              ) : null}
            </dt>
            <dd className="shrink-0 text-right">
              <span className="block text-3xl font-semibold leading-none text-foreground">
                {i.valor}
              </span>
              <span className="mt-1.5 flex items-center justify-end gap-2 text-sm text-muted-foreground">
                {i.antes ? `antes ${i.antes}` : null}
                {i.delta}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
type Canal = { cpl: number; conversion: number; cac: number | null; ticket: number };

/** Etapas em ordem, com a taxa de passagem escrita entre uma e outra. */
export function Funil({
  atual,
  anterior,
}: {
  atual: MarketingFunnel;
  anterior: MarketingFunnel | null;
}) {
  // As taxas vêm na ordem das etapas; a que sobra no fim é a conversão de ponta a ponta.
  const casadas = atual.metrics.length >= atual.stages.length - 1;
  const entre = casadas ? atual.metrics.slice(0, atual.stages.length - 1) : [];
  const soltas = atual.metrics.slice(entre.length);
  const taxa = (m: MarketingFunnel["metrics"][number]) => {
    const antes = anterior?.metrics.find((p) => p.label === m.label)?.value;
    return (
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <b className="text-base font-semibold text-foreground">
          {m.value === null ? "—" : pct(m.value)}
        </b>
        {m.label.replace(/\s*\(.*\)$/, "")}
        <DeltaBadge current={m.value} previous={antes} mode="pp" />
      </span>
    );
  };
  return (
    <>
      <ol>
        {atual.stages.map((e, i) => {
          const antes = anterior?.stages.find((p) => p.label === e.label);
          const passagem = entre[i];
          return (
            <li key={e.label}>
              <div className="flex items-center justify-between gap-4 rounded-lg bg-card px-4 py-3">
                <div className="min-w-0">
                  <p className="text-base text-foreground">{e.label.replace(/^\d+ · /, "")}</p>
                  {e.hint ? <p className="text-sm text-muted-foreground">{e.hint}</p> : null}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-3xl font-semibold leading-none text-foreground">
                    {n(e.count)}
                  </p>
                  {antes ? (
                    <p className="mt-1.5 flex items-center justify-end gap-2 text-sm text-muted-foreground">
                      antes {n(antes.count)}
                      <DeltaBadge current={e.count} previous={antes.count} />
                    </p>
                  ) : null}
                </div>
              </div>
              {passagem ? (
                <div className="ml-6 border-l-2 border-dashed border-muted-foreground/60 py-3 pl-5">
                  {taxa(passagem)}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {soltas.length ? (
        <div className="mt-4 space-y-2 px-4">
          {soltas.map((m) => (
            <div key={m.label}>{taxa(m)}</div>
          ))}
        </div>
      ) : null}
    </>
  );
}
