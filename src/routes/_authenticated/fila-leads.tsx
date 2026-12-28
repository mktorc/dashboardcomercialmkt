import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Clock, Info, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { AlertaFilaToggle } from "@/components/fila/AlertaFilaToggle";
import { PlantaoTab, type Receptor } from "@/components/fila/PlantaoTab";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import type { AvisoDoisCanais } from "@/lib/fila-dois-canais";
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
  ultimo_lead_instagram_at?: string | null;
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

type Pausa = {
  id: number;
  criado_em: string;
  vendedor_nome: string;
  acao: "ligou" | "desligou";
  por_email: string | null;
  volta_em: string | null;
  recebendo_depois: number | null;
};

type Aviso = { ticket_id: number; doisCanais: AvisoDoisCanais };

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
  [
    "Folga, férias ou atestado",
    "Tire o dia do expediente na aba Escala (ajustar, na linha do dia).",
  ],
  [
    "Feriado ou data especial (aba Escala)",
    "Nos horários cadastrados para a data, só quem está nela recebe, no lugar do expediente e do sobreaviso. Quem ligar a chave à mão também entra.",
  ],
  [
    "Ninguém no horário (noite, fim de semana)",
    'Os leads vão em rodízio para quem está de plantão (aba Escala). Sem plantão cadastrado, vão para quem tem "Recebe fora do expediente" marcado na aba Escala.',
  ],
  ["Vendedor sem horário programado", "A chave é só manual: ligada recebe, desligada não."],
];

