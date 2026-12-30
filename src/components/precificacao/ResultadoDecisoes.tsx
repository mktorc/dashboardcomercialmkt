import { unirCategoria } from "@/lib/categoria";
import { Ajuda } from "@/components/precificacao/Ajuda";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Carregando } from "./Carregando";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ChevronDown } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CHAVE_REGISTRO,
  TABELA_REGISTRO,
  useRegistroSugestoesLigado,
} from "@/components/precificacao/registro-sugestoes";
import { fetchAll } from "@/lib/fetch-all";
import { gapNaBase, referenciaNaBase } from "@/lib/decisao-pipeline";
import { ESPERADA_ESTATISTICA, addDays, buildModel, usePace } from "@/lib/occupancy-pace";
import { dataBR, gapTxt, usd } from "@/lib/pricing-format";
import {
  AVALIAR_APOS_DIAS,
  avaliar,
  deuCerto,
  montarSugestoes,
  calibrar,
  resumir,
  type LinhaCalibracao,
  type Avaliacao,
  type GrupoSugestao,
  type LeituraTarifa,
  type LinhaClique,
  type LinhaRegistro,
  type Placar,
} from "@/lib/resultado-decisoes";

// pricing_suggestion_log e pricing_decisions ainda não estão nos tipos gerados.
const supabase = typedClient as unknown as SupabaseClient;

const GRUPO_TXT: Record<GrupoSugestao, string> = {
  baixar: "Baixar",
  subir: "Subir",
  "acao-comercial": "Revisar canais",
};
const OK_TXT: Record<GrupoSugestao, string> = {
  baixar: "recuperaram a ocupação",
  subir: "mantiveram o ritmo",
  "acao-comercial": "recuperaram a ocupação",
};
const RESULTADO_TXT = {
  fechou: "fechou o gap",
  "nao-fechou": "não fechou",
  manteve: "manteve o ritmo",
  "perdeu-ritmo": "perdeu ritmo",
} as const;
const SEGUIDA_TXT = { sim: "seguida", nao: "não seguida", "sem-leitura": "sem leitura" } as const;

/** Registros antigos separavam a SUV Executive em 7 e 8 lugares. */
const unida = <T extends { category: string }>(x: T): T => ({
  ...x,
  category: unirCategoria(x.category),
});

/** Dados da aba: registro diário, cliques e as leituras da nossa tarifa nas datas registradas. */
function useDados(ligado: boolean | undefined) {
  return useQuery({
    queryKey: [...CHAVE_REGISTRO, ligado],
    enabled: ligado !== undefined,
    queryFn: async () => {
      const registro: LinhaRegistro[] = [];
      if (ligado) {
        const r = await fetchAll((a, b) =>
          supabase
            .from(TABELA_REGISTRO)
            .select(
              "snapshot_date,pickup_date,category,action_group,current_rate,rate_source,rate_collected_at,action,capture_window,gap_pp,market_pct,suggested_min,suggested_max",
            )
            .order("snapshot_date")
            .order("id")
            .range(a, b),
        );
        if (r.error) throw r.error;
        registro.push(...(r.data as LinhaRegistro[]).map(unida));
      }
      const c = await fetchAll((a, b) =>
        supabase
          .from("pricing_decisions")
          .select(
            "decided_at,pickup_date_start,pickup_date_end,category,recommended_action,decision,current_rate",
          )
          .order("decided_at")
          .order("id")
          .range(a, b),
      );
      // Sem a tabela de cliques (migração 0060) segue só com o registro.
      const cliques = c.error ? [] : (c.data as LinhaClique[]).map(unida);
      const sugestoes = montarSugestoes(registro, cliques);
      const datas = [...new Set(sugestoes.map((s) => s.pickupDate))].sort();
      const desde = sugestoes.map((s) => s.snapshotDate).sort()[0];
      const historico: LeituraTarifa[] = [];
      for (let i = 0; i < datas.length && desde; i += 100) {
        const h = await fetchAll((a, b) =>
          supabase
            .from("our_rate_snapshots")
            .select("pickup_date,category,daily_rate,source,collected_at")
            .in("pickup_date", datas.slice(i, i + 100))
            .gte("collected_at", `${desde}T00:00:00Z`)
            .order("id")
            .range(a, b),
        );
        if (h.error) throw h.error;
        for (const x of h.data as {
          pickup_date: string;
          category: string;
          daily_rate: number;
          source: string;
          collected_at: string;
        }[])
          historico.push({
            pickupDate: x.pickup_date,
            category: unirCategoria(x.category),
            rate: Number(x.daily_rate),
            source: x.source,
            collectedAt: x.collected_at,
          });
      }
      return { sugestoes, historico, primeiroRegistro: registro[0]?.snapshot_date ?? null };
    },
    staleTime: 5 * 60_000,
  });
}

