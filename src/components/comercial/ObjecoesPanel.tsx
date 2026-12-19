import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Check, ChevronDown, MessageSquareQuote, TriangleAlert, X } from "lucide-react";
import { Titulo } from "@/components/dashboard/painel";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { FRASE_CATEGORIA, NOME_CATEGORIA } from "@/lib/objecoes";
import { cn } from "@/lib/utils";

// crm_objecoes e objecoes_por_vendedor (sql-para-gravar/crm_objecoes.sql) ainda não estão em types.ts.
const supabase = typedClient as unknown as SupabaseClient;

type Objecao = {
  ticket_id: string;
  vendedor: string | null;
  canal: string | null;
  finalizado_em: string | null;
  categoria: string;
  fala_cliente: string | null;
  resposta_vendedor: string | null;
  contornou: string | null;
  resultado: string | null;
  sugestao: string | null;
};
type PorVendedor = {
  vendedor: string;
  atendimentos: number;
  com_objecao: number;
  nota: number | null;
  fechou: number;
  perdeu: number;
  sem_retorno: number;
};

const RESULTADO: Record<string, string> = {
  fechou: "Fechou",
  negociando: "Negociando",
  perdeu: "Perdeu",
  sem_retorno: "Sem retorno",
  outro: "Outro",
};
const nome = (v: string | null) => v ?? "Sem vendedor";
const primeiro = (v: string) => v.split(" ")[0] ?? v;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
/** "nao" e "sem_resposta" contam juntos: nos dois a objeção ficou de pé. */
const ficou = (o: Objecao) => o.contornou === "nao" || o.contornou === "sem_resposta";

function intervalo(from: string, to: string) {
  const ate = new Date(`${to}T00:00:00`);
  ate.setDate(ate.getDate() + 1);
  return { de: new Date(`${from}T00:00:00`).toISOString(), ate: ate.toISOString() };
}

async function fetchObjecoes(from: string, to: string): Promise<Objecao[]> {
  const { de, ate } = intervalo(from, to);
  const { data, error } = await supabase
    .from("crm_objecoes")
    .select(
      "ticket_id, vendedor, canal, finalizado_em, categoria, fala_cliente, resposta_vendedor, contornou, resultado, sugestao",
    )
    .gte("finalizado_em", de)
    .lt("finalizado_em", ate)
    .order("finalizado_em", { ascending: false })
    .limit(5000);
  if (error) throw error;
  return data as Objecao[];
}

async function fetchPorVendedor(from: string, to: string): Promise<PorVendedor[]> {
  const { data, error } = await supabase.rpc("objecoes_por_vendedor", intervalo(from, to));
  if (error) throw error;
  return (data as PorVendedor[]).map((r) => ({
    ...r,
    atendimentos: Number(r.atendimentos),
    com_objecao: Number(r.com_objecao),
    fechou: Number(r.fechou),
    perdeu: Number(r.perdeu),
    sem_retorno: Number(r.sem_retorno),
    nota: r.nota == null ? null : Number(r.nota),
  }));
}

type Linha = { id: string; n: number; sim: number; parcial: number; ficou: number; perdeu: number };

