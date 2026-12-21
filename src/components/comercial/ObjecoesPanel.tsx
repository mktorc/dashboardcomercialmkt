import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  MessageSquareQuote,
  TriangleAlert,
  X,
} from "lucide-react";
import { Titulo } from "@/components/dashboard/painel";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { FRASE_CATEGORIA, NOME_CATEGORIA, periodoAnterior } from "@/lib/objecoes";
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
  /** Virou reserva no HQ (telefone do contato pareado com a reserva). */
  reservou?: boolean;
};
type Reserva = {
  ticket_id: string;
  vendedor: string;
  reservation_id: string | null;
  status: string | null;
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
const primeiro = (v: string) => (v === "Sem vendedor" ? v : (v.split(" ")[0] ?? v));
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

async function fetchReservas(from: string, to: string): Promise<Reserva[]> {
  const { data, error } = await supabase.rpc("objecoes_reservas", intervalo(from, to));
  if (error) throw error;
  return data as Reserva[];
}

type Linha = {
  id: string;
  n: number;
  sim: number;
  parcial: number;
  ficou: number;
  /** Cotações perdidas em que esta objeção não foi contornada por inteiro. */
  perdidas: number;
};

/** Perdida com a objeção de pé: o cliente não fechou e a resposta não resolveu (inclui "em parte"). */
const perdida = (o: Objecao) => o.resultado === "perdeu" && o.contornou !== "sim" && !o.reservou;
const tickets = (l: Objecao[]) => new Set(l.map((o) => o.ticket_id)).size;

function agrupar(lista: Objecao[]): Linha[] {
  const m = new Map<string, Linha & { perdidasIds: Set<string> }>();
  for (const o of lista) {
    const r = m.get(o.categoria) ?? {
      id: o.categoria,
      n: 0,
      sim: 0,
      parcial: 0,
      ficou: 0,
      perdidas: 0,
      perdidasIds: new Set<string>(),
    };
    r.n++;
    if (o.contornou === "sim") r.sim++;
    else if (o.contornou === "parcial") r.parcial++;
    else if (ficou(o)) r.ficou++;
    if (perdida(o)) r.perdidasIds.add(o.ticket_id);
    m.set(o.categoria, r);
  }
  // Ordem = venda perdida: é onde a resposta melhor vale dinheiro.
  return [...m.values()]
    .map(({ perdidasIds, ...r }) => ({ ...r, perdidas: perdidasIds.size }))
    .sort((a, b) => b.perdidas - a.perdidas || b.ficou - a.ficou || b.n - a.n);
}

const nomeCat = (id: string) => NOME_CATEGORIA[id] ?? id;

export function ObjecoesPanel({ from, to }: { from: string; to: string }) {
  const objecoes = useQuery({
    queryKey: ["comercial", "objecoes", from, to],
    queryFn: () => fetchObjecoes(from, to),
  });
  const vendedores = useQuery({
    queryKey: ["comercial", "objecoes-vendedor", from, to],
    queryFn: () => fetchPorVendedor(from, to),
  });
  // Cruzamento com o HQ e período anterior são extras: se falharem, a aba segue sem eles.
  const reservas = useQuery({
    queryKey: ["comercial", "objecoes-reservas", from, to],
    queryFn: () => fetchReservas(from, to),
  });
  const antes = periodoAnterior(from, to);
  const anteriores = useQuery({
    queryKey: ["comercial", "objecoes", antes.de, antes.ate],
    queryFn: () => fetchObjecoes(antes.de, antes.ate),
  });
  const [filtro, setFiltro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);

  const todas = useMemo(() => {
    const ids = new Set((reservas.data ?? []).map((r) => r.ticket_id));
    return (objecoes.data ?? []).map((o) => ({ ...o, reservou: ids.has(o.ticket_id) }));
  }, [objecoes.data, reservas.data]);
  const lista = useMemo(
    () => todas.filter((o) => !filtro || nome(o.vendedor) === filtro),
    [todas, filtro],
  );
  const linhas = useMemo(() => agrupar(lista), [lista]);
  const daEquipe = useMemo(() => agrupar(todas), [todas]);
  const prev = (anteriores.data ?? []).filter((o) => !filtro || nome(o.vendedor) === filtro);
  // Menos de 20 objeções antes: comparação vira ruído.
  const taxaAntes =
    prev.length >= 20
      ? { taxa: prev.filter((o) => o.contornou === "sim").length / prev.length, dias: antes.dias }
      : null;

  // Espera o HQ também: sem ele, perdidas e reservas mudam um segundo depois de aparecer.
  if (objecoes.isLoading || vendedores.isLoading || reservas.isLoading)
    return (
      <div role="status" aria-label="Carregando as objeções" className="space-y-10">
        <Skeleton className="h-72 rounded-3xl" />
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
          cada hora. Escolha um período a partir de 15/12, quando a coleta começou.
        </p>
      </section>
    );

  const abrir = (id: string) => {
    setAberta(id);
    requestAnimationFrame(() =>
      document
        .getElementById(`objecao-${id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  return (
    <div className="space-y-14">
      <Placa
        linhas={linhas}
        lista={lista}
        placar={placar}
        reservas={reservas.data ?? []}
        taxaAntes={taxaAntes}
        filtro={filtro}
        abrir={abrir}
      />
      <AvisoFrota linhas={linhas} />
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
      <Ranking
        linhas={linhas}
        lista={lista}
        quem={filtro ? primeiro(filtro) : "a equipe"}
        aberta={aberta}
        setAberta={setAberta}
      />
      <Placar
        placar={placar}
        objecoes={todas}
        reservas={reservas.data ?? []}
        filtro={filtro}
        setFiltro={setFiltro}
      />
      <Grade
        placar={placar}
        objecoes={todas}
        categorias={daEquipe.filter((l) => l.id !== "outro").slice(0, 6)}
        filtro={filtro}
        setFiltro={setFiltro}
      />
      <Treino placar={placar} objecoes={todas} />
      <Canais lista={lista} quem={filtro ? primeiro(filtro) : null} />
    </div>
  );
}

/** A abertura: a objeção que mais derruba venda, numa frase, e atalhos para as três maiores. */
function Placa({
  linhas,
  lista,
  placar,
  reservas,
  taxaAntes,
  filtro,
  abrir,
}: {
  linhas: Linha[];
  lista: Objecao[];
  placar: PorVendedor[];
  reservas: Reserva[];
  taxaAntes: { taxa: number; dias: number } | null;
  filtro: string | null;
  abrir: (id: string) => void;
}) {
  const doRecorte = filtro ? placar.filter((p) => p.vendedor === filtro) : placar;
  const atendimentos = doRecorte.reduce((s, p) => s + p.atendimentos, 0);
  const comObjecao = doRecorte.reduce((s, p) => s + p.com_objecao, 0);
  const contornadas = lista.filter((o) => o.contornou === "sim").length;
  const semResposta = lista.filter((o) => o.contornou === "sem_resposta").length;
  const perdidas = tickets(lista.filter(perdida));
  const negociando = tickets(lista.filter((o) => o.resultado === "negociando" && !o.reservou));
  const reservaram = reservas.filter((r) => !filtro || r.vendedor === filtro).length;
  const pp = taxaAntes && lista.length ? (contornadas / lista.length - taxaAntes.taxa) * 100 : null;
  const quem = filtro ? primeiro(filtro) : null;
  const pesadas = linhas.filter((l) => l.perdidas > 0).slice(0, 3);
  const topo = pesadas[0];
  const frequente = [...linhas].sort((a, b) => b.n - a.n)[0];
  const titulo = topo
    ? `${FRASE_CATEGORIA[topo.id] ?? nomeCat(topo.id)} pesou em ${topo.perdidas} das ${perdidas} cotações perdidas${quem ? ` de ${quem}` : ""}.`
    : frequente
      ? `${FRASE_CATEGORIA[frequente.id] ?? nomeCat(frequente.id)} é a objeção que mais aparece${quem ? ` para ${quem}` : ""}.`
      : "Nenhuma objeção nos atendimentos deste período.";
  const bom = lista.length > 0 && contornadas / lista.length >= 0.6;
  const Icone = bom ? Check : TriangleAlert;
  return (
    <section aria-label="Resumo das objeções" className="placa">
      <div className="grid gap-8 px-3 py-3 sm:px-6 sm:py-5 lg:grid-cols-[1fr_22rem] lg:gap-12">
        <div>
          <h2 className="max-w-[24ch] text-balance text-3xl font-bold leading-tight sm:text-5xl">
            {titulo}
          </h2>
          {lista.length ? (
            <p className="mt-4 flex max-w-[60ch] items-start gap-2 text-base sm:text-lg">
              <Icone aria-hidden className="mt-1 size-5 shrink-0" />
              <span>
                {quem ?? "A equipe"} contornou {contornadas} de {lista.length} objeções (
                {pct(contornadas, lista.length)})
                {semResposta ? `; ${semResposta} ficaram sem resposta` : ""}.
                {pp != null && taxaAntes
                  ? ` ${Math.abs(pp) < 0.5 ? "Igual aos" : `${pp > 0 ? "+" : "−"}${Math.abs(pp).toFixed(1).replace(".", ",")} p.p. contra os`} ${taxaAntes.dias} dias anteriores.`
                  : ""}
              </span>
            </p>
          ) : null}
        </div>
        {pesadas.length > 1 ? (
          <nav aria-label="Objeções que mais derrubam venda" className="self-end">
            <h3 className="px-3 pb-1 text-sm font-semibold opacity-90">Mais derrubam venda</h3>
            <ul>
              {pesadas.map((l) => (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => abrir(l.id)}
                    className="placa-linha flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-left"
                  >
                    <span className="min-w-0 flex-1 font-semibold">{nomeCat(l.id)}</span>
                    <span className="whitespace-nowrap text-sm tabular-nums opacity-90">
                      {l.perdidas} perdidas
                    </span>
                    <ArrowRight aria-hidden className="placa-seta size-4 shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </div>
      <dl className="mx-3 mb-3 grid grid-cols-2 gap-x-8 gap-y-4 border-t border-primary-foreground/25 pt-4 sm:mx-6 sm:mb-5 sm:flex sm:flex-wrap sm:gap-x-12">
        <Numero rotulo="Cotações analisadas" valor={atendimentos} />
        <Numero rotulo="Com objeção" valor={comObjecao} extra={pct(comObjecao, atendimentos)} />
        <Numero
          rotulo="Viraram reserva no HQ"
          valor={reservaram}
          extra={pct(reservaram, atendimentos)}
        />
        <Numero rotulo="Perdidas com objeção de pé" valor={perdidas} />
        <Numero rotulo="Ainda negociando" valor={negociando} />
      </dl>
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

/** Falta de carro não se resolve com treino de objeção: aponta para o Planejamento de frota. */
function AvisoFrota({ linhas }: { linhas: Linha[] }) {
  const carro = linhas.find((l) => l.id === "sem_disponibilidade");
  if (!carro?.perdidas) return null;
  return (
    <p className="-mt-6 flex max-w-[80ch] flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-base">
      <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />
      <span className="min-w-0 flex-[1_1_16rem]">
        {carro.perdidas} {carro.perdidas === 1 ? "cotação perdida" : "cotações perdidas"} porque não
        havia carro nas datas pedidas. Isso é frota, não atendimento.
      </span>
      <Link
        to="/planejamento-frota"
        className="whitespace-nowrap font-medium text-link underline underline-offset-4"
      >
        Abrir o Planejamento de frota
      </Link>
    </p>
  );
}

const AJUDA_RANKING =
  "Cada objeção é uma dúvida ou resistência do cliente lida pela IA na conversa finalizada.\nOrdem: quantas cotações foram perdidas com essa objeção de pé (não contornada ou só em parte).\nA barra mostra como as respostas terminaram: verde contornou, amarelo em parte, vermelho ficou de pé.\nAbra uma linha para ver uma resposta que funcionou e o que os clientes disseram.\nCotação que virou reserva no HQ não conta como perdida, mesmo que a IA tenha lido “perdeu”.\nCotações ainda em negociação podem virar perda ou venda: os números mudam com o tempo.";

const VISIVEIS = 6;

function Ranking({
  linhas,
  lista,
  quem,
  aberta,
  setAberta,
}: {
  linhas: Linha[];
  lista: Objecao[];
  quem: string;
  aberta: string | null;
  setAberta: (v: string | null) => void;
}) {
  const [todas, setTodas] = useState(false);
  if (!linhas.length) return null;
  const abertaEscondida = linhas.findIndex((l) => l.id === aberta) >= VISIVEIS;
  const vistas = todas || abertaEscondida ? linhas : linhas.slice(0, VISIVEIS);
  return (
    <section>
      <Titulo ajuda={AJUDA_RANKING}>{`Onde ${quem} perde venda`}</Titulo>
      <div
        className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground"
        aria-hidden
      >
        <Legenda cor="bg-success">Contornou</Legenda>
        <Legenda cor="bg-warning">Em parte</Legenda>
        <Legenda cor="bg-destructive">Ficou de pé</Legenda>
      </div>
      <ul className="-mx-4 border-t border-border/60">
        {vistas.map((l) => {
          const expandida = aberta === l.id;
          return (
            <li key={l.id} id={`objecao-${l.id}`} className="scroll-mt-6 border-b border-border/60">
              <button
                type="button"
                aria-expanded={expandida}
                onClick={() => setAberta(expandida ? null : l.id)}
                className={cn(
                  "grid w-full grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 px-4 py-4 text-left transition-colors hover:bg-card focus-visible:outline-2 focus-visible:-outline-offset-2 md:grid-cols-[minmax(12rem,17rem)_1fr_7rem_6.5rem_1.25rem]",
                  expandida && "bg-card",
                )}
              >
                <span className="min-w-0">
                  <span className="block text-base font-semibold sm:text-lg">{nomeCat(l.id)}</span>
                  <span className="block text-sm tabular-nums text-muted-foreground">
                    {l.n} {l.n === 1 ? "vez" : "vezes"}
                  </span>
                </span>
                <span className="text-right md:order-last md:hidden">
                  <Perdidas n={l.perdidas} />
                </span>
                <span
                  role="img"
                  aria-label={`${l.n} vezes: ${l.sim} contornadas, ${l.parcial} em parte, ${l.ficou} ficaram de pé`}
                  className="col-span-2 flex h-2.5 gap-0.5 md:col-span-1"
                >
                  {l.sim ? (
                    <span className="rounded-full bg-success" style={{ flexGrow: l.sim }} />
                  ) : null}
                  {l.parcial ? (
                    <span className="rounded-full bg-warning" style={{ flexGrow: l.parcial }} />
                  ) : null}
                  {l.ficou ? (
                    <span className="rounded-full bg-destructive" style={{ flexGrow: l.ficou }} />
                  ) : null}
                </span>
                <span className="hidden text-right text-sm tabular-nums md:block">
                  <span className="font-semibold text-foreground">{pct(l.sim, l.n)}</span>
                  <span className="text-muted-foreground"> contornadas</span>
                </span>
                <span className="hidden text-right md:block">
                  <Perdidas n={l.perdidas} />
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
      {linhas.length > VISIVEIS && !abertaEscondida ? (
        <button
          type="button"
          onClick={() => setTodas(!todas)}
          className="mt-4 text-sm font-medium text-link underline underline-offset-4"
        >
          {todas ? "Mostrar só as principais" : `Mostrar as outras ${linhas.length - VISIVEIS}`}
        </button>
      ) : null}
    </section>
  );
}

function Perdidas({ n }: { n: number }) {
  return n ? (
    <span className="whitespace-nowrap text-sm tabular-nums">
      <span className="font-semibold text-destructive">{n}</span>
      <span className="text-muted-foreground"> {n === 1 ? "perdida" : "perdidas"}</span>
    </span>
  ) : (
    <span className="text-sm text-muted-foreground">nenhuma perdida</span>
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

const quando = (o: Objecao) =>
  [
    primeiro(nome(o.vendedor)),
    o.canal,
    o.finalizado_em ? new Date(o.finalizado_em).toLocaleDateString("pt-BR") : null,
    `atendimento ${o.ticket_id}`,
    o.reservou ? "Reservou no HQ" : o.resultado ? (RESULTADO[o.resultado] ?? o.resultado) : null,
  ]
    .filter(Boolean)
    .join(", ");

/** A resposta de um colega que contornou; se possível, uma que terminou em venda. */
function modelo(itens: Objecao[]) {
  const boas = itens.filter((o) => o.contornou === "sim" && o.fala_cliente && o.resposta_vendedor);
  return boas.find((o) => o.reservou) ?? boas.find((o) => o.resultado === "fechou") ?? boas[0];
}

function Exemplos({ itens }: { itens: Objecao[] }) {
  const [todos, setTodos] = useState(false);
  const exemplo = modelo(itens);
  // As que ficaram de pé primeiro: é onde está o aprendizado.
  const peso = (o: Objecao) => (ficou(o) ? 2 : o.contornou === "parcial" ? 1 : 0);
  const ordem = itens.filter((o) => o !== exemplo).sort((a, b) => peso(b) - peso(a));
  const vistos = todos ? ordem : ordem.slice(0, 5);
  return (
    <div className="bg-card px-4 pb-6">
      {exemplo ? (
        <figure className="mb-6 rounded-lg border border-success/40 bg-success/10 p-4 sm:p-5">
          <figcaption className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-success">
            <Check aria-hidden className="size-4 shrink-0" />
            Resposta que funcionou
            {exemplo.reservou
              ? " e virou reserva no HQ"
              : exemplo.resultado === "fechou"
                ? " e fechou a venda"
                : ""}
          </figcaption>
          <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
            <blockquote className="text-base">
              <span className="block text-sm text-muted-foreground">O cliente disse</span>“
              {exemplo.fala_cliente}”
            </blockquote>
            <p className="text-base">
              <span className="block text-sm text-muted-foreground">
                {primeiro(nome(exemplo.vendedor))} respondeu
              </span>
              {exemplo.resposta_vendedor}
            </p>
          </div>
        </figure>
      ) : null}
      {vistos.length ? (
        <>
          <h3 className="mb-1 text-sm font-semibold text-muted-foreground">
            O que os clientes disseram
          </h3>
          <ul className="divide-y divide-border/60">
            {vistos.map((o, i) => {
              const c = o.contornou ? ROTULO_CONTORNOU[o.contornou] : undefined;
              return (
                <li
                  key={`${o.ticket_id}-${i}`}
                  className="grid gap-x-8 gap-y-2 py-4 md:grid-cols-2"
                >
                  <div className="min-w-0">
                    <p className="flex gap-2 text-base">
                      <MessageSquareQuote
                        aria-hidden
                        className="mt-1 size-4 shrink-0 text-muted-foreground"
                      />
                      <span>“{o.fala_cliente}”</span>
                    </p>
                    <p className="mt-1 pl-6 text-sm text-muted-foreground">{quando(o)}</p>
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
                    {o.sugestao && o.contornou !== "sim" ? (
                      <>
                        <p>
                          <span className="font-semibold">Melhor resposta: </span>
                          {o.sugestao}
                        </p>
                        <CopiarParaVendedor o={o} />
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      {ordem.length > 5 ? (
        <button
          type="button"
          onClick={() => setTodos(!todos)}
          className="mt-2 text-sm font-medium text-link underline underline-offset-4"
        >
          {todos ? "Mostrar menos" : `Ver as ${ordem.length} conversas`}
        </button>
      ) : null}
    </div>
  );
}

/** Orientação pronta para o gerente mandar ao vendedor (a resposta gravada é um resumo da IA, não a mensagem). */
function CopiarParaVendedor({ o }: { o: Objecao }) {
  const [feito, setFeito] = useState(false);
  const texto = [
    `Atendimento ${o.ticket_id}: ${nomeCat(o.categoria)}`,
    `Cliente: "${o.fala_cliente ?? ""}"`,
    o.resposta_vendedor ? `O que foi respondido: ${o.resposta_vendedor}` : null,
    `Melhor resposta: ${o.sugestao ?? ""}`,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <button
      type="button"
      onClick={() =>
        void navigator.clipboard.writeText(texto).then(() => {
          setFeito(true);
          setTimeout(() => setFeito(false), 2000);
        })
      }
      className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-link underline-offset-4 hover:underline focus-visible:outline-2"
    >
      {feito ? (
        <Check aria-hidden className="size-3.5" />
      ) : (
        <Copy aria-hidden className="size-3.5" />
      )}
      <span aria-live="polite">{feito ? "Copiado" : "Copiar para o vendedor"}</span>
    </button>
  );
}

const AJUDA_PLACAR =
  "Só atendimentos de cotação (quem queria alugar); suporte e reserva existente ficam de fora.\nContornou: das objeções que o cliente trouxe, quantas o vendedor respondeu bem. Seta: 10 pontos ou mais acima ou abaixo da equipe (linha Equipe, no fim).\nNota: a IA lê cada conversa de cotação e dá de 1 a 5 ao vendedor (rapidez, clareza, se respondeu as dúvidas, se conduziu ao fechamento); aqui é a média.\nReservou no HQ: cotações cujo telefone aparece numa reserva do HQ criada de 7 dias antes a 21 dias depois do atendimento. É o dado real de venda.\nPerdeu: conversas em que a IA leu que o cliente desistiu ou foi para outra locadora.\nClique num vendedor para ver só as objeções dele.";

/** Contra a taxa da equipe, em pontos: as cores fixas pintavam todo mundo de vermelho. */
function tom(taxa: number, equipe: number, pontos = 10) {
  const d = (taxa - equipe) * 100;
  return d >= pontos ? "acima" : d <= -pontos ? "abaixo" : null;
}

function Placar({
  placar,
  objecoes,
  reservas,
  filtro,
  setFiltro,
}: {
  placar: PorVendedor[];
  objecoes: Objecao[];
  reservas: Reserva[];
  filtro: string | null;
  setFiltro: (v: string | null) => void;
}) {
  const equipe = objecoes.length
    ? objecoes.filter((o) => o.contornou === "sim").length / objecoes.length
    : 0;
  const linhas = placar
    .map((p) => {
      const minhas = objecoes.filter((o) => nome(o.vendedor) === p.vendedor);
      return {
        ...p,
        objecoes: minhas.length,
        contornadas: minhas.filter((o) => o.contornou === "sim").length,
        reservou: reservas.filter((x) => x.vendedor === p.vendedor).length,
      };
    })
    .sort((a, b) => b.atendimentos - a.atendimentos);
  if (!linhas.length) return null;
  return (
    <section>
      <Titulo ajuda={AJUDA_PLACAR}>Vendedores</Titulo>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full text-base md:min-w-[760px]">
          <thead className="text-sm text-muted-foreground">
            <tr className="border-b border-border">
              <th className="py-2 pl-4 text-left font-medium">Vendedor</th>
              <th className="px-3 py-2 text-right font-medium">Cotações</th>
              <th className="px-3 py-2 text-right font-medium">Com objeção</th>
              <th className="px-3 py-2 text-right font-medium">Contornou</th>
              <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Nota</th>
              <th className="px-3 py-2 text-right font-medium">Reservou no HQ</th>
              <th className="hidden py-2 pl-3 pr-4 text-right font-medium md:table-cell">Perdeu</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((r) => {
              const ativo = filtro === r.vendedor;
              const t = r.objecoes >= MINIMO ? tom(r.contornadas / r.objecoes, equipe) : null;
              const Seta = t === "acima" ? ArrowUp : ArrowDown;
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
                      t === "acima" && "text-success",
                      t === "abaixo" && "text-destructive",
                    )}
                  >
                    <span className="inline-flex items-center gap-1">
                      {t ? (
                        <Seta aria-label={`${t} da equipe`} className="size-3.5 shrink-0" />
                      ) : null}
                      {r.objecoes ? pct(r.contornadas, r.objecoes) : "—"}
                    </span>
                  </td>
                  <td className="hidden px-3 text-right tabular-nums sm:table-cell">
                    {r.nota == null ? "—" : r.nota.toLocaleString("pt-BR")}
                    <span className="text-sm text-muted-foreground">/5</span>
                  </td>
                  <td className="px-3 text-right tabular-nums">
                    {r.reservou}
                    <span className="ml-1.5 text-sm text-muted-foreground">
                      {pct(r.reservou, r.atendimentos)}
                    </span>
                  </td>
                  <td className="hidden py-4 pl-3 pr-4 text-right tabular-nums md:table-cell">
                    <span className={r.perdeu ? "text-destructive" : undefined}>{r.perdeu}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="text-muted-foreground">
            <tr>
              <th scope="row" className="py-3 pl-4 text-left font-medium">
                Equipe
              </th>
              <td className="px-3 text-right tabular-nums">
                {linhas.reduce((s, r) => s + r.atendimentos, 0)}
              </td>
              <td className="px-3 text-right tabular-nums">
                {linhas.reduce((s, r) => s + r.com_objecao, 0)}
              </td>
              <td className="px-3 text-right font-medium tabular-nums">{pct(equipe, 1)}</td>
              <td className="hidden sm:table-cell" />
              <td className="px-3 text-right tabular-nums">
                {linhas.reduce((s, r) => s + r.reservou, 0)}
              </td>
              <td className="hidden pl-3 pr-4 text-right tabular-nums md:table-cell">
                {linhas.reduce((s, r) => s + r.perdeu, 0)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

const AJUDA_GRADE =
  "Cada célula: quantas objeções daquele tipo o vendedor contornou, do total que recebeu.\nVermelho: 15 pontos ou mais abaixo da equipe naquela objeção. Verde: 15 ou mais acima.\nCom menos de 3 casos a célula fica sem cor: é pouco para julgar.\nColunas: as seis objeções que mais derrubam venda no período.";

const MINIMO = 3;

/** Vendedor × objeção: mostra em que cada um precisa de treino, comparado à equipe. */
function Grade({
  placar,
  objecoes,
  categorias,
  filtro,
  setFiltro,
}: {
  placar: PorVendedor[];
  objecoes: Objecao[];
  categorias: Linha[];
  filtro: string | null;
  setFiltro: (v: string | null) => void;
}) {
  const vendedores = [...placar].sort((a, b) => b.atendimentos - a.atendimentos);
  if (categorias.length < 2 || !vendedores.length) return null;
  const celula = new Map<string, { n: number; sim: number }>();
  for (const o of objecoes) {
    const k = `${nome(o.vendedor)}|${o.categoria}`;
    const c = celula.get(k) ?? { n: 0, sim: 0 };
    c.n++;
    if (o.contornou === "sim") c.sim++;
    celula.set(k, c);
  }
  return (
    <section>
      <Titulo ajuda={AJUDA_GRADE}>Quem tropeça em quê</Titulo>
      <div
        className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground"
        aria-hidden
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-destructive/35" />
          Abaixo da equipe
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-success/30" />
          Acima da equipe
        </span>
      </div>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full min-w-[720px] border-separate border-spacing-0.5 text-sm">
          <thead>
            <tr>
              <th className="py-2 pl-4 text-left font-medium text-muted-foreground">Vendedor</th>
              {categorias.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  className="w-[13%] px-2 py-2 text-center align-bottom font-medium leading-tight text-muted-foreground"
                >
                  {nomeCat(c.id)}
                  <span className="block text-xs font-normal">equipe {pct(c.sim, c.n)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {vendedores.map((v) => {
              const ativo = filtro === v.vendedor;
              return (
                <tr key={v.vendedor}>
                  <th scope="row" className="py-0 pl-2 pr-3 text-left">
                    <button
                      type="button"
                      aria-pressed={ativo}
                      onClick={() => setFiltro(ativo ? null : v.vendedor)}
                      className={cn(
                        "w-full rounded-md px-2 py-2.5 text-left text-base font-semibold transition-colors hover:bg-card focus-visible:outline-2",
                        ativo && "bg-card",
                      )}
                    >
                      {primeiro(v.vendedor)}
                    </button>
                  </th>
                  {categorias.map((c) => {
                    const x = celula.get(`${v.vendedor}|${c.id}`);
                    if (!x)
                      return (
                        <td key={c.id} className="text-center text-muted-foreground">
                          <span className="sr-only">nenhuma</span>
                          <span aria-hidden>·</span>
                        </td>
                      );
                    const t = x.n >= MINIMO ? tom(x.sim / x.n, c.n ? c.sim / c.n : 0, 15) : null;
                    const descricao = `${primeiro(v.vendedor)} contornou ${x.sim} de ${x.n} objeções de ${nomeCat(c.id).toLowerCase()} (${pct(x.sim, x.n)}); a equipe, ${pct(c.sim, c.n)}.`;
                    return (
                      <td
                        key={c.id}
                        title={descricao}
                        className={cn(
                          "rounded-md px-2 py-2.5 text-center tabular-nums",
                          t === "abaixo"
                            ? "bg-destructive/35"
                            : t === "acima"
                              ? "bg-success/30"
                              : x.n < MINIMO
                                ? "text-muted-foreground"
                                : "bg-muted/50",
                        )}
                      >
                        <span className="sr-only">{descricao}</span>
                        <span aria-hidden>
                          <span className="font-semibold">{x.sim}</span>
                          <span className={x.n < MINIMO ? undefined : "text-foreground/70"}>
                            {" "}
                            de {x.n}
                          </span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const AJUDA_CANAIS =
  "Canal: o número de WhatsApp em que o cliente chegou (campanha do Meta, Google, Hispana etc.).\nPerdidas: cotações perdidas com a objeção de pé. Reservou no HQ: cotações com objeção que viraram reserva.";

/** Objeções por canal de entrada: mostra se uma campanha traz cliente mais difícil. */
function Canais({ lista, quem }: { lista: Objecao[]; quem: string | null }) {
  const m = new Map<string, Objecao[]>();
  for (const o of lista) {
    const k = o.canal ?? "Sem canal";
    m.set(k, [...(m.get(k) ?? []), o]);
  }
  const linhas = [...m.entries()]
    .map(([canal, os]) => ({
      canal,
      n: os.length,
      sim: os.filter((o) => o.contornou === "sim").length,
      perdidas: tickets(os.filter(perdida)),
      reservou: tickets(os.filter((o) => o.reservou)),
      topo: agrupar(os)[0]?.id,
    }))
    .sort((a, b) => b.n - a.n);
  if (linhas.length < 2) return null;
  return (
    <section>
      <Titulo ajuda={AJUDA_CANAIS}>{quem ? `Canais de ${quem}` : "Por canal"}</Titulo>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full text-base md:min-w-[760px]">
          <thead className="text-sm text-muted-foreground">
            <tr className="border-b border-border">
              <th className="py-2 pl-4 text-left font-medium">Canal</th>
              <th className="px-3 py-2 text-right font-medium">Objeções</th>
              <th className="px-3 py-2 text-right font-medium">Contornadas</th>
              <th className="px-3 py-2 text-right font-medium">Perdidas</th>
              <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                Reservou no HQ
              </th>
              <th className="hidden py-2 pl-3 pr-4 text-left font-medium lg:table-cell">
                Mais derruba venda
              </th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.canal} className="border-b border-border/60">
                <td className="py-4 pl-4 pr-2 font-semibold">{l.canal}</td>
                <td className="px-3 text-right tabular-nums">{l.n}</td>
                <td className="px-3 text-right tabular-nums">{pct(l.sim, l.n)}</td>
                <td className="px-3 text-right tabular-nums">
                  <span className={l.perdidas ? "text-destructive" : undefined}>{l.perdidas}</span>
                </td>
                <td className="hidden px-3 text-right tabular-nums sm:table-cell">{l.reservou}</td>
                <td className="hidden py-4 pl-3 pr-4 text-sm lg:table-cell">
                  {l.topo ? nomeCat(l.topo) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const AJUDA_TREINO =
  "Para cada vendedor, as objeções em que ele contorna 15 pontos ou mais acima (forte) ou abaixo (treinar) da equipe, com pelo menos 3 casos.\nÉ o plano de treino individual: use o roteiro da objeção e as respostas que funcionaram (aba acima) com quem precisa.";

/** Placar de especialidade: onde cada vendedor é forte e onde precisa de treino, contra a equipe. */
function Treino({ placar, objecoes }: { placar: PorVendedor[]; objecoes: Objecao[] }) {
  const equipe = new Map(agrupar(objecoes).map((l) => [l.id, l.n ? l.sim / l.n : 0]));
  const linhas = [...placar]
    .sort((a, b) => b.atendimentos - a.atendimentos)
    .map((v) => {
      const minhas = agrupar(objecoes.filter((o) => nome(o.vendedor) === v.vendedor)).filter(
        (l) => l.n >= MINIMO && l.id !== "outro",
      );
      const gap = (l: Linha) => l.sim / l.n - (equipe.get(l.id) ?? 0);
      const fmt = (l: Linha) => `${nomeCat(l.id)} (${l.sim} de ${l.n})`;
      return {
        vendedor: v.vendedor,
        forte: minhas
          .filter((l) => gap(l) >= 0.15)
          .sort((a, b) => gap(b) - gap(a))
          .map(fmt),
        treinar: minhas
          .filter((l) => gap(l) <= -0.15)
          .sort((a, b) => gap(a) - gap(b))
          .map(fmt),
      };
    })
    .filter((l) => l.forte.length || l.treinar.length);
  if (!linhas.length) return null;
  return (
    <section>
      <Titulo ajuda={AJUDA_TREINO}>Plano de treino</Titulo>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full text-base md:min-w-[760px]">
          <thead className="text-sm text-muted-foreground">
            <tr className="border-b border-border">
              <th className="py-2 pl-4 text-left font-medium">Vendedor</th>
              <th className="px-3 py-2 text-left font-medium">Treinar</th>
              <th className="py-2 pl-3 pr-4 text-left font-medium">Forte em</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.vendedor} className="border-b border-border/60 align-top">
                <td className="whitespace-nowrap py-4 pl-4 pr-2 font-semibold">
                  {primeiro(l.vendedor)}
                </td>
                <td className="px-3 py-4 text-sm">
                  {l.treinar.length ? (
                    <span className="inline-flex items-start gap-1.5 text-destructive">
                      <ArrowDown aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                      <span className="text-foreground">{l.treinar.join("; ")}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="py-4 pl-3 pr-4 text-sm">
                  {l.forte.length ? (
                    <span className="inline-flex items-start gap-1.5 text-success">
                      <ArrowUp aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                      <span className="text-foreground">{l.forte.join("; ")}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
