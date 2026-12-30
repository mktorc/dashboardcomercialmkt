import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Ajuda } from "@/components/precificacao/Ajuda";
import {
  CHAVE_REGISTRO,
  TABELA_REGISTRO,
  useRegistroSugestoesLigado,
} from "@/components/precificacao/registro-sugestoes";
import { unirCategoria } from "@/lib/categoria";
import { fetchAll } from "@/lib/fetch-all";
import { gapNaBase, referenciaNaBase } from "@/lib/decisao-pipeline";
import {
  FOLGA_CARROS,
  agruparMudancas,
  deixadasPassar,
  listarMudancas,
  medirTodas,
  mudancasDiretas,
  type Deixada,
  type GrupoMudanca,
  type LinhaHq,
  type Veredito,
} from "@/lib/mudancas-preco";
import { ESPERADA_ESTATISTICA, addDays, buildModel, usePace } from "@/lib/occupancy-pace";
import { dataBR, usd } from "@/lib/pricing-format";
import type { Range } from "@/lib/pricing-range";
import {
  AVALIAR_APOS_DIAS,
  avaliar,
  montarSugestoes,
  type LeituraTarifa,
  type LinhaClique,
  type LinhaRegistro,
} from "@/lib/resultado-decisoes";
import { Carregando } from "./Carregando";

// pricing_suggestion_log, pricing_decisions e pricing_hq_log ainda não estão nos tipos gerados.
const supabase = typedClient as unknown as SupabaseClient;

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
            "decided_at,pickup_date_start,pickup_date_end,category,recommended_action,decision,current_rate,applied_price",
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
      return {
        sugestoes,
        historico,
        cliques,
        primeiroRegistro: registro[0]?.snapshot_date ?? null,
      };
    },
    staleTime: 5 * 60_000,
  });
}

/** Avaliações das sugestões registradas, para outras telas usarem. */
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
  return { pace, ligado, dados, avs, model, hoje };
}

/** Registro do botão "Aplicar no HQ". */
function useLogHq() {
  return useQuery({
    queryKey: ["pricing-hq-log"],
    queryFn: async () => {
      const r = await fetchAll((a, b) =>
        supabase.from("pricing_hq_log").select("at,category,applied").order("id").range(a, b),
      );
      if (r.error) throw r.error;
      return r.data as LinhaHq[];
    },
  });
}

type Abrir = (cat: string | null, r: Range) => void;

