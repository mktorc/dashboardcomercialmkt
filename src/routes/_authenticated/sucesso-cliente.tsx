import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Inbox,
  MoveRight,
  Search,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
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

// Tabelas da automação (sql-para-gravar/sucesso_cliente_automacao.sql) ainda não estão em types.ts.
const supabase = typedClient as unknown as SupabaseClient;

export const Route = createFileRoute("/_authenticated/sucesso-cliente")({
  head: () => ({
    meta: [
      { title: "Sucesso do Cliente | Orlando Rent Car Analytics" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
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

const fmtDia = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
const fmtHora = (d: string | null) =>
  d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
const etapa = (n: number | null, status?: string | null) =>
  status === "won"
    ? "Ganho"
    : status === "encerrado"
      ? "Atendimento encerrado (pesquisa)"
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
  const contar = (s: string) => (d?.previa ?? []).filter((r) => r.situacao === s).length;

  const estado = !cfg
    ? "—"
    : !cfg.ativo
      ? "Desligada (só simula)"
      : cfg.modo_teste
        ? `Modo teste (move só ${cfg.teste_opportunity_ids.join(", ")})`
        : "Ligada";

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <Button asChild variant="outline" size="sm">
          <Link to="/app">
            <ArrowLeft className="mr-1 size-4" /> Voltar aos Módulos
          </Link>
        </Button>
        <header className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Sucesso do Cliente
            </h1>
            {cfg && (
              <Badge
                variant={cfg.ativo && !cfg.modo_teste ? "default" : "secondary"}
                className="gap-1.5 rounded-full px-3"
              >
                <span
                  className={`size-1.5 rounded-full ${cfg.ativo ? "bg-emerald-400" : "bg-muted-foreground"}`}
                />
                {estado}
              </Badge>
            )}
          </div>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            O painel lê a data e hora de entrega e de retorno do contato no ClickMassa e move o card
            do funil. As pesquisas saem pelos fluxos do próprio ClickMassa, ligados a cada etapa.
          </p>
        </header>

        {q.isError && (
          <Card className="border-destructive/40 p-4 text-sm text-destructive">
            Não foi possível carregar: {(q.error as Error).message}. Se as tabelas ainda não
            existem, rode <code>sql-para-gravar/sucesso_cliente_automacao.sql</code> no Supabase.
          </Card>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi
            icone={<MoveRight className="size-4" />}
            rotulo="Moveria / moverá agora"
            valor={d ? contar("mover") : undefined}
            tom="info"
          />
          <Kpi
            icone={<TriangleAlert className="size-4" />}
            rotulo="Pendências de data"
            valor={d ? Object.keys(PENDENCIAS).reduce((n, s) => n + contar(s), 0) : undefined}
            tom="alerta"
          />
          <Kpi
            icone={<CheckCircle2 className="size-4" />}
            rotulo="Em dia"
            valor={d ? contar("em_dia") + contar("antes_do_corte") : undefined}
            tom="ok"
          />
          <Kpi
            icone={<Clock className="size-4" />}
            rotulo="Última execução"
            valor={fmtHora(cfg?.ultima_execucao ?? null)}
            pequeno
          />
        </div>

        {cfg && (
          <Card className="space-y-5 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Zap className="size-4 text-muted-foreground" /> Automação
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Chave
                rotulo="Automação ligada"
                ajuda="Desligada, nada é movido: a tela só mostra o que seria feito."
                valor={cfg.ativo}
                desabilitado={!d?.admin || salvar.isPending}
                onChange={(v) => salvar.mutate({ ativo: v })}
              />
              <Chave
                rotulo="Modo teste"
                ajuda={`Ligado, move de verdade só o(s) card(s) ${cfg.teste_opportunity_ids.join(", ")}.`}
                valor={cfg.modo_teste}
                desabilitado={!d?.admin || salvar.isPending}
                onChange={(v) => salvar.mutate({ modo_teste: v })}
              />
            </div>
            <div className="grid gap-4 border-t pt-5 text-sm sm:grid-cols-3">
              <Numero
                rotulo="Prévia: dias antes da entrega"
                valor={cfg.previa_dias_antes}
                min={1}
                desabilitado={!d?.admin || salvar.isPending}
                onSalvar={(n) => salvar.mutate({ previa_dias_antes: n })}
              />
              <Numero
                rotulo="Ganho: dias depois de entrar em Concluída"
                valor={cfg.ganho_dias_apos_retorno}
                min={2}
                desabilitado={!d?.admin || salvar.isPending}
                onSalvar={(n) => salvar.mutate({ ganho_dias_apos_retorno: n })}
              />
              <div className="space-y-1">
                <Label className="text-xs">Só reservas com entrega a partir de</Label>
                <p className="pt-2 font-medium">
                  {cfg.ligado_em
                    ? fmtDia(cfg.ligado_em)
                    : "o dia em que for ligada (grava sozinho)"}
                </p>
              </div>
            </div>
            <details className="group rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <summary className="cursor-pointer select-none font-medium text-foreground">
                Como a automação decide a etapa
              </summary>
              <p className="mt-2 leading-relaxed">
                Regra (chegada = data de entrega): Prévia {cfg.previa_dias_antes} dias antes da
                chegada · Chegada 2 dias antes da chegada · Andamento 1 dia depois da chegada ·
                Saída 48 h antes da data e hora de devolução · Concluída 3 h depois da devolução · 1
                dia depois, encerra o atendimento com "Encerramento (Pesquisa) CS" (dispara a
                pesquisa de satisfação) · Ganho {cfg.ganho_dias_apos_retorno} dias depois de entrar
                em Concluída. Sem horário no campo, conta meio-dia. Move só das 9h às 19h de
                Orlando. Só avança, nunca volta, e pula direto para a etapa certa. Não mexe em Novas
                reservas nem em Cancelada. {!d?.admin && "Só Admin muda a configuração."}
              </p>
            </details>
          </Card>
        )}

        <div className="relative max-w-sm">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome ou nº do card"
            className="pl-8"
          />
        </div>

        <Tabs defaultValue="pendencias">
          <TabsList className="grid h-auto w-full grid-cols-2 sm:h-11 sm:grid-cols-4">
            <TabsTrigger value="pendencias" className="h-9">
              Pendências{" "}
              <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
                {pendencias.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="mover" className="h-9">
              A mover{" "}
              <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
                {mover.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="emdia" className="h-9">
              Em dia{" "}
              <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
                {emDia.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="historico" className="h-9">
              Histórico
            </TabsTrigger>
          </TabsList>

          <TabsContent value="pendencias" className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Cards que a automação não consegue mover. Preencha "data e hora de entrega" e "data e
              hora de retorno" no contato, no ClickMassa (ex.: 21/12 09:00). Em contato com mais de
              um card aberto no funil, feche o card antigo.
            </p>
            <TabelaPrevia linhas={pendencias} mostrarMotivo />
          </TabsContent>
          <TabsContent value="mover" className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {cfg?.ativo && !cfg.modo_teste
                ? "Serão movidos na próxima execução."
                : "O que a automação faria se estivesse ligada hoje (nada é movido)."}
            </p>
            <TabelaPrevia linhas={mover} mostrarAlvo />
          </TabsContent>
          <TabsContent value="emdia" className="space-y-2">
            <TabelaPrevia linhas={emDia} mostrarMotivo />
          </TabsContent>
          <TabsContent value="historico">
            <Card className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Quando</TableHead>
                    <TableHead>Card</TableHead>
                    <TableHead>De</TableHead>
                    <TableHead>Para</TableHead>
                    <TableHead>Modo</TableHead>
                    <TableHead>Resultado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(d?.log ?? []).filter(filtra).map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="whitespace-nowrap">{fmtHora(l.criado_em)}</TableCell>
                      <TableCell>
                        {l.nome || "—"}{" "}
                        <span className="text-muted-foreground">#{l.opportunity_id}</span>
                      </TableCell>
                      <TableCell>{etapa(l.de_etapa)}</TableCell>
                      <TableCell>{etapa(l.para_etapa, l.para_status)}</TableCell>
                      <TableCell>{l.modo === "teste" ? "Teste" : "Real"}</TableCell>
                      <TableCell>
                        {l.resultado === "ok" ? (
                          <Badge variant="secondary">ok</Badge>
                        ) : (
                          <span className="text-destructive">{l.erro}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!d?.log.length && (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-muted-foreground">
                        Nenhum movimento ainda.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>
        </Tabs>

        <PesquisaComercial admin={!!d?.admin} filtra={filtra} />
      </main>
    </div>
  );
}

function TabelaPrevia({
  linhas,
  mostrarAlvo,
  mostrarMotivo,
}: {
  linhas: Previa[];
  mostrarAlvo?: boolean;
  mostrarMotivo?: boolean;
}) {
  return (
    <Card className="overflow-x-auto">
      <Table>
        <TableHeader className="bg-muted/40">
          <TableRow>
            <TableHead>Card</TableHead>
            <TableHead>Etapa atual</TableHead>
            {mostrarAlvo && <TableHead>Vai para</TableHead>}
            <TableHead>Entrega</TableHead>
            <TableHead>Retorno</TableHead>
            {mostrarMotivo && <TableHead>Observação</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((r) => (
            <TableRow key={r.opportunity_id}>
              <TableCell>
                {r.nome || "—"} <span className="text-muted-foreground">#{r.opportunity_id}</span>
              </TableCell>
              <TableCell>{etapa(r.etapa_atual)}</TableCell>
              {mostrarAlvo && (
                <TableCell className="font-medium">{etapa(r.etapa_alvo, r.status_alvo)}</TableCell>
              )}
              <TableCell title={r.entrega_raw ?? ""}>
                {r.entrega ? fmtDia(r.entrega) : (r.entrega_raw ?? "—")}
              </TableCell>
              <TableCell title={r.retorno_raw ?? ""}>
                {r.retorno ? fmtDia(r.retorno) : (r.retorno_raw ?? "—")}
              </TableCell>
              {mostrarMotivo && (
                <TableCell className="text-muted-foreground">
                  {PENDENCIAS[r.situacao] ? (
                    <Badge variant="outline" className="mr-2">
                      {PENDENCIAS[r.situacao]}
                    </Badge>
                  ) : null}
                  {r.situacao === "antes_do_corte"
                    ? "Reserva antiga: a equipe move à mão"
                    : r.motivo}
                </TableCell>
              )}
            </TableRow>
          ))}
          {!linhas.length && (
            <TableRow>
              <TableCell colSpan={6} className="py-12 text-center text-muted-foreground">
                <Inbox className="mx-auto mb-2 size-6 opacity-50" />
                Nada aqui.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </Card>
  );
}

const TOM = {
  info: "text-sky-600 bg-sky-500/10",
  alerta: "text-amber-600 bg-amber-500/10",
  ok: "text-emerald-600 bg-emerald-500/10",
  neutro: "text-muted-foreground bg-muted",
};

function Kpi({
  rotulo,
  valor,
  icone,
  tom = "neutro",
  pequeno,
}: {
  rotulo: string;
  valor: string | number | undefined;
  icone: React.ReactNode;
  tom?: keyof typeof TOM;
  pequeno?: boolean;
}) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${TOM[tom]}`}>
        {icone}
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs text-muted-foreground">{rotulo}</p>
        <p
          className={`mt-0.5 font-semibold tabular-nums ${pequeno ? "text-sm" : "text-2xl leading-none"}`}
        >
          {valor ?? "…"}
        </p>
      </div>
    </Card>
  );
}

function Chave(p: {
  rotulo: string;
  ajuda: string;
  valor: boolean;
  desabilitado: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3">
      <Switch
        checked={p.valor}
        disabled={p.desabilitado}
        onCheckedChange={p.onChange}
        className="mt-0.5"
      />
      <span>
        <span className="block text-sm font-medium">{p.rotulo}</span>
        <span className="block text-xs text-muted-foreground">{p.ajuda}</span>
      </span>
    </label>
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
      <Label className="text-xs">{p.rotulo}</Label>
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
