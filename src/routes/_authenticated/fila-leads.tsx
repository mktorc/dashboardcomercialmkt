import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Clock, Info, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { PlantaoTab } from "@/components/fila/PlantaoTab";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { guardPage } from "@/lib/roles";
import { DIAS, recebendo, resumoHorarios, type Horarios } from "@/lib/fila-horario";

export const Route = createFileRoute("/_authenticated/fila-leads")({
  head: () => ({
    meta: [
      { title: "Fila de Leads | Orlando Rent Car Analytics" },
      { name: "description", content: "Fila de distribuição de leads entre os vendedores." },
      { property: "og:title", content: "Fila de Leads | Orlando Rent Car Analytics" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: () => guardPage("fila-leads"),
  component: FilaLeadsPage,
});

type Vendedor = {
  id: number;
  cm_user_id: number;
  nome: string;
  email: string | null;
  ativo: boolean;
  ultimo_lead_at: string | null;
  usar_horario?: boolean;
  forcar_ativo?: boolean;
  pausado_ate?: string | null;
  horarios?: Horarios | null;
  cobre_fora_expediente?: boolean;
};

// Mesma regra do SQL (fila_recebendo): a chave "Recebendo leads" do painel.
const disponivel = (v: Vendedor) => recebendo(v);
const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  });
type Historico = {
  id: string;
  created_at: string;
  nome_lead: string | null;
  telefone: string | null;
  origem: string | null;
  vendedor_nome: string | null;
  status: string | null;
};

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`/api/fila/${path}`, {
    method: init?.method ?? "GET",
    headers: {
      authorization: `Bearer ${data.session?.access_token ?? ""}`,
      ...(init?.body ? { "content-type": "application/json" } : {}),
    },
    ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.msg ?? "Erro na requisição");
  return json as T;
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const TZ = "America/Sao_Paulo";
const diaDe = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ });
function rotuloDia(iso: string): string {
  const d = diaDe(iso);
  if (d === diaDe(new Date().toISOString())) return "Hoje";
  if (d === diaDe(new Date(Date.now() - 86_400_000).toISOString())) return "Ontem";
  return new Date(iso).toLocaleDateString("pt-BR", {
    timeZone: TZ,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
  });
}
function haQuanto(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "agora há pouco";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h${min % 60 ? ` ${min % 60} min` : ""}`;
  return fmt(iso);
}
// "~", " " e afins (nome de perfil sem letras) contam como sem nome.
const nomeLead = (n: string | null) => (n && /[\p{L}\p{N}]/u.test(n) ? n.trim() : "Sem nome");
function telefoneBR(t: string | null): string {
  const d = (t ?? "").replace(/\D/g, "");
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : t || "—";
}

// Documentação da Fila de Leads (recolhida por padrão). Atualizar junto com as regras.
const REGRAS: [string, string][] = [
  ["Começa o turno do horário programado", "A chave liga sozinha e a pessoa entra na fila."],
  ["Termina o turno", "A chave desliga sozinha e a pessoa para de receber."],
  ["Você liga a chave fora do horário", "Plantão: recebe até alguém desligar."],
  [
    "Você desliga a chave dentro do turno",
    "Pausa até o fim do turno de hoje. No próximo turno volta sozinha.",
  ],
  ["Folga, férias ou atestado", "Tire o dia do horário programado (ícone do relógio)."],
  [
    "Ninguém no horário (noite, fim de semana)",
    'Os leads vão em rodízio para quem está de plantão (aba Plantão). Sem plantão cadastrado, vão para quem tem "Recebe fora do expediente" marcado no relógio.',
  ],
  ["Vendedor sem horário programado", "A chave é só manual: ligada recebe, desligada não."],
];

// Por onde o lead chega: mesmas etiquetas do Histórico (ORIGEM_ESTILO, declarado mais abaixo).
const ORIGENS: {
  rotulo: string;
  estilo: "ia" | "fila" | "auto" | "depto" | "externo";
  texto: string;
}[] = [
  {
    rotulo: "IA",
    estilo: "ia",
    texto: "O robô conversou com o cliente e pediu um vendedor à fila na hora.",
  },
  {
    rotulo: "Fila automática",
    estilo: "fila",
    texto:
      "O cliente parou de responder ao robô. A fila escolheu o vendedor e transferiu o atendimento no ClickMassa.",
  },
  {
    rotulo: "Lead externo",
    estilo: "externo",
    texto: "Um vendedor registrou aqui um lead que pegou por fora (WhatsApp direto, indicação).",
  },
  {
    rotulo: "Autodistribuição",
    estilo: "auto",
    texto:
      "Entrega antiga do próprio ClickMassa. Desligada desde 01/12; não aparece em leads novos.",
  },
];

const PASSOS: { titulo: string; texto: string }[] = [
  {
    titulo: "O cliente chama no WhatsApp ou no Instagram",
    texto: "O robô atende primeiro e tira as dúvidas iniciais.",
  },
  {
    titulo: "O robô entrega, ou o cliente para de responder",
    texto:
      "Se o robô terminar, ele pede um vendedor à fila. Se o cliente ficar 5 min em silêncio, a própria fila assume.",
  },
  {
    titulo: "A fila escolhe pelo rodízio",
    texto:
      "Vai para quem está recebendo e há mais tempo sem lead. Fora do expediente, para quem está de plantão naquele horário.",
  },
  {
    titulo: "O vendedor recebe no ClickMassa",
    texto: "O lead aparece no Histórico e o vendedor vai para o fim do rodízio.",
  },
];

const FORA: string[] = [
  "Cliente que já é da carteira de um vendedor volta direto para ele, sem passar pelo rodízio.",
  "Atendimento que alguém já assumiu não é mexido.",
  'Cliente de reserva da equipe (nome como "#1234 Fulano") não é lead.',
];

function ComoFunciona() {
  return (
    <details className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-start gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-foreground">Como a fila funciona</span>
          <span className="block text-sm text-muted-foreground">
            Todo lead novo vai em rodízio para quem está recebendo. Ninguém escolhe à mão.
          </span>
        </span>
        <span className="shrink-0 text-xs text-primary group-open:hidden">ver detalhes</span>
        <span className="hidden shrink-0 text-xs text-muted-foreground group-open:inline">
          fechar
        </span>
      </summary>

      <div className="space-y-6 border-t px-4 pb-5 pt-4 text-sm">
        <section className="space-y-3">
          <h3 className="font-medium text-foreground">O caminho de um lead</h3>
          <ol className="space-y-3">
            {PASSOS.map((p, i) => (
              <li key={p.titulo} className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/15 text-xs font-semibold tabular-nums text-foreground">
                  {i + 1}
                </span>
                <div className="space-y-0.5 pt-0.5">
                  <p className="font-medium text-foreground">{p.titulo}</p>
                  <p className="text-muted-foreground">{p.texto}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="space-y-3">
          <h3 className="font-medium text-foreground">A chave "Recebendo leads"</h3>
          <dl className="divide-y rounded-lg border">
            {REGRAS.map(([quando, entao]) => (
              <div
                key={quando}
                className="grid gap-1 px-3 py-2.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4"
              >
                <dt className="font-medium text-foreground">{quando}</dt>
                <dd className="text-muted-foreground">{entao}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">
            Se ninguém estiver recebendo e ninguém cobrir fora do expediente, o lead fica sem
            vendedor até alguém ligar a chave.
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="font-medium text-foreground">
            O que cada etiqueta do Histórico quer dizer
          </h3>
          <ul className="space-y-2.5">
            {ORIGENS.map((o) => (
              <li key={o.rotulo} className="flex items-start gap-3">
                <Badge
                  variant="outline"
                  className={cn(
                    "mt-0.5 w-32 shrink-0 justify-center font-medium",
                    ORIGEM_ESTILO[o.estilo],
                  )}
                >
                  {o.rotulo}
                </Badge>
                <span className="text-muted-foreground">{o.texto}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium text-foreground">Fica fora do rodízio</h3>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground marker:text-primary/60">
            {FORA.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </section>
      </div>
    </details>
  );
}

// Frase curta embaixo do nome: o que está acontecendo e o que vem a seguir.
function situacao(v: Vendedor): string {
  if (!v.usar_horario)
    return v.ativo ? "Recebendo (sem horário programado)" : "Parado (sem horário programado)";
  if (v.forcar_ativo) return "Recebendo fora do horário até alguém desligar";
  if (recebendo(v)) return "Recebendo agora pelo horário programado";
  const pausa = v.pausado_ate && new Date(v.pausado_ate) > new Date();
  if (pausa) return `Pausado até ${hhmm(v.pausado_ate!)} — volta sozinho no próximo turno`;
  return "Fora do horário — liga sozinho no próximo turno";
}

// Mesma ordem e regra da função SQL fila_proximo: ativo + dentro do horário programado;
// quem nunca recebeu primeiro, depois o mais antigo.
// Se ninguém está no horário, vale o plantão do momento (fila_plantao_ids, calculado no servidor);
// sem plantão, a cobertura fora do expediente (sem pausa vigente). Igual a fila_cobertura_ids.
const cobrindo = (v: Vendedor) =>
  !!v.cobre_fora_expediente && !(v.pausado_ate && new Date(v.pausado_ate) > new Date());
function ordenarFila(vs: Vendedor[], plantaoAgora: number[] = []) {
  const normal = vs.filter(disponivel);
  const plantao = vs.filter((v) => plantaoAgora.includes(v.id));
  const lista = normal.length ? normal : plantao.length ? plantao : vs.filter(cobrindo);
  return lista.sort((a, b) => {
    if (!a.ultimo_lead_at !== !b.ultimo_lead_at) return a.ultimo_lead_at ? 1 : -1;
    const d = (a.ultimo_lead_at ?? "").localeCompare(b.ultimo_lead_at ?? "");
    return d || a.id - b.id;
  });
}

// Etiquetas em tom suave (fundo translúcido + texto da mesma cor): legíveis no tema escuro.
const ORIGEM_ESTILO = {
  fila: "border-teal-500/30 bg-teal-500/15 text-teal-300",
  ia: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  auto: "border-violet-500/30 bg-violet-500/15 text-violet-300",
  depto: "border-amber-500/30 bg-amber-500/15 text-amber-300",
  externo: "border-sky-500/30 bg-sky-500/15 text-sky-300",
} as const;

function origemDe(h: Historico): { rotulo: string; estilo: keyof typeof ORIGEM_ESTILO } {
  const origem = (h.origem ?? "").toLowerCase();
  // A fila automática grava status "Distribuído": por isso ela é checada antes da IA.
  if (origem.startsWith("fila autom")) return { rotulo: "Fila automática", estilo: "fila" };
  if (origem === "ia" || h.status === "Distribuído") return { rotulo: "IA", estilo: "ia" };
  if (origem.startsWith("autodistribui")) return { rotulo: "Autodistribuição", estilo: "auto" };
  if (origem.startsWith("depart")) return { rotulo: "Departamento", estilo: "depto" };
  return { rotulo: h.origem ?? "Externo", estilo: "externo" };
}

function badgeOrigem(h: Historico) {
  const o = origemDe(h);
  return (
    <Badge variant="outline" className={cn("shrink-0 font-medium", ORIGEM_ESTILO[o.estilo])}>
      {o.rotulo}
    </Badge>
  );
}

function FilaLeadsPage() {
  const qc = useQueryClient();
  const vendedores = useQuery({
    queryKey: ["fila-vendedores"],
    queryFn: async () => (await api<{ vendedores: Vendedor[] }>("vendedores")).vendedores,
  });
  const historico = useQuery({
    queryKey: ["fila-historico"],
    queryFn: async () => (await api<{ historico: Historico[] }>("historico")).historico,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["fila-vendedores"] });
    qc.invalidateQueries({ queryKey: ["fila-historico"] });
  };
  const onErr = (e: Error) => toast.error(e.message);

  const plantoes = useQuery({
    queryKey: ["fila-plantoes"],
    queryFn: () => api<{ plantoes: unknown[]; agora: number[] }>("plantoes"),
    refetchInterval: 60_000,
  });
  const lista = vendedores.data ?? [];
  const fila = ordenarFila([...lista], plantoes.data?.agora ?? []);

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
        <Button asChild variant="outline" size="sm">
          <Link to="/app">
            <ArrowLeft className="mr-1 size-4" /> Voltar aos Módulos
          </Link>
        </Button>
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Fila de Leads</h1>
          <p className="text-sm text-muted-foreground">
            {vendedores.isLoading
              ? "Carregando a equipe…"
              : fila.length
                ? `${lista.filter(disponivel).length} recebendo agora · próximo lead vai para ${fila[0]!.nome}`
                : "Ninguém recebendo leads agora."}
          </p>
        </header>
        <Tabs defaultValue="equipe">
          <TabsList className="grid h-11 w-full grid-cols-4">
            <TabsTrigger value="equipe" className="h-9">
              Equipe
            </TabsTrigger>
            <TabsTrigger value="plantao" className="h-9">
              Plantão
            </TabsTrigger>
            <TabsTrigger value="historico" className="h-9">
              Histórico
            </TabsTrigger>
            <TabsTrigger value="externo" className="h-9">
              <span className="sm:hidden">Externo</span>
              <span className="hidden sm:inline">Lead externo</span>
            </TabsTrigger>
          </TabsList>
          <TabsContent value="externo">
            <ExternoTab
              ativos={lista.filter((v) => v.usar_horario || v.ativo)}
              onDone={refresh}
              onErr={onErr}
            />
          </TabsContent>
          <TabsContent value="equipe">
            <EquipeTab
              lista={lista}
              fila={fila}
              loading={vendedores.isLoading}
              onDone={refresh}
              onErr={onErr}
            />
          </TabsContent>
          <TabsContent value="plantao">
            <PlantaoTab vendedores={lista} api={api} />
          </TabsContent>
          <TabsContent value="historico">
            <HistoricoTab
              rows={historico.data ?? []}
              loading={historico.isLoading}
              vendedores={lista.map((v) => v.nome)}
            />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

function ExternoTab({
  ativos,
  onDone,
  onErr,
}: {
  ativos: Vendedor[];
  onDone: () => void;
  onErr: (e: Error) => void;
}) {
  const [userId, setUserId] = useState("");
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const registrar = useMutation({
    mutationFn: () =>
      api("externo", { method: "POST", body: { userId: Number(userId), nome, telefone } }),
    onSuccess: () => {
      toast.success("Registrado. Você foi para o fim da fila.");
      setNome("");
      setTelefone("");
      onDone();
    },
    onError: onErr,
  });
  const pronto = userId && nome.trim() && telefone.trim();
  return (
    <Card className="mt-4 space-y-5 p-5">
      <div className="space-y-1">
        <h2 className="font-medium text-foreground">Registrar um lead que chegou por fora</h2>
        <p className="text-sm text-muted-foreground">
          WhatsApp direto, indicação, ligação. O lead entra no histórico e quem pegou vai para o fim
          da fila.
        </p>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-foreground">Quem pegou o lead</legend>
        {ativos.length ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ativos.map((v) => {
              const sel = userId === String(v.cm_user_id);
              return (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => setUserId(String(v.cm_user_id))}
                  className={cn(
                    "h-11 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    sel
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-background text-foreground hover:bg-accent",
                  )}
                >
                  {v.nome.split(" ")[0]}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum vendedor cadastrado na fila.</p>
        )}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="fila-nome">Nome do lead</Label>
          <Input
            id="fila-nome"
            className="h-11"
            autoComplete="off"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="fila-tel">Telefone com DDD</Label>
          <Input
            id="fila-tel"
            className="h-11"
            type="tel"
            inputMode="tel"
            placeholder="(11) 91234-5678"
            value={telefone}
            onChange={(e) => setTelefone(e.target.value)}
          />
        </div>
      </div>
      <Button
        className="h-11 w-full"
        disabled={!pronto || registrar.isPending}
        onClick={() => registrar.mutate()}
      >
        {registrar.isPending ? "Registrando…" : "Registrar e ir para o fim da fila"}
      </Button>
    </Card>
  );
}

function EquipeTab({
  lista,
  fila,
  loading,
  onDone,
  onErr,
}: {
  lista: Vendedor[];
  fila: Vendedor[];
  loading: boolean;
  onDone: () => void;
  onErr: (e: Error) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [cm, setCm] = useState("");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [remover, setRemover] = useState<Vendedor | null>(null);
  const [editarHorario, setEditarHorario] = useState<Vendedor | null>(null);

  const toggle = useMutation({
    mutationFn: (v: Vendedor) => api("toggle", { method: "POST", body: { id: v.id } }),
    onSuccess: onDone,
    onError: onErr,
  });
  const criar = useMutation({
    mutationFn: () =>
      api("vendedores", {
        method: "POST",
        body: { cm_user_id: Number(cm), nome, email },
      }),
    onSuccess: () => {
      toast.success("Vendedor adicionado");
      setAberto(false);
      setCm("");
      setNome("");
      setEmail("");
      onDone();
    },
    onError: onErr,
  });
  const excluir = useMutation({
    mutationFn: (v: Vendedor) => api(`vendedores/${v.id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Vendedor removido");
      setRemover(null);
      onDone();
    },
    onError: onErr,
  });

  const posicao = new Map(fila.map((v, i) => [v.id, i + 1]));
  // Recebendo primeiro (na ordem do rodízio), depois os parados por nome.
  const ordenados = [...lista].sort(
    (a, b) => (posicao.get(a.id) ?? 99) - (posicao.get(b.id) ?? 99) || a.nome.localeCompare(b.nome),
  );

  return (
    <div className="mt-4 space-y-5">
      <section aria-label="Ordem do rodízio" className="rounded-xl border bg-card p-4">
        <p className="text-sm text-muted-foreground">Ordem do rodízio agora</p>
        {fila.length ? (
          <ol className="mt-3 flex flex-wrap items-center gap-2">
            {fila.map((v, i) => (
              <li
                key={v.id}
                className={cn(
                  "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                  i === 0
                    ? "border-primary/40 bg-primary/15 font-medium text-foreground"
                    : "border-border text-muted-foreground",
                )}
              >
                <span className="tabular-nums text-xs opacity-70">{i + 1}</span>
                {v.nome.split(" ")[0]}
                {i === 0 ? <span className="text-xs text-primary">próximo</span> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-sm font-medium text-foreground">
            Ninguém recebendo. Os leads da IA ficam sem vendedor até alguém ligar a chave.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-medium text-foreground">Vendedores</h2>
          <Button size="sm" variant="outline" onClick={() => setAberto(true)}>
            <Plus className="mr-1 size-4" /> Adicionar
          </Button>
        </div>
        <div className="divide-y rounded-xl border bg-card">
          {loading ? <p className="p-4 text-sm text-muted-foreground">Carregando…</p> : null}
          {!loading && lista.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">Nenhum vendedor cadastrado.</p>
          ) : null}
          {ordenados.map((v) => {
            const on = disponivel(v);
            const pausado = !!v.pausado_ate && new Date(v.pausado_ate) > new Date();
            const pos = posicao.get(v.id);
            return (
              <div key={v.id} className="flex items-center gap-3 p-4">
                <span
                  aria-hidden
                  className={cn(
                    "size-2.5 shrink-0 rounded-full",
                    on
                      ? v.usar_horario && v.forcar_ativo
                        ? "bg-amber-400"
                        : "bg-emerald-400"
                      : pausado
                        ? "bg-amber-400/60"
                        : "bg-muted-foreground/40",
                  )}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-foreground">{v.nome}</span>
                    {pos === 1 ? (
                      <Badge variant="outline" className="border-primary/40 bg-primary/15">
                        Próximo
                      </Badge>
                    ) : null}
                    {v.usar_horario && v.forcar_ativo ? (
                      <Badge
                        variant="outline"
                        className="border-amber-500/30 bg-amber-500/15 text-amber-300"
                      >
                        Plantão
                      </Badge>
                    ) : null}
                    {v.cobre_fora_expediente ? (
                      <Badge variant="outline" className="font-normal text-muted-foreground">
                        Cobre fora do expediente
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-sm text-muted-foreground">{situacao(v)}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span title={v.ultimo_lead_at ? fmt(v.ultimo_lead_at) : undefined}>
                      Último lead {v.ultimo_lead_at ? haQuanto(v.ultimo_lead_at) : ": nenhum"}
                    </span>
                    <button
                      type="button"
                      className="flex min-h-6 items-center gap-1 text-left text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setEditarHorario(v)}
                    >
                      <Clock className="size-3 shrink-0" />
                      {v.usar_horario
                        ? resumoHorarios(v.horarios ?? null)
                        : "Sem horário programado"}
                    </button>
                  </div>
                </div>
                <label className="flex shrink-0 cursor-pointer flex-col items-center gap-1">
                  <Switch
                    checked={on}
                    disabled={toggle.isPending}
                    onCheckedChange={() => toggle.mutate(v)}
                    aria-label={`${on ? "Parar de receber" : "Receber leads"}: ${v.nome}`}
                  />
                  <span className="text-[11px] leading-tight text-muted-foreground">
                    {on ? "Recebendo" : "Parado"}
                  </span>
                </label>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label={`Remover ${v.nome}`}
                  onClick={() => setRemover(v)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      <ComoFunciona />

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adicionar vendedor</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="v-cm">ID do usuário no ClickMassa</Label>
              <Input
                id="v-cm"
                inputMode="numeric"
                value={cm}
                onChange={(e) => setCm(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="v-nome">Nome</Label>
              <Input id="v-nome" value={nome} onChange={(e) => setNome(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="v-email">E-mail</Label>
              <Input
                id="v-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              disabled={!/^\d+$/.test(cm) || !nome.trim() || criar.isPending}
              onClick={() => criar.mutate()}
            >
              Adicionar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {editarHorario ? (
        <HorarioDialog
          key={editarHorario.id}
          vendedor={editarHorario}
          onClose={() => setEditarHorario(null)}
          onDone={onDone}
          onErr={onErr}
        />
      ) : null}

      <Dialog open={!!remover} onOpenChange={(o) => !o && setRemover(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remover {remover?.nome}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            O vendedor sai da fila. O histórico de leads já registrado é mantido.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemover(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={excluir.isPending}
              onClick={() => remover && excluir.mutate(remover)}
            >
              Remover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Ordem de exibição: segunda a domingo.
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];
type Linha = { on: boolean; ini: string; fim: string };

function HorarioDialog({
  vendedor,
  onClose,
  onDone,
  onErr,
}: {
  vendedor: Vendedor;
  onClose: () => void;
  onDone: () => void;
  onErr: (e: Error) => void;
}) {
  const [usar, setUsar] = useState(!!vendedor.usar_horario);
  const [cobre, setCobre] = useState(!!vendedor.cobre_fora_expediente);
  const [linhas, setLinhas] = useState<Record<number, Linha>>(() => {
    const h = vendedor.horarios ?? {};
    const out: Record<number, Linha> = {};
    for (const d of ORDEM_DIAS) {
      const j = h[String(d)];
      out[d] = j ? { on: true, ini: j.ini, fim: j.fim } : { on: false, ini: "09:00", fim: "18:00" };
    }
    return out;
  });
  const L = (d: number): Linha => linhas[d] ?? { on: false, ini: "09:00", fim: "18:00" };
  const set = (d: number, p: Partial<Linha>) =>
    setLinhas((l) => ({ ...l, [d]: { ...L(d), ...p } }));
  const copiarSegunda = () => {
    const s = L(1);
    setLinhas((l) => {
      const out = { ...l };
      for (const d of [2, 3, 4, 5]) out[d] = { ...s };
      return out;
    });
  };

  const invalido = ORDEM_DIAS.some((d) => L(d).on && !(L(d).ini < L(d).fim));

  const salvar = useMutation({
    mutationFn: () => {
      const horarios: Horarios = {};
      for (const d of ORDEM_DIAS)
        if (L(d).on) horarios[String(d)] = { ini: L(d).ini, fim: L(d).fim };
      return api(`vendedores/${vendedor.id}`, {
        method: "PATCH",
        body: { usar_horario: usar, horarios, cobre_fora_expediente: cobre },
      });
    },
    onSuccess: () => {
      toast.success("Horário salvo");
      onClose();
      onDone();
    },
    onError: onErr,
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Horário de {vendedor.nome}</DialogTitle>
        </DialogHeader>
        <div className="flex items-center justify-between gap-3 rounded-md border p-3">
          <div>
            <p className="text-sm font-medium text-foreground">Usar horário programado</p>
            <p className="text-xs text-muted-foreground">
              Recebe leads só nos dias e horários marcados (horário de Brasília). Fora do horário dá
              pra ligar na hora pelo botão "Ligar fora do horário" (plantão). O botão manual
              desligado bloqueia sempre.
            </p>
          </div>
          <Switch checked={usar} onCheckedChange={setUsar} aria-label="Usar horário programado" />
        </div>
        <div className={`space-y-2 ${usar ? "" : "pointer-events-none opacity-50"}`}>
          {ORDEM_DIAS.map((d) => {
            const l = L(d);
            const erro = l.on && !(l.ini < l.fim);
            return (
              <div key={d} className="flex items-center gap-2">
                <label className="flex w-16 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={l.on}
                    onChange={(e) => set(d, { on: e.target.checked })}
                    className="size-4"
                  />
                  {DIAS[d]}
                </label>
                {l.on ? (
                  <>
                    <Input
                      type="time"
                      value={l.ini}
                      onChange={(e) => set(d, { ini: e.target.value })}
                      className={`h-9 flex-1 ${erro ? "border-destructive" : ""}`}
                      aria-label={`Início ${DIAS[d]}`}
                    />
                    <span className="text-xs text-muted-foreground">até</span>
                    <Input
                      type="time"
                      value={l.fim}
                      onChange={(e) => set(d, { fim: e.target.value })}
                      className={`h-9 flex-1 ${erro ? "border-destructive" : ""}`}
                      aria-label={`Fim ${DIAS[d]}`}
                    />
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">Folga</span>
                )}
              </div>
            );
          })}
          <Button variant="link" size="sm" className="h-auto px-0" onClick={copiarSegunda}>
            Copiar o horário de segunda para terça a sexta
          </Button>
          {invalido ? (
            <p className="text-xs text-destructive">O início precisa ser antes do fim.</p>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-3 rounded-md border p-3">
          <div>
            <p className="text-sm font-medium text-foreground">Recebe fora do expediente</p>
            <p className="text-xs text-muted-foreground">
              Quando ninguém está no horário (ex.: depois das 22:30 e fim de semana), os leads vão
              em rodízio para quem tem esta opção, para atender no próximo turno.
            </p>
          </div>
          <Switch
            checked={cobre}
            onCheckedChange={setCobre}
            aria-label="Recebe fora do expediente"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={invalido || salvar.isPending} onClick={() => salvar.mutate()}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoricoTab({
  rows,
  loading,
  vendedores,
}: {
  rows: Historico[];
  loading: boolean;
  vendedores: string[];
}) {
  const [filtro, setFiltro] = useState("");
  const hoje = diaDe(new Date().toISOString());
  const contagemHoje = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of vendedores) m.set(v, 0);
    for (const h of rows)
      if (h.vendedor_nome && diaDe(h.created_at) === hoje)
        m.set(h.vendedor_nome, (m.get(h.vendedor_nome) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows, vendedores, hoje]);
  const grupos = useMemo(() => {
    const out: { dia: string; itens: Historico[] }[] = [];
    for (const h of rows) {
      if (filtro && h.vendedor_nome !== filtro) continue;
      const dia = rotuloDia(h.created_at);
      const ultimo = out[out.length - 1];
      if (ultimo?.dia === dia) ultimo.itens.push(h);
      else out.push({ dia, itens: [h] });
    }
    return out;
  }, [rows, filtro]);

  if (loading) return <p className="mt-4 text-sm text-muted-foreground">Carregando…</p>;
  if (!rows.length)
    return <p className="mt-4 text-sm text-muted-foreground">Nenhum lead registrado ainda.</p>;

  return (
    <div className="mt-4 space-y-5">
      <section aria-label="Leads de hoje por vendedor" className="rounded-xl border bg-card p-4">
        <p className="text-sm text-muted-foreground">Leads de hoje por vendedor</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={!filtro}
            onClick={() => setFiltro("")}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              !filtro
                ? "border-primary/40 bg-primary/15 text-foreground"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            Todos
          </button>
          {contagemHoje.map(([nome, n]) => (
            <button
              key={nome}
              type="button"
              aria-pressed={filtro === nome}
              onClick={() => setFiltro(filtro === nome ? "" : nome)}
              className={cn(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filtro === nome
                  ? "border-primary/40 bg-primary/15 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {nome.split(" ")[0]}
              <span className="font-semibold tabular-nums text-foreground">{n}</span>
            </button>
          ))}
        </div>
      </section>

      {grupos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum lead deste vendedor no histórico.</p>
      ) : null}
      {grupos.map((g) => (
        <section key={g.dia} className="space-y-2">
          <h3 className="text-sm font-medium capitalize text-foreground">
            {g.dia} <span className="font-normal text-muted-foreground">· {g.itens.length}</span>
          </h3>
          <ul className="divide-y rounded-xl border bg-card">
            {g.itens.map((h) => (
              <li key={h.id} className="flex items-start gap-3 px-4 py-3">
                <time
                  dateTime={h.created_at}
                  title={fmt(h.created_at)}
                  className="w-11 shrink-0 pt-0.5 text-sm tabular-nums text-muted-foreground"
                >
                  {hhmm(h.created_at)}
                </time>
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "truncate font-medium",
                      nomeLead(h.nome_lead) === "Sem nome"
                        ? "text-muted-foreground"
                        : "text-foreground",
                    )}
                  >
                    {nomeLead(h.nome_lead)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    <span className="tabular-nums">{telefoneBR(h.telefone)}</span>
                    {" · "}
                    <span className="text-foreground/80">{h.vendedor_nome || "Sem vendedor"}</span>
                  </p>
                </div>
                {badgeOrigem(h)}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