export function ResultadoDecisoes({ onAbrirPrioridades }: { onAbrirPrioridades: Abrir }) {
  const { pace, ligado, dados, avs, model, hoje } = useAvaliacoes();
  const log = useLogHq();
  const mudancas = useMemo(
    () =>
      log.data && dados.data && hoje
        ? listarMudancas([
            ...log.data,
            ...mudancasDiretas(
              dados.data.cliques,
              dados.data.sugestoes,
              dados.data.historico,
              log.data,
              hoje,
            ),
          ])
        : [],
    [log.data, dados.data, hoje],
  );
  const grupos = useMemo(
    () => (model && hoje ? agruparMudancas(medirTodas(model, mudancas, hoje)) : []),
    [model, hoje, mudancas],
  );
  const deixadas = useMemo(
    () => (model && hoje ? deixadasPassar(model, avs, mudancas, hoje) : []),
    [model, hoje, avs, mudancas],
  );

  if (pace.isLoading || ligado.isLoading || dados.isLoading || log.isLoading)
    return <Carregando texto="Carregando…" />;
  if (pace.error || dados.error || log.error || !hoje)
    return (
      <Card className="p-6 text-sm text-destructive">Não foi possível carregar os resultados.</Card>
    );

  return (
    <div className="space-y-4">
      {ligado.data ? null : (
        <p className="rounded-lg border border-warning/50 bg-warning/10 px-4 py-2.5 text-sm text-warning">
          O registro diário das sugestões está desligado: falta rodar o SQL no Supabase.
        </p>
      )}
      <Resumo grupos={grupos} />
      {grupos.length ? <Mudancas grupos={grupos} hoje={hoje} onAbrir={onAbrirPrioridades} /> : null}
      <FicouParaTras itens={deixadas} hoje={hoje} onAbrir={onAbrirPrioridades} />
    </div>
  );
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const num = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const dia = (iso: string) => dataBR(iso).slice(0, 5);
const periodo = (de: string, ate: string) => (de === ate ? dia(de) : `${dia(de)} a ${dia(ate)}`);

function Resumo({ grupos }: { grupos: GrupoMudanca[] }) {
  const datas = grupos.reduce((n, g) => n + g.itens.length, 0);
  // Só o que tem com o que comparar entra nos dois lados da conta.
  const com = grupos.filter((g) => g.dinheiroPrevisto != null && g.dias > 0);
  const entrou = com.reduce((n, g) => n + g.dinheiro, 0);
  const previsto = com.reduce((n, g) => n + g.dinheiroPrevisto!, 0);
  const conta = (v: Veredito) => grupos.filter((g) => g.veredito === v).length;
  const proximo = grupos
    .flatMap((g) => g.sai ?? [])
    .sort()
    .at(0);
  const dif = Math.round(entrou) - Math.round(previsto);
  const julgadas = conta("funcionou") + conta("empate") + conta("nao-funcionou");
  return (
    <Card className="space-y-2 p-4">
      <div className="flex items-start gap-1.5">
        <p className="text-2xl font-semibold">
          {!datas
            ? "Nenhuma tarifa mudada pelo painel ainda"
            : com.length
              ? `Entraram ${usd(entrou)} nas datas em que você mexeu`
              : `Você mudou o preço de ${plural(datas, "diária", "diárias")}`}
        </p>
        <Ajuda titulo="Como esta conta é feita">
          <p>
            Entram os preços mudados pelo botão Aplicar no HQ e os aceitos na fila que você mudou
            direto no HQ (vale o preço lido lá). As reservas contam a partir do dia seguinte.
          </p>
          <p>
            O previsto é o que o ano mais parecido vendeu nos mesmos dias, ao preço antigo, ajustado
            pelo ritmo da categoria nas datas em que você não mexeu. É uma estimativa: diferença de
            até {FOLGA_CARROS} carro por data pode ser acaso.
          </p>
        </Ajuda>
      </div>
      <p className="text-sm text-muted-foreground">
        {!datas ? (
          "Quando você aplicar um preço pela fila, ele aparece aqui com as reservas que entraram depois."
        ) : com.length ? (
          <>
            Sem mexer no preço, a estimativa era {usd(previsto)}
            {dif === 0 ? "." : ": "}
            {dif === 0 ? null : (
              <b className={dif > 0 ? "text-success" : "text-warning"}>
                {usd(Math.abs(dif))} {dif > 0 ? "a mais" : "a menos"}
              </b>
            )}
            {dif === 0 ? null : "."}
          </>
        ) : (
          "As reservas contam a partir do dia seguinte ao da mudança."
        )}
        {proximo
          ? ` ${julgadas ? "Próximo resultado" : "O primeiro resultado sai"} em ${dataBR(proximo)}.`
          : ""}
      </p>
      {julgadas ? (
        <p className="text-sm">
          Funcionaram: <b className="text-success">{conta("funcionou")}</b> · Não funcionaram:{" "}
          <b className="text-warning">{conta("nao-funcionou")}</b> · Dentro do previsto:{" "}
          {conta("empate")} · Em acompanhamento: {conta("cedo")}
        </p>
      ) : null}
    </Card>
  );
}

const VEREDITO: Record<Veredito, { txt: string; cor: string }> = {
  funcionou: { txt: "Funcionou", cor: "bg-success/15 text-success" },
  "nao-funcionou": { txt: "Não funcionou", cor: "bg-warning/15 text-warning" },
  empate: { txt: "Dentro do previsto", cor: "bg-muted text-foreground" },
  cedo: { txt: "Cedo para dizer", cor: "bg-muted text-muted-foreground" },
  "sem-comparacao": { txt: "Sem comparação", cor: "bg-muted text-muted-foreground" },
  trocada: { txt: "Preço mudou de novo", cor: "bg-muted text-muted-foreground" },
};

/** Faixa de preços do grupo: "120" ou "85–91". */
function faixa(xs: number[]) {
  const a = Math.round(Math.min(...xs));
  const b = Math.round(Math.max(...xs));
  return a === b ? `${a}` : `${a}–${b}`;
}

function proximoPasso(g: GrupoMudanca, passou: boolean): string {
  const antigo = `US$ ${faixa(g.itens.map((x) => x.m.de))}`;
  if (g.veredito === "funcionou")
    return passou
      ? "Deu certo: vale repetir em datas parecidas."
      : "Manter este preço. Se a venda seguir forte, a fila sugere o próximo passo.";
  if (g.veredito === "nao-funcionou") {
    if (passou)
      return g.direcao === "baixar"
        ? "O desconto não se pagou nesta data."
        : "O aumento não se pagou nesta data.";
    return g.direcao === "baixar"
      ? `O desconto não se pagou. Voltar para ${antigo} ou ver o que a fila sugere agora.`
      : `O aumento segurou a venda. Voltar para ${antigo} ou ver o que a fila sugere agora.`;
  }
  if (g.veredito === "empate")
    return g.direcao === "subir" && g.dinheiro >= g.dinheiroPrevisto!
      ? "A venda seguiu no ritmo, com preço maior."
      : "A diferença é pequena: não dá para dizer que foi o preço.";
  if (g.veredito === "cedo") return `Resultado em ${dataBR(g.sai!)}.`;
  if (g.veredito === "trocada")
    return `Durou ${plural(g.dias, "dia", "dias")}: não deu tempo de medir.`;
  return g.dias
    ? "Nenhum ano anterior serve de comparação: olhar o mercado."
    : "Mudou no dia da retirada: não há o que medir.";
}

const PAGINA = 20;

function Mudancas({
  grupos,
  hoje,
  onAbrir,
}: {
  grupos: GrupoMudanca[];
  hoje: string;
  onAbrir: Abrir;
}) {
  const [limite, setLimite] = useState(PAGINA);
  return (
    <Card className="space-y-1 p-4">
      <h2 className="font-semibold">Suas mudanças de preço</h2>
      <ul className="divide-y divide-border">
        {grupos.slice(0, limite).map((g) => {
          const passou = g.ate < hoje;
          const frota = g.itens[0]!.frota;
          const agora = g.itens.reduce((n, x) => n + x.vendidosDepois, 0) / g.itens.length;
          const v = VEREDITO[g.veredito];
          const porData = g.itens.length > 1 ? " por data" : "";
          return (
            <li
              key={g.chave}
              className="grid gap-x-4 gap-y-1 py-3 text-sm md:grid-cols-[1fr_1fr_auto]"
            >
              <div>
                <p className="font-medium">
                  {g.category}, {periodo(g.de, g.ate)}
                </p>
                <p className="tabular-nums">
                  {g.direcao === "baixar" ? "Baixou" : "Subiu"} de US${" "}
                  {faixa(g.itens.map((x) => x.m.de))} para{" "}
                  <b>{faixa(g.itens.map((x) => x.m.para))}</b>
                  <span className="text-muted-foreground">
                    {" "}
                    em {dia(g.dia)}
                    {g.direta ? ", direto no HQ" : ""}
                  </span>
                </p>
              </div>
              <div className="tabular-nums">
                {g.dias ? (
                  <>
                    <p>
                      {g.entraram < 0 ? "Saíram" : "Entraram"} <b>{num(Math.abs(g.entraram))}</b>{" "}
                      {Math.abs(g.entraram) === 1 ? "carro" : "carros"}
                      {porData} em {plural(g.dias, "dia", "dias")}
                      {g.previstos == null ? "" : `; o previsto era ${num(g.previstos)}`}
                    </p>
                    <p className="text-muted-foreground">
                      {usd(Math.round(g.dinheiro) || 0)}
                      {g.dinheiroPrevisto == null
                        ? ""
                        : ` contra ${usd(g.dinheiroPrevisto)} previstos`}
                    </p>
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    A contagem começa em {dia(addDays(g.dia, 1))}
                  </p>
                )}
                <p className="text-muted-foreground">
                  {num(agora)} de {frota} vendidos{porData}
                </p>
              </div>
              <div className="flex flex-col items-start gap-1 md:w-56">
                <span className={`rounded px-2 py-0.5 text-xs font-medium ${v.cor}`}>{v.txt}</span>
                <span className="text-xs text-muted-foreground">{proximoPasso(g, passou)}</span>
                {passou ? null : (
                  <VerNaFila cat={g.category} de={g.de} ate={g.ate} hoje={hoje} onAbrir={onAbrir} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {grupos.length > limite ? (
        <Button size="sm" variant="outline" onClick={() => setLimite((n) => n + PAGINA)}>
          Mostrar mais ({grupos.length - limite} restantes)
        </Button>
      ) : null}
    </Card>
  );
}

function VerNaFila({
  cat,
  de,
  ate,
  hoje,
  onAbrir,
}: {
  cat: string;
  de: string;
  ate: string;
  hoje: string;
  onAbrir: Abrir;
}) {
  return (
    <button
      type="button"
      aria-label={`Ver ${cat}, ${periodo(de, ate)}, na fila`}
      onClick={() => onAbrir(cat, { from: de < hoje ? hoje : de, to: ate })}
      className="text-xs font-medium text-link hover:underline"
    >
      Ver na fila →
    </button>
  );
}

function FicouParaTras({
  itens,
  hoje,
  onAbrir,
}: {
  itens: Deixada[];
  hoje: string;
  onAbrir: Abrir;
}) {
  const mal = itens.filter((x) => x.tipo === "vendeu-mal");
  // Primeiro onde ainda dá para agir, com mais carro livre.
  const parados = (x: Deixada) => x.carros * x.datas;
  const abertas = mal.filter((x) => x.ate >= hoje).sort((a, b) => parados(b) - parados(a));
  const passadas = mal.filter((x) => x.ate < hoje).sort((a, b) => parados(b) - parados(a));
  const lotou = itens.filter((x) => x.tipo === "lotou-barato").sort((a, b) => b.valor - a.valor);
  const perdido = lotou.reduce((n, x) => n + x.valor, 0);
  return (
    <Card className="space-y-4 p-4">
      <div>
        <h2 className="font-semibold">O que ficou para trás</h2>
        <p className="text-sm text-muted-foreground">
          Sugestões da fila que não foram aplicadas, {AVALIAR_APOS_DIAS} dias ou mais depois.
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Bloco
          titulo="A fila pediu para baixar e a data segue vendendo mal"
          vazio="Nenhuma data nesta situação."
          itens={[...abertas, ...passadas]}
          linha={(x) =>
            x.ate < hoje
              ? `Terminou com ${num(x.carros)} ${x.carros === 1 ? "carro parado" : "carros parados"}${x.datas > 1 ? " por dia" : ""}`
              : `${num(x.carros)} ${x.carros === 1 ? "carro livre" : "carros livres"}${x.datas > 1 ? " por dia" : ""}`
          }
          hoje={hoje}
          onAbrir={onAbrir}
        />
        <Bloco
          titulo={
            perdido >= 1
              ? `A fila pediu para subir e a data lotou barato: ${usd(perdido)} a menos`
              : "A fila pediu para subir e a data lotou barato"
          }
          vazio="Nenhuma data lotou no preço antigo depois de a fila pedir para subir."
          itens={lotou}
          linha={(x) => `Cerca de ${usd(x.valor)} a mais no preço sugerido`}
          hoje={hoje}
          onAbrir={null}
        />
      </div>
    </Card>
  );
}

const PRIMEIROS = 6;

function Bloco({
  titulo,
  vazio,
  itens,
  linha,
  hoje,
  onAbrir,
}: {
  titulo: string;
  vazio: string;
  itens: Deixada[];
  linha: (x: Deixada) => string;
  hoje: string;
  /** null: sem link (data lotada não tem o que decidir). */
  onAbrir: Abrir | null;
}) {
  const [todos, setTodos] = useState(false);
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium">{titulo}</h3>
      {itens.length ? (
        <ul className="divide-y divide-border">
          {(todos ? itens : itens.slice(0, PRIMEIROS)).map((x) => (
            <li
              key={`${x.category}|${x.de}`}
              className="flex items-baseline justify-between gap-3 py-2 text-sm"
            >
              <div>
                <p>
                  {x.category}, {periodo(x.de, x.ate)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {linha(x)}. Sugerido desde {dia(x.desde)}.
                </p>
              </div>
              {onAbrir && x.ate >= hoje ? (
                <VerNaFila cat={x.category} de={x.de} ate={x.ate} hoje={hoje} onAbrir={onAbrir} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-2 text-sm text-muted-foreground">{vazio}</p>
      )}
      {itens.length > PRIMEIROS ? (
        <Button size="sm" variant="ghost" aria-expanded={todos} onClick={() => setTodos((v) => !v)}>
          {todos ? "Mostrar menos" : `Mostrar mais ${itens.length - PRIMEIROS}`}
        </Button>
      ) : null}
    </div>
  );
}