// Por onde o lead chega: mesmas etiquetas do Histórico (ORIGEM_ESTILO, declarado mais abaixo).
const ORIGENS: {
  rotulo: string;
  estilo: "ia" | "fila" | "auto" | "manual" | "depto" | "externo";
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
    rotulo: "Fora da fila (manual)",
    estilo: "manual",
    texto:
      "O contato entrou na carteira de um vendedor sem passar pela fila (alguém pôs à mão no ClickMassa). Aparece em destaque no Histórico.",
  },
  {
    rotulo: "Autodistribuição",
    estilo: "auto",
    texto:
      "Entrega antiga do robô do ClickMassa, até a manhã de 03/12, quando foi desligada para todos os vendedores.",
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
  "Cliente que volta no Instagram vai para o primeiro vendedor que o recebeu, mesmo de folga.",
  "Quem escreveu o número no Instagram e depois chama no WhatsApp vai para o mesmo vendedor. Se já estiver com outro, aparece um aviso no topo desta tela.",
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
function situacao(v: Vendedor, cobrindo: boolean, especial: boolean, naFila: boolean): string {
  if (!v.usar_horario && !especial)
    return v.ativo ? "Recebendo (sem horário programado)" : "Parado (sem horário programado)";
  if (especial && !naFila && recebendo(v))
    return "Hoje vale a data especial: fora da fila neste horário";
  if (especial && naFila && !v.forcar_ativo) return "Recebendo agora pela data especial";
  if (v.forcar_ativo) return "Recebendo fora do horário até alguém desligar";
  if (recebendo(v)) return "Recebendo agora pelo horário programado";
  if (cobrindo) return "De plantão pela escala — desligar pausa até o próximo turno";
  const pausa = v.pausado_ate && new Date(v.pausado_ate) > new Date();
  if (pausa) return `Pausado até ${hhmm(v.pausado_ate!)} — volta sozinho no próximo turno`;
  return "Fora do horário — liga sozinho no próximo turno";
}

// Quem está na fila vem do servidor (SQL fila_receptores, a mesma regra que distribui os leads);
// aqui só se ordena: quem nunca recebeu primeiro, depois o mais antigo.
function ordenarFila(vs: Vendedor[], receptores: Receptor[]) {
  const ids = new Set(receptores.map((r) => r.id));
  return porVez(
    vs.filter((v) => ids.has(v.id)),
    "ultimo_lead_at",
  );
}

// Instagram tem rodízio próprio (mesmos vendedores e regras; só a vez é outra).
function porVez(vs: Vendedor[], campo: "ultimo_lead_at" | "ultimo_lead_instagram_at") {
  return [...vs].sort((a, b) => {
    const x = a[campo] ?? null;
    const y = b[campo] ?? null;
    if (!x !== !y) return x ? 1 : -1;
    const d = (x ?? "").localeCompare(y ?? "");
    return d || a.id - b.id;
  });
}

// Etiquetas em tom suave (fundo translúcido + texto da mesma cor): legíveis no tema escuro.
const ORIGEM_ESTILO = {
  fila: "border-teal-500/30 bg-teal-500/15 text-teal-300",
  ia: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  auto: "border-violet-500/30 bg-violet-500/15 text-violet-300",
  manual: "border-rose-500/30 bg-rose-500/15 text-rose-300",
  depto: "border-amber-500/30 bg-amber-500/15 text-amber-300",
  externo: "border-sky-500/30 bg-sky-500/15 text-sky-300",
} as const;

// Manhã de 03/12/2026 (8h de Brasília): o ClickMassa desligou a autodistribuição de todos os vendedores.
const FIM_AUTODISTRIBUICAO = Date.parse("2026-12-03T11:00:00Z");

function origemDe(h: Historico): { rotulo: string; estilo: keyof typeof ORIGEM_ESTILO } {
  const origem = (h.origem ?? "").toLowerCase();
  // A fila automática grava status "Distribuído": por isso ela é checada antes da IA.
  if (origem.startsWith("fila autom")) return { rotulo: "Fila automática", estilo: "fila" };
  if (origem === "ia" || h.status === "Distribuído") return { rotulo: "IA", estilo: "ia" };
  // O registro "Autodistribuição" é todo contato que entrou na carteira de um vendedor sem passar
  // pela fila. Até a manhã de 03/12 era o robô do ClickMassa; desde então ele está desligado para
  // todos os vendedores, e o que sobra é alguém pondo o contato na carteira à mão.
  if (origem.startsWith("autodistribui"))
    return Date.parse(h.created_at) < FIM_AUTODISTRIBUICAO
      ? { rotulo: "Autodistribuição", estilo: "auto" }
      : { rotulo: "Fora da fila (manual)", estilo: "manual" };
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

function AvisosDoisCanais({ avisos }: { avisos: Aviso[] }) {
  if (!avisos.length) return null;
  return (
    <Alert>
      <Info className="size-4" />
      <AlertTitle>Mesmo cliente com dois vendedores</AlertTitle>
      <AlertDescription>
        <p>
          A fila transfere sozinha para quem o cliente chamou primeiro; o aviso some na volta
          seguinte.
        </p>
        <ul className="mt-2 space-y-1">
          {avisos.map(({ ticket_id, doisCanais: a }) => (
            <li key={ticket_id}>
              <strong className="font-medium">{nomeLead(a.nome)}</strong>: atendimento do {a.canal}{" "}
              vai de {a.com} para {a.dono}.
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

function FilaLeadsPage() {
  const { access } = Route.useRouteContext();
  const qc = useQueryClient();
  const vendedores = useQuery({
    queryKey: ["fila-vendedores"],
    queryFn: async () => (await api<{ vendedores: Vendedor[] }>("vendedores")).vendedores,
  });
  const historico = useQuery({
    queryKey: ["fila-historico"],
    queryFn: () => api<{ historico: Historico[]; avisos: Aviso[]; pausas: Pausa[] }>("historico"),
    refetchInterval: 120_000,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["fila-vendedores"] });
    qc.invalidateQueries({ queryKey: ["fila-plantoes"] });
    qc.invalidateQueries({ queryKey: ["fila-historico"] });
  };
  const onErr = (e: Error) => toast.error(e.message);

  const plantoes = useQuery({
    queryKey: ["fila-plantoes"],
    queryFn: () => api<{ receptores: Receptor[] }>("plantoes"),
    refetchInterval: 60_000,
  });
  const [aba, setAba] = useState("equipe");
  const lista = vendedores.data ?? [];
  const receptores = plantoes.data?.receptores ?? [];
  const fila = ordenarFila(lista, receptores);
  const especial = receptores.some((r) => r.motivo === "data_especial");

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
            {vendedores.isLoading || plantoes.isLoading
              ? "Carregando a equipe…"
              : fila.length
                ? `${fila.length} recebendo agora${especial ? " pela data especial" : ""} · próximo lead vai para ${fila[0]!.nome}`
                : "Ninguém recebendo leads agora."}
          </p>
          {access.admin ? (
            <div className="pt-2">
              <AlertaFilaToggle api={api} />
            </div>
          ) : null}
        </header>
        <AvisosDoisCanais avisos={historico.data?.avisos ?? []} />
        <Tabs value={aba} onValueChange={setAba}>
          <TabsList className="grid h-11 w-full grid-cols-4">
            <TabsTrigger value="equipe" className="h-9">
              Equipe
            </TabsTrigger>
            <TabsTrigger value="plantao" className="h-9">
              Escala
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
              especial={especial}
              loading={vendedores.isLoading || plantoes.isLoading}
              onDone={refresh}
              onErr={onErr}
              onEscala={() => setAba("plantao")}
            />
          </TabsContent>
          <TabsContent value="plantao">
            <PlantaoTab vendedores={lista} api={api} />
          </TabsContent>
          <TabsContent value="historico">
            <PausasRecentes pausas={historico.data?.pausas ?? []} />
            <HistoricoTab
              rows={historico.data?.historico ?? []}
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
  especial,
  loading,
  onDone,
  onErr,
  onEscala,
}: {
  lista: Vendedor[];
  fila: Vendedor[];
  especial: boolean;
  loading: boolean;
  onDone: () => void;
  onErr: (e: Error) => void;
  onEscala: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [cm, setCm] = useState("");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [remover, setRemover] = useState<Vendedor | null>(null);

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
  const proximoInstagram = porVez(fila, "ultimo_lead_instagram_at")[0]?.id;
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
            // Na fila de fato agora: horário, plantão da escala ou cobertura fora do expediente.
            const on = posicao.has(v.id);
            const cobrindoAgora = on && !disponivel(v);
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
                    {v.id === proximoInstagram ? (
                      <Badge
                        variant="outline"
                        className="border-pink-500/30 bg-pink-500/15 text-pink-300"
                        title="Próximo lead que chegar pelo Instagram vai para este vendedor"
                      >
                        Próximo Instagram
                      </Badge>
                    ) : null}
                    {v.usar_horario && v.forcar_ativo ? (
                      <Badge
                        variant="outline"
                        className="border-amber-500/30 bg-amber-500/15 text-amber-300"
                      >
                        Sobreaviso
                      </Badge>
                    ) : null}
                    {v.cobre_fora_expediente ? (
                      <Badge variant="outline" className="font-normal text-muted-foreground">
                        Cobre fora do expediente
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {situacao(v, cobrindoAgora, especial, on)}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span title={v.ultimo_lead_at ? fmt(v.ultimo_lead_at) : undefined}>
                      Último lead {v.ultimo_lead_at ? haQuanto(v.ultimo_lead_at) : ": nenhum"}
                    </span>
                    {v.ultimo_lead_instagram_at ? (
                      <span title={fmt(v.ultimo_lead_instagram_at)}>
                        Último do Instagram {haQuanto(v.ultimo_lead_instagram_at)}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="flex min-h-6 items-center gap-1 text-left text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={onEscala}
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

/** Quem ligou ou desligou a chave de cada vendedor, e quando. */
function PausasRecentes({ pausas }: { pausas: Pausa[] }) {
  if (!pausas.length) return null;
  return (
    <details className="mt-4 rounded-xl border bg-card p-4">
      <summary className="cursor-pointer text-sm font-medium text-foreground">
        Quem ligou ou desligou a chave
      </summary>
      <ul className="mt-3 divide-y">
        {pausas.map((p) => (
          <li key={p.id} className="space-y-0.5 py-2 text-sm">
            <p className="text-foreground">
              <strong className="font-medium">{p.vendedor_nome}</strong>{" "}
              {p.acao === "ligou" ? "ligado" : "desligado"} por{" "}
              {p.por_email ?? "usuário sem e-mail"}
            </p>
            <p className="text-xs text-muted-foreground">
              {fmt(p.criado_em)}
              {p.volta_em ? ` · volta em ${fmt(p.volta_em)}` : ""}
              {p.recebendo_depois === 0 ? (
                <span className="font-medium text-rose-300"> · a fila ficou sem ninguém</span>
              ) : null}
            </p>
          </li>
        ))}
      </ul>
    </details>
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
  const foraDaFilaHoje = useMemo(
    () => rows.filter((h) => diaDe(h.created_at) === hoje && origemDe(h).estilo === "manual"),
    [rows, hoje],
  );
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
      {foraDaFilaHoje.length ? (
        <section
          aria-label="Leads fora da fila hoje"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4"
        >
          <p className="text-sm font-medium text-rose-200">
            {foraDaFilaHoje.length === 1
              ? "1 lead entrou hoje na carteira de um vendedor sem passar pela fila"
              : `${foraDaFilaHoje.length} leads entraram hoje na carteira de um vendedor sem passar pela fila`}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Alguém pôs o contato na carteira à mão no ClickMassa. Esses leads contam no rodízio, mas
            não foram escolhidos por ele.
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {foraDaFilaHoje.map((h) => (
              <li key={h.id} className="flex gap-2">
                <span className="tabular-nums text-muted-foreground">{hhmm(h.created_at)}</span>
                <span className="truncate text-foreground">{h.nome_lead ?? "Sem nome"}</span>
                <span className="text-muted-foreground">→ {h.vendedor_nome ?? "?"}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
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
