import { Ajuda } from "@/components/precificacao/Ajuda";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Carregando } from "./Carregando";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  CHAVE_REGISTRO,
  TABELA_REGISTRO,
  useRegistroSugestoesLigado,
} from "@/components/precificacao/registro-sugestoes";
import { fetchAll } from "@/lib/fetch-all";
import { gapNaBase, referenciaNaBase } from "@/lib/decisao-pipeline";
import { ESPERADA_ESTATISTICA, buildModel, usePace } from "@/lib/occupancy-pace";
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
  baixar: "fecharam o gap",
  subir: "mantiveram o ritmo",
  "acao-comercial": "fecharam o gap",
};
const RESULTADO_TXT = {
  fechou: "fechou o gap",
  "nao-fechou": "não fechou",
  manteve: "manteve o ritmo",
  "perdeu-ritmo": "perdeu ritmo",
} as const;
const SEGUIDA_TXT = { sim: "seguida", nao: "não seguida", "sem-leitura": "sem leitura" } as const;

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
        registro.push(...(r.data as LinhaRegistro[]));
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
      const cliques = c.error ? [] : (c.data as LinhaClique[]);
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
            .gt("collected_at", `${desde}T23:59:59Z`)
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
            category: x.category,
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

  const avaliadas = avs.filter((a) => a.status === "avaliada");
  const aguardando = avs.filter((a) => a.status === "aguardando");
  const proximo = aguardando.map((a) => a.liberaEm!).sort()[0] ?? null;

  return (
    <div className="space-y-4">
      {/* Uma linha de status no lugar dos parágrafos: as regras ficam no "Como avaliamos" do topo. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-border bg-card/60 px-4 py-2.5 text-sm">
        <span className="flex items-center gap-1.5">
          <span className={`size-2 rounded-full ${ligado.data ? "bg-success" : "bg-warning"}`} />
          {ligado.data
            ? dados.data?.primeiroRegistro
              ? `Registrando desde ${dataBR(dados.data.primeiroRegistro)}`
              : "Registro ligado"
            : "Registro desligado (falta o SQL)"}
        </span>
        <span className="text-muted-foreground">{avs.length} sugestões</span>
        <span className="text-muted-foreground">{avaliadas.length} avaliadas</span>
        <span className="text-muted-foreground">
          {aguardando.length} aguardando
          {proximo ? ` · próximos resultados em ${dataBR(proximo)}` : ""}
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {resumo.map((r) => (
          <CartaoGrupo key={r.grupo} grupo={r.grupo} r={r} />
        ))}
      </div>

      <Calibracao linhas={calib} />

      {avs.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          Nenhuma sugestão registrada ainda. Os primeiros resultados aparecem {AVALIAR_APOS_DIAS}{" "}
          dias depois do primeiro registro.
        </Card>
      ) : (
        <>
          <Lista avs={avs} />
        </>
      )}
    </div>
  );
}

function taxa(p: Placar) {
  return p.n ? Math.round((p.ok / p.n) * 100) : null;
}

function CartaoGrupo({
  grupo,
  r,
}: {
  grupo: GrupoSugestao;
  r: ReturnType<typeof resumir>[number];
}) {
  const ts = taxa(r.seguidas);
  const tn = taxa(r.naoSeguidas);
  const lado = (rotulo: string, p: Placar, t: number | null, cor: string) => (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">{rotulo}</div>
      <div className="text-2xl font-semibold tabular-nums">{t != null ? `${t}%` : "—"}</div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={`h-full ${cor}`} style={{ width: `${t ?? 0}%` }} />
      </div>
      <div className="text-xs text-muted-foreground tabular-nums">
        {p.n ? `${p.ok} de ${p.n}` : "nenhuma avaliada"}
      </div>
    </div>
  );
  return (
    <Card className="space-y-3 p-4 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{GRUPO_TXT[grupo]}</span>
        <span className="text-xs text-muted-foreground">
          {r.aguardando} aguardando
          {r.semLeitura ? ` · ${r.semLeitura} sem leitura` : ""}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {lado("Seguidas", r.seguidas, ts, "bg-success")}
        {lado("Não seguidas", r.naoSeguidas, tn, "bg-muted-foreground/50")}
      </div>
      <p className="text-xs text-muted-foreground">% que {OK_TXT[grupo]}</p>
      {ts != null && tn != null ? (
        <p
          className={`text-xs font-medium ${ts > tn ? "text-success" : ts < tn ? "text-warning" : "text-muted-foreground"}`}
        >
          {ts > tn
            ? `Seguir rendeu +${ts - tn} p.p.`
            : ts < tn
              ? `Não seguir foi ${tn - ts} p.p. melhor: rever a regra`
              : "Mesmo resultado"}
          {r.seguidas.n + r.naoSeguidas.n < 20 ? " · amostra pequena" : ""}
        </p>
      ) : null}
    </Card>
  );
}

const PAGINA = 50;

function Lista({ avs }: { avs: Avaliacao[] }) {
  const [limite, setLimite] = useState(PAGINA);
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">Sugestões</h2>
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
            {avs.slice(0, limite).map((a) => (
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
      {avs.length > limite ? (
        <Button size="sm" variant="outline" onClick={() => setLimite((n) => n + PAGINA)}>
          Mostrar mais ({avs.length - limite} restantes)
        </Button>
      ) : null}
    </Card>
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

/** Quanto cada tamanho de mudança trouxe: base para ajustar os degraus na aba Regras. */
function Calibracao({ linhas }: { linhas: LinhaCalibracao[] }) {
  const total = linhas.reduce((a, l) => a + l.n, 0);
  return (
    <Card className="space-y-2 p-4 text-sm">
      <div className="flex items-center gap-1.5">
        <h2 className="font-semibold">Tamanho do passo × resultado</h2>
        <Ajuda titulo="Tamanho do passo × resultado">
          <p>
            Só sugestões seguidas e já avaliadas, pela mudança que de fato foi aplicada. Se cortes
            maiores não fecham mais que os menores, o degrau pode descer na aba Regras (e
            vice-versa).
          </p>
        </Ajuda>
      </div>
      {total < 20 ? (
        <p className="text-xs text-muted-foreground">
          Amostra pequena: espere umas 20 por linha antes de mexer.
        </p>
      ) : null}
      <table className="w-full text-xs tabular-nums">
        <thead className="text-muted-foreground">
          <tr className="text-left">
            <th className="py-1 font-normal">Ação</th>
            <th className="font-normal">Mudança aplicada</th>
            <th className="font-normal">Decisões</th>
            <th className="font-normal">Deram certo</th>
            <th className="font-normal">Ocupação vs meta depois</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={`${l.grupo}|${l.faixa}`} className="border-t border-border">
              <td className="py-1">{l.grupo === "baixar" ? "Baixar" : "Subir"}</td>
              <td>{l.faixa}</td>
              <td>{l.n}</td>
              <td>{l.n ? `${Math.round((l.ok / l.n) * 100)}%` : "—"}</td>
              <td>
                {l.variacaoMedia == null
                  ? "—"
                  : `${l.variacaoMedia > 0 ? "+" : ""}${l.variacaoMedia.toFixed(1)} p.p.`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
