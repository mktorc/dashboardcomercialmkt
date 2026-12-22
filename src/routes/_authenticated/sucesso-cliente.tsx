import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, HeartHandshake, Trophy } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { getMyAccess, guardPage } from "@/lib/roles";
import { NOME_ETAPA } from "@/lib/sucesso-cliente";
import { PesquisaComercial } from "@/components/sucesso-cliente/PesquisaComercial";
import {
  Ajuda,
  Busca,
  Card_,
  Chave,
  Estado,
  Numeros,
  Painel,
  Vazio,
  estadoDe,
  fmtDia,
  fmtHora,
} from "@/components/sucesso-cliente/ui";

// Tabelas da automação (sql-para-gravar/sucesso_cliente_automacao.sql) ainda não estão em types.ts.
const supabase = typedClient as unknown as SupabaseClient;

export const Route = createFileRoute("/_authenticated/sucesso-cliente")({
  head: () => ({
    meta: [
      { title: "Automação CS e Comercial | Orlando Rent Car Analytics" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { pagina?: "comercial" } =>
    s["pagina"] === "comercial" ? { pagina: "comercial" } : {},
  beforeLoad: () => guardPage("sucesso-cliente"),
  component: SucessoClientePage,
});

type Config = {
  ativo: boolean;
  modo_teste: boolean;
  teste_opportunity_ids: number[];
  ligado_em: string | null;
  previa_dias_antes: number;
  ganho_dias_apos_retorno: number;
  ultima_execucao: string | null;
  ultimo_resumo: Record<string, unknown> | null;
};
type Previa = {
  opportunity_id: string;
  nome: string | null;
  etapa_atual: number | null;
  etapa_alvo: number | null;
  status_alvo: string | null;
  entrega: string | null;
  retorno: string | null;
  entrega_raw: string | null;
  retorno_raw: string | null;
  situacao: string;
  motivo: string | null;
};
type Log = {
  id: number;
  opportunity_id: string;
  nome: string | null;
  de_etapa: number | null;
  para_etapa: number;
  para_status: string;
  modo: string;
  resultado: string;
  erro: string | null;
  criado_em: string;
};

async function carregar() {
  const [c, p, l, a] = await Promise.all([
    supabase.from("cs_automacao_config").select("*").eq("id", 1).single(),
    supabase
      .from("cs_automacao_previa")
      .select("*")
      .order("entrega", { ascending: true, nullsFirst: false }),
    supabase
      .from("cs_automacao_log")
      .select("*")
      .order("criado_em", { ascending: false })
      .limit(200),
    getMyAccess(),
  ]);
  if (c.error) throw c.error;
  if (p.error) throw p.error;
  if (l.error) throw l.error;
  return {
    config: c.data as Config,
    previa: (p.data ?? []) as Previa[],
    log: (l.data ?? []) as Log[],
    admin: !!a?.admin,
  };
}

const etapa = (n: number | null, status?: string | null) =>
  status === "won"
    ? "Ganho"
    : status === "encerrado"
      ? "Atendimento encerrado (pesquisa)"
      : status?.startsWith("msg_")
        ? `Mensagem ${status === "msg_nps5" ? "ORC Clube (nota 5)" : status.slice(4)}`
        : n == null
          ? "—"
          : (NOME_ETAPA[n] ?? `Etapa ${n}`);

const PENDENCIAS: Record<string, string> = {
  sem_data: "Sem data de entrega",
  ilegivel: "Data ilegível",
  suspeita: "Data suspeita",
  duplicado: "Contato com 2+ cards",
};

function SucessoClientePage() {
  const { pagina } = Route.useSearch();
  const navigate = Route.useNavigate();
  const acesso = useQuery({ queryKey: ["meu-acesso"], queryFn: getMyAccess });
  const admin = !!acesso.data?.admin;
  const opcoes = [
    { id: undefined, rotulo: "Sucesso do Cliente", icone: HeartHandshake },
    { id: "comercial" as const, rotulo: "Pesquisa do Comercial", icone: Trophy },
  ];

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        <nav className="flex flex-wrap items-center justify-between gap-3">
          <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
            <Link to="/app">
              <ArrowLeft className="mr-1 size-4" /> Módulos
            </Link>
          </Button>
          <div
            role="tablist"
            aria-label="Página"
            className="inline-flex rounded-lg border bg-muted/50 p-1"
          >
            {opcoes.map((o) => {
              const ativa = pagina === o.id;
              return (
                <button
                  key={o.rotulo}
                  role="tab"
                  aria-selected={ativa}
                  onClick={() => navigate({ search: o.id ? { pagina: o.id } : {}, replace: true })}
                  className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    ativa
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <o.icone className="size-4" />
                  {o.rotulo}
                </button>
              );
            })}
          </div>
        </nav>

        {pagina === "comercial" ? <PesquisaComercial admin={admin} /> : <SucessoCliente />}
      </main>
    </div>
  );
}

function SucessoCliente() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["sucesso-cliente"], queryFn: carregar, refetchInterval: 60_000 });
  const [busca, setBusca] = useState("");
  const d = q.data;
  const cfg = d?.config;

  const salvar = useMutation({
    mutationFn: async (patch: Partial<Config>) => {
      const { error } = await supabase.from("cs_automacao_config").update(patch).eq("id", 1);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Configuração salva. Vale a partir da próxima execução (de hora em hora).");
      void qc.invalidateQueries({ queryKey: ["sucesso-cliente"] });
    },
    onError: (e) => toast.error(`Não foi possível salvar: ${(e as Error).message}`),
  });

  const termo = busca.trim().toLowerCase();
  const filtra = (r: { nome: string | null; opportunity_id: string }) =>
    !termo || (r.nome ?? "").toLowerCase().includes(termo) || r.opportunity_id.includes(termo);
  // ~700 linhas: filtrar a cada render é barato.
  const previa = d?.previa ?? [];
  const mover = previa.filter((r) => r.situacao === "mover").filter(filtra);
  const pendencias = previa.filter((r) => r.situacao in PENDENCIAS).filter(filtra);
  const emDia = previa
    .filter((r) => r.situacao === "em_dia" || r.situacao === "antes_do_corte")
    .filter(filtra);
  const log = (d?.log ?? []).filter(filtra);
  const contar = (...s: string[]) =>
    d ? previa.filter((r) => s.includes(r.situacao)).length : undefined;
  const bloqueado = !d?.admin || salvar.isPending;

  return (
    <div className="space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Automação CS e Comercial</h1>
          <Ajuda>
            O painel lê a data e hora de entrega e de retorno do contato no ClickMassa e move o card
            do funil. As pesquisas saem pelos fluxos do próprio ClickMassa, ligados a cada etapa.
          </Ajuda>
          {cfg && <Estado {...estadoDe(cfg)} />}
        </div>
      </header>

      {q.isError && (
        <Card className="border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível carregar: {(q.error as Error).message}. Se as tabelas ainda não existem,
          rode <code>sql-para-gravar/sucesso_cliente_automacao.sql</code> no Supabase.
        </Card>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          <Numeros
            itens={[
              {
                rotulo: cfg?.ativo ? "A mover agora" : "Moveria agora",
                valor: contar("mover"),
                tom: "info",
              },
              {
                rotulo: "Pendências de data",
                valor: contar(...Object.keys(PENDENCIAS)),
                tom: "alerta",
              },
              { rotulo: "Em dia", valor: contar("em_dia", "antes_do_corte"), tom: "ok" },
              {
                rotulo: "Última execução",
                valor: fmtHora(cfg?.ultima_execucao ?? null),
                pequeno: true,
              },
            ]}
          />

          <Tabs defaultValue="mover" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <TabsList className="h-auto flex-wrap">
                <Aba valor="mover" rotulo="A mover" n={mover.length} />
                <Aba valor="pendencias" rotulo="Pendências" n={pendencias.length} alerta />
                <Aba valor="emdia" rotulo="Em dia" n={emDia.length} />
                <Aba valor="historico" rotulo="Histórico" n={log.length} />
              </TabsList>
              <Busca valor={busca} onChange={setBusca} />
            </div>

            <TabsContent value="mover" className="mt-0 space-y-3">
              <Nota>
                {cfg?.ativo && !cfg.modo_teste
                  ? "Serão movidos na próxima execução."
                  : "O que a automação faria se estivesse ligada hoje. Nada é movido."}
              </Nota>
              <TabelaPrevia linhas={mover} mostrarAlvo carregando={q.isLoading} />
            </TabsContent>
            <TabsContent value="pendencias" className="mt-0 space-y-3">
              <Nota>
                Cards que a automação não consegue mover. Preencha "data e hora de entrega" e "data
                e hora de retorno" no contato, no ClickMassa (ex.: 21/12 09:00). Em contato com mais
                de um card aberto no funil, feche o card antigo.
              </Nota>
              <TabelaPrevia linhas={pendencias} mostrarMotivo carregando={q.isLoading} />
            </TabsContent>
            <TabsContent value="emdia" className="mt-0">
              <TabelaPrevia linhas={emDia} mostrarMotivo carregando={q.isLoading} />
            </TabsContent>
            <TabsContent value="historico" className="mt-0">
              <Card className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>Card</TableHead>
                      <TableHead>Movimento</TableHead>
                      <TableHead>Resultado</TableHead>
                      <TableHead className="text-right">Quando</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {log.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell>
                          <Card_ nome={l.nome} id={l.opportunity_id} />
                        </TableCell>
                        <TableCell>
                          <span className="text-muted-foreground">{etapa(l.de_etapa)}</span>
                          <span className="mx-1.5 text-muted-foreground">→</span>
                          <span className="font-medium">{etapa(l.para_etapa, l.para_status)}</span>
                          {l.modo === "teste" && (
                            <span className="ml-2 text-xs text-muted-foreground">teste</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {l.resultado === "ok" ? (
                            <Badge variant="secondary">ok</Badge>
                          ) : (
                            <span className="text-sm text-destructive">{l.erro}</span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground">
                          {fmtHora(l.criado_em)}
                        </TableCell>
                      </TableRow>
                    ))}
                    {!log.length && <Vazio colunas={4} texto="Nenhum movimento ainda." />}
                  </TableBody>
                </Table>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        {cfg && (
          <aside className="space-y-4 lg:sticky lg:top-6">
            <Painel titulo="Automação">
              <Chave
                rotulo="Automação ligada"
                ajuda="Desligada, nada é movido: a tela só mostra o que seria feito."
                valor={cfg.ativo}
                desabilitado={bloqueado}
                onChange={(v) => salvar.mutate({ ativo: v })}
              />
              <Chave
                rotulo="Modo teste"
                ajuda={`Ligado, move de verdade só o(s) card(s) ${cfg.teste_opportunity_ids.join(", ")}.`}
                valor={cfg.modo_teste}
                desabilitado={bloqueado}
                onChange={(v) => salvar.mutate({ modo_teste: v })}
              />
              <div className="space-y-4 border-t pt-4 text-sm">
                <Numero
                  rotulo="Prévia: dias antes da entrega"
                  valor={cfg.previa_dias_antes}
                  min={1}
                  desabilitado={bloqueado}
                  onSalvar={(n) => salvar.mutate({ previa_dias_antes: n })}
                />
                <Numero
                  rotulo="Ganho: dias depois de Concluída"
                  valor={cfg.ganho_dias_apos_retorno}
                  min={2}
                  desabilitado={bloqueado}
                  onSalvar={(n) => salvar.mutate({ ganho_dias_apos_retorno: n })}
                />
                <div>
                  <p className="text-xs text-muted-foreground">
                    Só reservas com entrega a partir de
                  </p>
                  <p className="mt-0.5 font-medium">
                    {cfg.ligado_em ? fmtDia(cfg.ligado_em) : "o dia em que for ligada"}
                  </p>
                </div>
              </div>
              {!d?.admin && (
                <p className="text-xs text-muted-foreground">Só Admin muda a configuração.</p>
              )}
            </Painel>
            <Regra previa={cfg.previa_dias_antes} ganho={cfg.ganho_dias_apos_retorno} />
          </aside>
        )}
      </div>
    </div>
  );
}

function Aba({
  valor,
  rotulo,
  n,
  alerta,
}: {
  valor: string;
  rotulo: string;
  n: number;
  alerta?: boolean;
}) {
  return (
    <TabsTrigger value={valor} className="gap-2">
      {rotulo}
      <span
        className={`rounded-full px-1.5 text-xs tabular-nums ${
          alerta && n > 0
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
            : "bg-foreground/5 text-muted-foreground"
        }`}
      >
        {n}
      </span>
    </TabsTrigger>
  );
}

function Nota({ children }: { children: React.ReactNode }) {
  return <p className="max-w-[75ch] text-sm leading-relaxed text-muted-foreground">{children}</p>;
}

/** A régua de etapas, na ordem em que o card anda. */
function Regra({ previa, ganho }: { previa: number; ganho: number }) {
  const passos = [
    ["Prévia", `${previa} dias antes da chegada`],
    ["Chegada", "2 dias antes da chegada"],
    ["Andamento", "1 dia depois da chegada"],
    ["Saída", "48 h antes da devolução"],
    ["Concluída", "3 h depois da devolução"],
    ["Pesquisa", '1 dia depois, encerra com "Encerramento (Pesquisa) CS"'],
    ["Ganho", `${ganho} dias depois de Concluída`],
  ];
  return (
    <Painel titulo="Como o card anda">
      <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-border">
        {passos.map(([nome, quando]) => (
          <li key={nome} className="relative flex gap-3 text-sm">
            <span className="relative z-10 mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-background bg-muted-foreground/40 ring-1 ring-border" />
            <span>
              <span className="font-medium">{nome}</span>
              <span className="block text-xs text-muted-foreground">{quando}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="border-t pt-4 text-xs leading-relaxed text-muted-foreground">
        Chegada = data de entrega. Sem horário no campo, conta meio-dia. Move só das 9h às 19h de
        Orlando. Só avança, nunca volta, e pula direto para a etapa certa. Não mexe em Novas
        reservas nem em Cancelada.
      </p>
    </Painel>
  );
}

function TabelaPrevia({
  linhas,
  mostrarAlvo,
  mostrarMotivo,
  carregando,
}: {
  linhas: Previa[];
  mostrarAlvo?: boolean;
  mostrarMotivo?: boolean;
  carregando?: boolean;
}) {
  return (
    <Card className="overflow-x-auto">
      <Table>
        <TableHeader className="bg-muted/40">
          <TableRow>
            <TableHead>Card</TableHead>
            <TableHead>{mostrarAlvo ? "Etapa" : "Etapa atual"}</TableHead>
            <TableHead>Entrega</TableHead>
            <TableHead>Retorno</TableHead>
            {mostrarMotivo && <TableHead>Observação</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((r) => (
            <TableRow key={r.opportunity_id}>
              <TableCell>
                <Card_ nome={r.nome} id={r.opportunity_id} />
              </TableCell>
              <TableCell>
                {mostrarAlvo ? (
                  <>
                    <span className="text-muted-foreground">{etapa(r.etapa_atual)}</span>
                    <span className="mx-1.5 text-muted-foreground">→</span>
                    <span className="font-medium">{etapa(r.etapa_alvo, r.status_alvo)}</span>
                  </>
                ) : (
                  etapa(r.etapa_atual)
                )}
              </TableCell>
              <TableCell className="tabular-nums" title={r.entrega_raw ?? ""}>
                {r.entrega ? fmtDia(r.entrega) : (r.entrega_raw ?? "—")}
              </TableCell>
              <TableCell className="tabular-nums" title={r.retorno_raw ?? ""}>
                {r.retorno ? fmtDia(r.retorno) : (r.retorno_raw ?? "—")}
              </TableCell>
              {mostrarMotivo && (
                <TableCell className="text-sm text-muted-foreground">
                  {PENDENCIAS[r.situacao] && (
                    <Badge
                      variant="outline"
                      className="mr-2 border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                    >
                      {PENDENCIAS[r.situacao]}
                    </Badge>
                  )}
                  {r.situacao === "antes_do_corte"
                    ? "Reserva antiga: a equipe move à mão"
                    : r.motivo}
                </TableCell>
              )}
            </TableRow>
          ))}
          {!linhas.length && (
            <Vazio colunas={5} texto={carregando ? "Carregando…" : "Nada aqui."} />
          )}
        </TableBody>
      </Table>
    </Card>
  );
}

function Numero(p: {
  rotulo: string;
  valor: number;
  min: number;
  desabilitado: boolean;
  onSalvar: (n: number) => void;
}) {
  const [v, setV] = useState(String(p.valor));
  const n = Number(v);
  const mudou = Number.isInteger(n) && n >= p.min && n <= 60 && n !== p.valor;
  return (
    <div className="space-y-1">
      <Label className="text-xs font-normal text-muted-foreground">{p.rotulo}</Label>
      <div className="flex gap-2">
        <Input
          type="number"
          min={p.min}
          max={60}
          value={v}
          onChange={(e) => setV(e.target.value)}
          disabled={p.desabilitado}
          className="w-24"
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!mudou || p.desabilitado}
          onClick={() => p.onSalvar(n)}
        >
          Salvar
        </Button>
      </div>
    </div>
  );
}