/** Avaliações das sugestões registradas (mesma conta da aba Resultados), para outras telas usarem. */
export function useAvaliacoes() {
  const pace = usePace();
  const ligado = useRegistroSugestoesLigado();
  const dados = useDados(ligado.data);
  const model = useMemo(
    () => (pace.data ? buildModel(pace.data.payload, ESPERADA_ESTATISTICA) : null),
    [pace.data],
  );
  const hoje = pace.data?.payload.hoje ?? null;
  const avs = useMemo(() => {
    if (!model || !hoje || !dados.data) return [];
    const ctx = {
      hoje,
      historico: dados.data.historico,
      gapEm: (d: string, c: string, b: string) => gapNaBase(model, d, c, b),
      refEm: (d: string, c: string, b: string) => referenciaNaBase(model, d, c, b),
    };
    return dados.data.sugestoes
      .map((s) => avaliar(s, ctx))
      .sort(
        (a, b) =>
          b.s.snapshotDate.localeCompare(a.s.snapshotDate) ||
          a.s.pickupDate.localeCompare(b.s.pickupDate),
      );
  }, [model, hoje, dados.data]);
  return { pace, ligado, dados, avs };
}

export function ResultadoDecisoes() {
  const { pace, ligado, dados, avs } = useAvaliacoes();
  const resumo = useMemo(() => resumir(avs), [avs]);
  const calib = useMemo(() => calibrar(avs), [avs]);

  if (pace.isLoading || ligado.isLoading || dados.isLoading)
    return <Carregando texto="Carregando…" />;
  if (pace.error || dados.error)
    return (
      <Card className="p-6 text-sm text-destructive">Não foi possível carregar os resultados.</Card>
    );

  const avaliadas = avs.filter((a) => a.status === "avaliada").length;
  const proximo =
    avs
      .filter((a) => a.status === "aguardando")
      .map((a) => a.liberaEm!)
      .sort()[0] ?? null;
  const semResultado = proximo
    ? `Os primeiros resultados saem em ${dataBR(proximo)}.`
    : `Os primeiros resultados saem ${AVALIAR_APOS_DIAS} dias depois do primeiro registro.`;

  return (
    <div className="space-y-4">
      {ligado.data ? null : (
        <p className="rounded-lg border border-warning/50 bg-warning/10 px-4 py-2.5 text-sm text-warning">
          O registro diário das sugestões está desligado: falta rodar o SQL no Supabase.
        </p>
      )}
      <Card className="space-y-3 p-4">
        <div>
          <p className="text-2xl font-semibold">
            {avaliadas
              ? `${avaliadas} de ${avs.length} sugestões já têm resultado`
              : avs.length
                ? `${avs.length} sugestões registradas, nenhuma com resultado ainda`
                : "Nenhuma sugestão registrada ainda"}
          </p>
          <p className="text-sm text-muted-foreground">
            {dados.data?.primeiroRegistro
              ? `Registrando desde ${dataBR(dados.data.primeiroRegistro)}. `
              : ""}
            Cada sugestão é conferida {AVALIAR_APOS_DIAS} dias depois, ou na retirada, se vier
            antes.
          </p>
        </div>
        {avs.length ? <LinhaDoTempo avs={avs} hoje={pace.data?.payload.hoje ?? ""} /> : null}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3 p-4">
          <h2 className="font-semibold">Seguir a sugestão deu mais certo?</h2>
          <SeguirOuNao resumo={resumo} vazio={semResultado} />
        </Card>
        <Card className="space-y-3 p-4">
          <div className="flex items-center gap-1.5">
            <h2 className="font-semibold">Que tamanho de mudança funciona</h2>
            <Ajuda titulo="Que tamanho de mudança funciona">
              <p>
                Só sugestões seguidas e já avaliadas, pela mudança que de fato foi aplicada. Se
                cortes maiores não dão mais certo que os menores, o degrau pode descer na aba Regras
                (e vice-versa). Espere umas 20 por barra antes de mexer.
              </p>
            </Ajuda>
          </div>
          <TamanhoDoPasso linhas={calib} vazio={semResultado} />
        </Card>
      </div>

      {avs.length ? <Lista avs={avs} /> : null}
    </div>
  );
}