function agrupar(lista: Objecao[]): Linha[] {
  const m = new Map<string, Linha>();
  for (const o of lista) {
    const r = m.get(o.categoria) ?? {
      id: o.categoria,
      n: 0,
      sim: 0,
      parcial: 0,
      ficou: 0,
      perdeu: 0,
    };
    r.n++;
    if (o.contornou === "sim") r.sim++;
    else if (o.contornou === "parcial") r.parcial++;
    else if (ficou(o)) r.ficou++;
    if (o.resultado === "perdeu") r.perdeu++;
    m.set(o.categoria, r);
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
}

export function ObjecoesPanel({ from, to }: { from: string; to: string }) {
  const objecoes = useQuery({
    queryKey: ["comercial", "objecoes", from, to],
    queryFn: () => fetchObjecoes(from, to),
  });
  const vendedores = useQuery({
    queryKey: ["comercial", "objecoes-vendedor", from, to],
    queryFn: () => fetchPorVendedor(from, to),
  });
  const [filtro, setFiltro] = useState<string | null>(null);

  const lista = useMemo(
    () => (objecoes.data ?? []).filter((o) => !filtro || nome(o.vendedor) === filtro),
    [objecoes.data, filtro],
  );
  const linhas = useMemo(() => agrupar(lista), [lista]);

  if (objecoes.isLoading || vendedores.isLoading)
    return (
      <div role="status" aria-label="Carregando as objeções" className="space-y-10">
        <Skeleton className="h-64 rounded-3xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    );
  if (objecoes.error || vendedores.error)
    return (
      <p className="text-sm text-destructive">
        Não foi possível carregar as objeções. Atualize a página; se continuar, a análise das
        conversas pode estar parada.
      </p>
    );

  const placar = vendedores.data ?? [];
  if (!objecoes.data?.length && !placar.length)
    return (
      <section className="max-w-[65ch] space-y-2">
        <Titulo>Nenhum atendimento analisado neste período</Titulo>
        <p className="text-muted-foreground">
          As conversas entram quando o vendedor finaliza o atendimento no ClickMassa e são lidas a
          cada 3 horas. Escolha um período a partir de 17/12, quando a coleta começou.
        </p>
      </section>
    );

  return (
    <div className="space-y-14">
      <Placa linhas={linhas} lista={lista} placar={placar} filtro={filtro} />
      {filtro ? (
        <button
          type="button"
          onClick={() => setFiltro(null)}
          className="-mt-8 inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Só {primeiro(filtro)}
          <X aria-hidden className="size-3.5" />
          <span className="sr-only">: mostrar a equipe toda</span>
        </button>
      ) : null}
      <Ranking linhas={linhas} lista={lista} quem={filtro ? primeiro(filtro) : "a equipe"} />
      <Placar
        placar={placar}
        objecoes={objecoes.data ?? []}
        filtro={filtro}
        setFiltro={setFiltro}
      />
    </div>
  );
}

/** A abertura: a objeção que mais aparece e quanto a equipe consegue contornar, numa frase. */
function Placa({
  linhas,
  lista,
  placar,
  filtro,
}: {
  linhas: Linha[];
  lista: Objecao[];
  placar: PorVendedor[];
  filtro: string | null;
}) {
  const doRecorte = filtro ? placar.filter((p) => p.vendedor === filtro) : placar;
  const atendimentos = doRecorte.reduce((s, p) => s + p.atendimentos, 0);
  const comObjecao = doRecorte.reduce((s, p) => s + p.com_objecao, 0);
  const contornadas = lista.filter((o) => o.contornou === "sim").length;
  const semResposta = lista.filter((o) => o.contornou === "sem_resposta").length;
  const perdidas = new Set(
    lista.filter((o) => ficou(o) && o.resultado === "perdeu").map((o) => o.ticket_id),
  ).size;
  const topo = linhas[0];
  const bom = lista.length > 0 && contornadas / lista.length >= 0.6;
  const Icone = bom ? Check : TriangleAlert;
  return (
    <section aria-label="Resumo das objeções" className="placa">
      <div className="px-3 py-3 sm:px-6 sm:py-5">
        <h2 className="max-w-[26ch] text-balance text-3xl font-bold leading-tight sm:text-5xl">
          {topo
            ? `${FRASE_CATEGORIA[topo.id] ?? topo.id} é a objeção que mais aparece${filtro ? ` para ${primeiro(filtro)}` : ""}.`
            : "Nenhuma objeção nos atendimentos deste período."}
        </h2>
        {lista.length ? (
          <p className="mt-3 flex max-w-[70ch] items-center gap-2 text-base sm:text-lg">
            <Icone aria-hidden className="size-5 shrink-0" />
            {filtro ? primeiro(filtro) : "A equipe"} contornou {contornadas} de {lista.length}{" "}
            objeções ({pct(contornadas, lista.length)})
            {semResposta ? `; ${semResposta} ficaram sem resposta` : ""}.
          </p>
        ) : null}
        <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-4 border-t border-white/25 pt-4 sm:flex sm:flex-wrap">
          <Numero rotulo="Cotações analisadas" valor={atendimentos} />
          <Numero rotulo="Com objeção" valor={comObjecao} extra={pct(comObjecao, atendimentos)} />
          <Numero rotulo="Objeções" valor={lista.length} />
          <Numero rotulo="Perdidas com objeção de pé" valor={perdidas} />
        </dl>
      </div>
    </section>
  );
}

function Numero({ rotulo, valor, extra }: { rotulo: string; valor: number; extra?: string }) {
  return (
    <div>
      <dt className="text-sm font-medium">{rotulo}</dt>
      <dd className="text-2xl font-bold tabular-nums sm:text-3xl">
        {valor.toLocaleString("pt-BR")}
        {extra ? <span className="ml-2 text-base font-semibold">{extra}</span> : null}
      </dd>
    </div>
  );
}

const AJUDA_RANKING =
  "Cada objeção é uma dúvida ou resistência do cliente lida pela IA na conversa finalizada.\nVerde: o vendedor contornou. Amarelo: contornou em parte. Vermelho: a objeção ficou de pé (resposta fraca ou nenhuma).\nClique numa linha para ver o que os clientes disseram e a resposta sugerida.";

function Ranking({ linhas, lista, quem }: { linhas: Linha[]; lista: Objecao[]; quem: string }) {
  const [aberta, setAberta] = useState<string | null>(null);
  if (!linhas.length) return null;
  const max = linhas[0]!.n;
  return (
    <section>
      <Titulo ajuda={AJUDA_RANKING} nota="Da mais frequente para a menos frequente.">
        {`Onde ${quem} perde venda`}
      </Titulo>
      <div
        className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground"
        aria-hidden
      >
        <Legenda cor="bg-success">Contornou</Legenda>
        <Legenda cor="bg-warning">Em parte</Legenda>
        <Legenda cor="bg-destructive">Ficou de pé</Legenda>
      </div>
      <ul className="-mx-4 border-t border-border/60">
        {linhas.map((l) => {
          const expandida = aberta === l.id;
          return (
            <li key={l.id} className="border-b border-border/60">
              <button
                type="button"
                aria-expanded={expandida}
                onClick={() => setAberta(expandida ? null : l.id)}
                className={cn(
                  "grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-4 text-left transition-colors hover:bg-card focus-visible:outline-2 focus-visible:-outline-offset-2 md:grid-cols-[minmax(12rem,18rem)_1fr_9rem_1.5rem]",
                  expandida && "bg-card",
                )}
              >
                <span className="text-base font-semibold sm:text-lg">
                  {NOME_CATEGORIA[l.id] ?? l.id}
                </span>
                <span className="text-right text-sm tabular-nums text-muted-foreground md:hidden">
                  {l.n}
                </span>
                <span
                  role="img"
                  aria-label={`${l.n} vezes: ${l.sim} contornadas, ${l.parcial} em parte, ${l.ficou} ficaram de pé`}
                  className="col-span-2 flex h-3 overflow-hidden rounded-full bg-muted md:col-span-1"
                >
                  <span className="flex h-full" style={{ width: `${(l.n / max) * 100}%` }}>
                    <span className="bg-success" style={{ flexGrow: l.sim }} />
                    <span className="bg-warning" style={{ flexGrow: l.parcial }} />
                    <span className="bg-destructive" style={{ flexGrow: l.ficou }} />
                  </span>
                </span>
                <span className="hidden text-right text-sm tabular-nums md:block">
                  <span className="font-semibold text-foreground">{l.n}</span>
                  <span className="text-muted-foreground"> · {pct(l.sim, l.n)} contornadas</span>
                </span>
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "hidden size-4 text-muted-foreground transition-transform duration-200 md:block",
                    expandida && "rotate-180",
                  )}
                />
              </button>
              {expandida ? <Exemplos itens={lista.filter((o) => o.categoria === l.id)} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Legenda({ cor, children }: { cor: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-2.5 rounded-full", cor)} />
      {children}
    </span>
  );
}

const ROTULO_CONTORNOU: Record<string, { txt: string; cls: string; Icone: typeof Check }> = {
  sim: { txt: "Contornou", cls: "text-success", Icone: Check },
  parcial: { txt: "Em parte", cls: "text-warning", Icone: TriangleAlert },
  nao: { txt: "Não contornou", cls: "text-destructive", Icone: X },
  sem_resposta: { txt: "Sem resposta", cls: "text-destructive", Icone: X },
};

function Exemplos({ itens }: { itens: Objecao[] }) {
  const [todos, setTodos] = useState(false);
  // As que ficaram de pé primeiro: é onde está o aprendizado.
  const ordem = [...itens].sort((a, b) => Number(ficou(b)) - Number(ficou(a)));
  const vistos = todos ? ordem : ordem.slice(0, 6);
  return (
    <div className="bg-card px-4 pb-5">
      <ul className="space-y-5 border-t border-border/60 pt-4">
        {vistos.map((o, i) => {
          const c = o.contornou ? ROTULO_CONTORNOU[o.contornou] : undefined;
          return (
            <li key={`${o.ticket_id}-${i}`} className="grid gap-x-6 gap-y-2 md:grid-cols-[1fr_1fr]">
              <div className="min-w-0">
                <p className="flex gap-2 text-base">
                  <MessageSquareQuote
                    aria-hidden
                    className="mt-1 size-4 shrink-0 text-muted-foreground"
                  />
                  <span>“{o.fala_cliente}”</span>
                </p>
                <p className="mt-1 pl-6 text-sm text-muted-foreground">
                  {primeiro(nome(o.vendedor))}
                  {o.canal ? ` · ${o.canal}` : ""}
                  {o.finalizado_em
                    ? ` · ${new Date(o.finalizado_em).toLocaleDateString("pt-BR")}`
                    : ""}
                  {` · atendimento ${o.ticket_id}`}
                  {o.resultado ? ` · ${RESULTADO[o.resultado] ?? o.resultado}` : ""}
                </p>
              </div>
              <div className="min-w-0 space-y-1.5 pl-6 text-sm md:pl-0">
                {c ? (
                  <p className={cn("flex items-center gap-1 font-medium", c.cls)}>
                    <c.Icone aria-hidden className="size-3.5 shrink-0" />
                    {c.txt}
                  </p>
                ) : null}
                {o.resposta_vendedor ? (
                  <p className="text-muted-foreground">{o.resposta_vendedor}</p>
                ) : null}
                {o.sugestao ? (
                  <p>
                    <span className="font-medium">Melhor resposta: </span>
                    {o.sugestao}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {ordem.length > 6 ? (
        <button
          type="button"
          onClick={() => setTodos(!todos)}
          className="mt-4 text-sm font-medium underline underline-offset-4 hover:text-foreground"
        >
          {todos ? "Mostrar menos" : `Ver as ${ordem.length} conversas`}
        </button>
      ) : null}
    </div>
  );
}

const AJUDA_PLACAR =
  "Só atendimentos de cotação (quem queria alugar); suporte e reserva existente ficam de fora.\nContornou: das objeções que o cliente trouxe, quantas o vendedor respondeu bem.\nNota: média de 1 a 5 dada pela IA ao atendimento (rapidez, clareza, condução ao fechamento).\nTropeça em: a objeção que mais ficou de pé com esse vendedor.";

function Placar({
  placar,
  objecoes,
  filtro,
  setFiltro,
}: {
  placar: PorVendedor[];
  objecoes: Objecao[];
  filtro: string | null;
  setFiltro: (v: string | null) => void;
}) {
  const linhas = placar
    .map((p) => {
      const minhas = objecoes.filter((o) => nome(o.vendedor) === p.vendedor);
      const tropeco = agrupar(minhas.filter(ficou))[0];
      return {
        ...p,
        objecoes: minhas.length,
        contornadas: minhas.filter((o) => o.contornou === "sim").length,
        tropeco: tropeco ? (NOME_CATEGORIA[tropeco.id] ?? tropeco.id) : null,
      };
    })
    .sort((a, b) => b.atendimentos - a.atendimentos);
  if (!linhas.length) return null;
  return (
    <section>
      <Titulo ajuda={AJUDA_PLACAR} nota="Clique num vendedor para ver só as objeções dele.">
        Vendedores
      </Titulo>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full text-base md:min-w-[860px]">
          <thead className="text-sm text-muted-foreground">
            <tr className="border-b border-border">
              <th className="py-2 pl-4 text-left font-medium">Vendedor</th>
              <th className="px-3 py-2 text-right font-medium">Cotações</th>
              <th className="px-3 py-2 text-right font-medium">Com objeção</th>
              <th className="px-3 py-2 text-right font-medium">Contornou</th>
              <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Nota</th>
              <th className="hidden px-3 py-2 text-right font-medium md:table-cell">
                Fechou · Perdeu
              </th>
              <th className="hidden py-2 pl-3 pr-4 text-left font-medium lg:table-cell">
                Tropeça em
              </th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((r) => {
              const ativo = filtro === r.vendedor;
              const taxa = r.objecoes ? r.contornadas / r.objecoes : null;
              return (
                <tr
                  key={r.vendedor}
                  tabIndex={0}
                  aria-selected={ativo}
                  onClick={() => setFiltro(ativo ? null : r.vendedor)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setFiltro(ativo ? null : r.vendedor);
                    }
                  }}
                  className={cn(
                    "cursor-pointer border-b border-border/60 transition-colors hover:bg-card focus-visible:outline-2 focus-visible:-outline-offset-2",
                    ativo && "bg-card",
                  )}
                >
                  <td className="whitespace-nowrap py-4 pl-4 pr-2 font-semibold sm:text-lg">
                    {primeiro(r.vendedor)}
                  </td>
                  <td className="px-3 text-right tabular-nums">{r.atendimentos}</td>
                  <td className="px-3 text-right tabular-nums">
                    {r.com_objecao}
                    <span className="ml-1.5 text-sm text-muted-foreground">
                      {pct(r.com_objecao, r.atendimentos)}
                    </span>
                  </td>
                  <td
                    className={cn(
                      "px-3 text-right font-medium tabular-nums",
                      taxa == null
                        ? "text-muted-foreground"
                        : taxa >= 0.6
                          ? "text-success"
                          : taxa >= 0.4
                            ? "text-warning"
                            : "text-destructive",
                    )}
                  >
                    {taxa == null ? "—" : pct(r.contornadas, r.objecoes)}
                  </td>
                  <td className="hidden px-3 text-right tabular-nums sm:table-cell">
                    {r.nota == null ? "—" : r.nota.toLocaleString("pt-BR")}
                    <span className="text-sm text-muted-foreground">/5</span>
                  </td>
                  <td className="hidden px-3 text-right tabular-nums md:table-cell">
                    <span className={r.fechou ? "text-success" : undefined}>{r.fechou}</span>
                    <span className="text-muted-foreground"> · </span>
                    <span className={r.perdeu ? "text-destructive" : undefined}>{r.perdeu}</span>
                  </td>
                  <td className="hidden py-4 pl-3 pr-4 text-sm lg:table-cell">
                    {r.tropeco ?? <span className="text-muted-foreground">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
