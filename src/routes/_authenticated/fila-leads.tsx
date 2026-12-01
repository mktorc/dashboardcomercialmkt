import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Clock, Info, Plus, Trash2 } from "lucide-react";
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

// Documentação da Fila de Leads, recolhida por padrão. Estado em 01/12/2026.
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
    'Os leads vão em rodízio para quem tem "Recebe fora do expediente" marcado no relógio.',
  ],
  ["Vendedor sem horário programado", "A chave é só manual: ligada recebe, desligada não."],
];

const ORIGENS: [string, string][] = [
  [
    "IA (verde)",
    "O chatbot pediu um vendedor à fila na hora. A fila escolhe e o lead entra na hora.",
  ],
  [
    "Fila automática (verde-água)",
    "O cliente ficou 5 min sem responder ao robô e ninguém tinha assumido. A fila escolhe pelo rodízio e transfere o atendimento no ClickMassa.",
  ],
  [
    "Autodistribuição (roxo)",
    "Entrega antiga do próprio ClickMassa. Desde 01/12 nenhum vendedor recebe mais por ela, então não deve aparecer leads novos assim.",
  ],
  [
    "Departamento (âmbar)",
    "Atendimento que entrou direto em um departamento, sem passar pela fila.",
  ],
];

function ComoFunciona() {
  return (
    <details className="group rounded-lg border bg-card p-4 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-foreground">
        <Info className="size-4 shrink-0 text-primary" />
        Como funciona a Fila de Leads hoje
        <span className="ml-auto text-xs text-muted-foreground group-open:hidden">ver</span>
      </summary>

      <h3 className="mt-4 font-medium text-foreground">Quem recebe o lead</h3>
      <p className="mt-2 text-muted-foreground">
        A chave <strong>"Recebendo leads"</strong> mostra quem está recebendo <strong>agora</strong>
        . Os leads vão em rodízio: recebe primeiro quem está há mais tempo sem receber.
      </p>
      <dl className="mt-3 divide-y">
        {REGRAS.map(([quando, entao]) => (
          <div key={quando} className="grid gap-1 py-2 sm:grid-cols-2 sm:gap-4">
            <dt className="font-medium text-foreground">{quando}</dt>
            <dd className="text-muted-foreground">{entao}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        Se ninguém estiver recebendo e ninguém cobrir fora do expediente, a IA fica sem vendedor
        para entregar o lead.
      </p>

      <h3 className="mt-5 font-medium text-foreground">Por onde o lead chega</h3>
      <dl className="mt-3 divide-y">
        {ORIGENS.map(([nome, o]) => (
          <div key={nome} className="grid gap-1 py-2 sm:grid-cols-2 sm:gap-4">
            <dt className="font-medium text-foreground">{nome}</dt>
            <dd className="text-muted-foreground">{o}</dd>
          </div>
        ))}
      </dl>

      <h3 className="mt-5 font-medium text-foreground">Lead que chega sem vendedor</h3>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>O cliente abre um atendimento novo no WhatsApp e fala com o robô.</li>
        <li>
          Se o cliente ficar <strong>5 minutos sem responder</strong> e ninguém tiver assumido, a
          fila escolhe o vendedor pelo rodízio e transfere o atendimento no ClickMassa.
        </li>
        <li>
          O lead aparece aqui como <strong>Fila automática</strong>, e o vendedor vai para o fim do
          rodízio.
        </li>
        <li>Se alguém assumir antes, ou o atendimento já tiver dono, a fila não mexe nele.</li>
        <li>
          Cliente que já tem carteira com um vendedor volta direto para ele e não entra no rodízio.
        </li>
        <li>
          Cliente de reserva da equipe (nome no formato "#1234 Fulano") não é lead e fica fora.
        </li>
      </ol>

      <h3 className="mt-5 font-medium text-foreground">Estado atual (01/12/2026)</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
        <li>A autodistribuição do ClickMassa está desligada para os quatro vendedores.</li>
        <li>A Fila automática está ligada e transfere os leads sem dono.</li>
        <li>
          Os leads desta tela vêm dos avisos do ClickMassa em tempo quase real, então o que aparece
          aqui chega logo depois de acontecer.
        </li>
      </ul>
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
// Se ninguém está no horário, vale a cobertura fora do expediente (sem pausa vigente).
const cobrindo = (v: Vendedor) =>
  !!v.cobre_fora_expediente && !(v.pausado_ate && new Date(v.pausado_ate) > new Date());
function ordenarFila(vs: Vendedor[]) {
  const normal = vs.filter(disponivel);
  return (normal.length ? normal : vs.filter(cobrindo)).sort((a, b) => {
    if (!a.ultimo_lead_at !== !b.ultimo_lead_at) return a.ultimo_lead_at ? 1 : -1;
    const d = (a.ultimo_lead_at ?? "").localeCompare(b.ultimo_lead_at ?? "");
    return d || a.id - b.id;
  });
}

function badgeOrigem(h: Historico) {
  const origem = (h.origem ?? "").toLowerCase();
  // A fila automática grava status "Distribuído": por isso ela é checada antes da IA.
  if (origem.startsWith("fila autom"))
    return <Badge className="bg-teal-600 text-white hover:bg-teal-600">Fila automática</Badge>;
  if (origem === "ia" || h.status === "Distribuído")
    return (
      <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Distribuído (IA)</Badge>
    );
  if (origem.startsWith("autodistribui"))
    return (
      <Badge className="bg-violet-600 text-white hover:bg-violet-600">
        Autodistribuição (ClickMassa)
      </Badge>
    );
  if (origem.startsWith("depart"))
    return <Badge className="bg-amber-500 text-white hover:bg-amber-500">Departamento</Badge>;
  return <Badge className="bg-sky-600 text-white hover:bg-sky-600">{h.origem ?? "Externo"}</Badge>;
}

const selectCls =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground";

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

  const lista = vendedores.data ?? [];
  const fila = ordenarFila([...lista]);

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
        <Button asChild variant="outline" size="sm">
          <Link to="/app">
            <ArrowLeft className="mr-1 size-4" /> Voltar aos Módulos
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Fila de Leads</h1>
          <p className="text-sm text-muted-foreground">
            Fila única de distribuição, alimentada pela IA e pelos vendedores.
          </p>
        </div>
        <Tabs defaultValue="externo">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="externo">Lead Externo</TabsTrigger>
            <TabsTrigger value="equipe">Equipe</TabsTrigger>
            <TabsTrigger value="historico">Histórico</TabsTrigger>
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
          <TabsContent value="historico">
            <HistoricoTab rows={historico.data ?? []} loading={historico.isLoading} />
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
    <Card className="space-y-4 p-5">
      <p className="text-sm text-muted-foreground">
        Use quando você pegou um lead por fora (WhatsApp direto, indicação). Você vai pro final da
        fila.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="fila-vendedor">Vendedor</Label>
        <select
          id="fila-vendedor"
          className={selectCls}
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
        >
          <option value="">Selecione…</option>
          {ativos.map((v) => (
            <option key={v.id} value={v.cm_user_id}>
              {v.nome}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="fila-nome">Nome do lead</Label>
        <Input id="fila-nome" value={nome} onChange={(e) => setNome(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="fila-tel">Telefone do lead</Label>
        <Input
          id="fila-tel"
          type="tel"
          inputMode="tel"
          value={telefone}
          onChange={(e) => setTelefone(e.target.value)}
        />
      </div>
      <Button
        className="w-full"
        disabled={!pronto || registrar.isPending}
        onClick={() => registrar.mutate()}
      >
        Registrar e ir pro fim da fila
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

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <p className="text-sm font-medium text-foreground">
          {fila.length ? (
            <>Próximo → {fila.map((v) => v.nome).join(" → ")}</>
          ) : (
            "Nenhum vendedor ativo na fila."
          )}
        </p>
      </Card>
      <ComoFunciona />
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setAberto(true)}>
          <Plus className="mr-1 size-4" /> Adicionar vendedor
        </Button>
      </div>
      {loading ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}
      {lista.map((v) => (
        <Card key={v.id} className="flex items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{v.nome}</span>
              {posicao.get(v.id) ? (
                <Badge variant={posicao.get(v.id) === 1 ? "default" : "secondary"}>
                  {posicao.get(v.id) === 1 ? "Próximo" : `${posicao.get(v.id)}º`}
                </Badge>
              ) : null}
              {v.usar_horario && v.forcar_ativo ? (
                <Badge className="bg-amber-500 text-white hover:bg-amber-500">
                  Plantão fora do horário
                </Badge>
              ) : null}
              {v.cobre_fora_expediente ? (
                <Badge variant="outline">Cobre fora do expediente</Badge>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{situacao(v)}</p>
            <p className="text-xs text-muted-foreground">
              Último lead: {v.ultimo_lead_at ? fmt(v.ultimo_lead_at) : "—"}
            </p>
            <button
              type="button"
              className="mt-1 flex items-center gap-1 text-left text-xs text-primary hover:underline"
              onClick={() => setEditarHorario(v)}
            >
              <Clock className="size-3 shrink-0" />
              {v.usar_horario ? resumoHorarios(v.horarios ?? null) : "Sem horário programado"}
            </button>
          </div>
          <div className="flex flex-col items-center gap-1">
            <Switch
              checked={disponivel(v)}
              disabled={toggle.isPending}
              onCheckedChange={() => toggle.mutate(v)}
              aria-label={`${disponivel(v) ? "Parar de receber" : "Receber leads"}: ${v.nome}`}
            />
            <span className="text-[10px] leading-tight text-muted-foreground">
              {disponivel(v) ? "Recebendo" : "Parado"}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remover ${v.nome}`}
            onClick={() => setRemover(v)}
          >
            <Trash2 className="size-4" />
          </Button>
        </Card>
      ))}
      {!loading && lista.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum vendedor cadastrado.</p>
      ) : null}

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

function HistoricoTab({ rows, loading }: { rows: Historico[]; loading: boolean }) {
  if (loading) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (!rows.length) return <p className="text-sm text-muted-foreground">Nenhum lead registrado.</p>;
  return (
    <div className="space-y-3">
      {rows.map((h) => (
        <Card key={h.id} className="space-y-1 p-4">
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium text-foreground">{h.nome_lead || "Sem nome"}</span>
            {badgeOrigem(h)}
          </div>
          <p className="text-sm text-muted-foreground">
            {h.telefone || "—"} · {h.vendedor_nome || "—"}
          </p>
          <p className="text-xs text-muted-foreground">{fmt(h.created_at)}</p>
        </Card>
      ))}
    </div>
  );
}