const taxa = (p: Placar) => (p.n ? Math.round((p.ok / p.n) * 100) : null);
const COR_GRUPO: Record<GrupoSugestao, string> = {
  baixar: "var(--info)",
  subir: "var(--success)",
  "acao-comercial": "var(--warning)",
};
/** Com menos que isto a porcentagem ainda balança muito: a barra aparece apagada. */
const AMOSTRA_MIN = 20;

function Vazio({ texto }: { texto: string }) {
  return (
    <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
      {texto}
    </p>
  );
}

/** Quantas sugestões são conferidas em cada dia, por ação. Dias que já passaram, cheios; os que faltam, apagados. */
function LinhaDoTempo({ avs, hoje }: { avs: Avaliacao[]; hoje: string }) {
  const por = new Map<string, Record<GrupoSugestao, number>>();
  for (const a of avs) {
    const prazo = addDays(a.s.snapshotDate, AVALIAR_APOS_DIAS);
    const dia = a.s.pickupDate < prazo ? a.s.pickupDate : prazo;
    const x = por.get(dia) ?? { baixar: 0, subir: 0, "acao-comercial": 0 };
    x[a.s.grupo]++;
    por.set(dia, x);
  }
  // Os últimos 30 dias de conferência bastam: o registro cresce todo dia.
  const dados = [...por]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-30)
    .map(([dia, x]) => ({ dia, saiu: dia <= hoje, ...x }));
  return (
    <div className="space-y-2">
      <div className="h-40 w-full">
        <ResponsiveContainer>
          <BarChart data={dados} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="dia"
              tickFormatter={(d: string) => dataBR(d).slice(0, 5)}
              tick={{ fontSize: 11 }}
            />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
            <ChartTooltip
              cursor={{ fill: "var(--muted)", opacity: 0.4 }}
              contentStyle={{ fontSize: 12 }}
              labelFormatter={(d: string) =>
                `${d <= hoje ? "Conferidas em" : "Serão conferidas em"} ${dataBR(d)}`
              }
            />
            {(Object.keys(COR_GRUPO) as GrupoSugestao[]).map((g) => (
              <Bar
                key={g}
                dataKey={g}
                name={GRUPO_TXT[g]}
                stackId="dia"
                fill={COR_GRUPO[g]}
                isAnimationActive={false}
              >
                {dados.map((d) => (
                  <Cell key={d.dia} fillOpacity={d.saiu ? 1 : 0.45} />
                ))}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>Sugestões por dia em que o resultado sai:</span>
        {(Object.keys(COR_GRUPO) as GrupoSugestao[]).map((g) => (
          <span key={g} className="flex items-center gap-1">
            <span className="size-2 rounded-full" style={{ background: COR_GRUPO[g] }} />
            {GRUPO_TXT[g]}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Uma barra de 0 a 100% com o acerto e quantas decisões estão por trás. */
function BarraAcerto({ rotulo, p, cor }: { rotulo: string; p: Placar; cor: string }) {
  const t = taxa(p);
  return (
    <div className="flex items-center gap-2 text-xs tabular-nums">
      <span className="w-20 shrink-0 text-muted-foreground">{rotulo}</span>
      <span className="h-4 flex-1 overflow-hidden rounded bg-muted/50">
        <span
          className="block h-full"
          style={{ width: `${t ?? 0}%`, background: cor, opacity: p.n < AMOSTRA_MIN ? 0.5 : 1 }}
        />
      </span>
      <span className="w-24 shrink-0">
        {t == null ? (
          <span className="text-muted-foreground">sem resultado</span>
        ) : (
          <>
            <b className="text-sm">{t}%</b>{" "}
            <span className="text-muted-foreground">
              {p.ok} de {p.n}
            </span>
          </>
        )}
      </span>
    </div>
  );
}

function SeguirOuNao({ resumo, vazio }: { resumo: ReturnType<typeof resumir>; vazio: string }) {
  if (!resumo.some((r) => r.seguidas.n || r.naoSeguidas.n)) return <Vazio texto={vazio} />;
  return (
    <div className="space-y-4">
      {resumo.map((r) => {
        const s = taxa(r.seguidas);
        const n = taxa(r.naoSeguidas);
        return (
          <div key={r.grupo} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
              <span className="font-medium">
                {GRUPO_TXT[r.grupo]}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  % que {OK_TXT[r.grupo]}
                </span>
              </span>
              {s == null || n == null ? null : Math.min(r.seguidas.n, r.naoSeguidas.n) <
                AMOSTRA_MIN ? (
                <span className="text-xs text-muted-foreground">cedo para concluir</span>
              ) : (
                <span
                  className={`text-xs font-medium ${s > n ? "text-success" : s < n ? "text-warning" : "text-muted-foreground"}`}
                >
                  {s > n
                    ? `Seguir rendeu ${s - n} pontos a mais`
                    : s < n
                      ? `Não seguir foi ${n - s} pontos melhor: rever a regra`
                      : "Mesmo resultado"}
                </span>
              )}
            </div>
            <BarraAcerto rotulo="Seguindo" p={r.seguidas} cor={COR_GRUPO[r.grupo]} />
            <BarraAcerto rotulo="Não seguindo" p={r.naoSeguidas} cor="var(--muted-foreground)" />
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground">
        Barra apagada: menos de {AMOSTRA_MIN} decisões, ainda pode mudar bastante.
      </p>
    </div>
  );
}

function TamanhoDoPasso({ linhas, vazio }: { linhas: LinhaCalibracao[]; vazio: string }) {
  if (!linhas.some((l) => l.n)) return <Vazio texto={vazio} />;
  return (
    <div className="space-y-4">
      {(["baixar", "subir"] as const).map((g) => (
        <div key={g} className="space-y-1.5">
          <p className="text-sm font-medium">
            {GRUPO_TXT[g]}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              % que deu certo, pelo tamanho da mudança
            </span>
          </p>
          {linhas
            .filter((l) => l.grupo === g)
            .map((l) => (
              <div
                key={l.faixa}
                title={
                  l.variacaoMedia == null
                    ? undefined
                    : `Ocupação contra a esperada depois: ${l.variacaoMedia > 0 ? "+" : ""}${l.variacaoMedia.toFixed(1)} p.p.`
                }
              >
                <BarraAcerto rotulo={l.faixa} p={l} cor={COR_GRUPO[g]} />
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}

const PAGINA = 50;
const TODOS = "__todos__";

function Lista({ avs }: { avs: Avaliacao[] }) {
  const [limite, setLimite] = useState(PAGINA);
  const [aberta, setAberta] = useState(false);
  const [grupo, setGrupo] = useState<string>(TODOS);
  const [cat, setCat] = useState<string>(TODOS);
  const lista = avs.filter(
    (a) => (grupo === TODOS || a.s.grupo === grupo) && (cat === TODOS || a.s.category === cat),
  );
  if (!aberta)
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={() => setAberta(true)}
        className="inline-flex items-center gap-1 text-sm font-medium text-link hover:underline"
      >
        <ChevronDown className="size-4" aria-hidden /> Ver as {avs.length} sugestões, uma a uma
      </button>
    );
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded
          onClick={() => setAberta(false)}
          className="inline-flex items-center gap-1 text-sm font-medium text-link hover:underline"
        >
          <ChevronDown className="size-4 rotate-180" aria-hidden /> Esconder as sugestões
        </button>
        <div className="flex flex-wrap gap-2">
          <Escolha
            rotulo="Ação"
            value={grupo}
            onChange={(v) => (setGrupo(v), setLimite(PAGINA))}
            todos="Todas as ações"
            opcoes={Object.entries(GRUPO_TXT)}
          />
          <Escolha
            rotulo="Categoria"
            value={cat}
            onChange={(v) => (setCat(v), setLimite(PAGINA))}
            todos="Todas as categorias"
            opcoes={[...new Set(avs.map((a) => a.s.category))].sort().map((c) => [c, c])}
          />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1 font-normal">Sugerido em</th>
              <th className="font-normal">Retirada</th>
              <th className="font-normal">Categoria</th>
              <th className="font-normal">Sugestão</th>
              <th className="font-normal">Preço antes → depois</th>
              <th className="font-normal">Seguida?</th>
              <th className="font-normal">Gap antes → depois</th>
              <th className="font-normal">Resultado</th>
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, limite).map((a) => (
              <tr
                key={`${a.s.snapshotDate}|${a.s.pickupDate}|${a.s.category}|${a.s.grupo}`}
                className="border-t border-border"
              >
                <td className="py-1.5">{dataBR(a.s.snapshotDate)}</td>
                <td>{dataBR(a.s.pickupDate)}</td>
                <td>{a.s.category}</td>
                <td>{GRUPO_TXT[a.s.grupo]}</td>
                <td className="tabular-nums">
                  {usd(a.s.tarifa)} → {usd(a.precoDepois)}
                  {a.movPct != null ? (
                    <span className="text-xs text-muted-foreground">
                      {" "}
                      ({a.movPct > 0 ? "+" : ""}
                      {a.movPct.toFixed(0)}%)
                    </span>
                  ) : null}
                </td>
                <td>
                  {SEGUIDA_TXT[a.seguida]}
                  {a.comoSabe === "clique" ? (
                    <span className="text-xs text-muted-foreground"> (clique)</span>
                  ) : null}
                </td>
                <td className="tabular-nums">
                  {a.gapAntes != null ? `${gapTxt(a.gapAntes)} → ${gapTxt(a.gapDepois)}` : "—"}
                </td>
                <td>
                  <Status a={a} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lista.length > limite ? (
        <Button size="sm" variant="outline" onClick={() => setLimite((n) => n + PAGINA)}>
          Mostrar mais ({lista.length - limite} restantes)
        </Button>
      ) : null}
    </Card>
  );
}

function Escolha({
  rotulo,
  value,
  onChange,
  todos,
  opcoes,
}: {
  rotulo: string;
  value: string;
  onChange: (v: string) => void;
  todos: string;
  opcoes: [string, string][];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-48" aria-label={rotulo}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={TODOS}>{todos}</SelectItem>
        {opcoes.map(([v, t]) => (
          <SelectItem key={v} value={v}>
            {t}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Status({ a }: { a: Avaliacao }) {
  if (a.status === "aguardando")
    return <span className="text-muted-foreground">aguardando até {dataBR(a.liberaEm!)}</span>;
  if (a.status === "sem-ocupacao")
    return <span className="text-muted-foreground">sem ocupação para comparar</span>;
  if (a.status === "referencia-mudou")
    return <span className="text-muted-foreground">ano de referência mudou</span>;
  return (
    <span className={deuCerto(a) ? "font-medium text-success" : "font-medium text-warning"}>
      {RESULTADO_TXT[a.resultado!]}
    </span>
  );
}
