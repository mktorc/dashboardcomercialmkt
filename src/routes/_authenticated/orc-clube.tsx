import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, Download, ExternalLink, Pencil, Search, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase as typedClient } from "@/integrations/supabase/client";
import { guardPage } from "@/lib/roles";

// Tabelas do ORC Clube (sql-para-gravar/orc_clube.sql) ainda não estão em types.ts: cliente sem tipos.
const supabase = typedClient as unknown as SupabaseClient;

export const Route = createFileRoute("/_authenticated/orc-clube")({
  head: () => ({
    meta: [
      { title: "ORC Clube | Orlando Rent Car Analytics" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  beforeLoad: () => guardPage("orc-clube"),
  component: OrcClubePage,
});

type Toque = { canal?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string };
type Status = "recebida" | "em_contato" | "locacao_confirmada" | "invalida";
type Participante = {
  id: string;
  codigo: string;
  nome: string;
  whatsapp: string;
  email: string | null;
  vinculo: "ja_alugou" | "reserva_futura";
  reserva_ref: string | null;
  novidades: boolean;
  origem: string | null;
  first_touch: Toque | null;
  last_touch: Toque | null;
  aceite_regulamento_at: string;
  envios: number;
  created_at: string;
};
type Indicacao = {
  id: string;
  participant_id: string;
  nome: string;
  telefone: string;
  periodo_viagem: string | null;
  status: Status;
  motivo_invalidacao: string | null;
  locacao_data: string | null;
  locacao_valor: number | null;
  trimestre: string | null;
  premio_liberado_at: string | null;
  observacao: string | null;
  origem: string | null;
  created_at: string;
  status_at: string;
};

const STATUS: Record<Status, { rotulo: string; cls: string }> = {
  recebida: {
    rotulo: "Recebida",
    cls: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  em_contato: {
    rotulo: "Em contato",
    cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  locacao_confirmada: {
    rotulo: "Locação confirmada",
    cls: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  invalida: {
    rotulo: "Inválida",
    cls: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
};
const MOTIVOS = [
  "Já era cliente da ORC",
  "Contato já indicado",
  "Auto-indicação",
  "Dados incorretos ou incompletos",
  "Não fechou a locação",
  "Outro",
];
const PREMIOS = [
  "Diária grátis (até US$ 40)",
  "Voucher de combustível (US$ 40)",
  "Voucher de pedágio (US$ 25)",
  "Upgrade de categoria (até US$ 70)",
];

const TODOS = "__todos";
const trimestreDe = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-T${Math.floor(d.getMonth() / 3) + 1}`;
};
const dataBR = (iso: string | null) =>
  iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("pt-BR") : "";
const dataHoraBR = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
const tel = (d: string) => `+${d}`;
const mesBR = (v: string | null) => {
  if (!v) return "";
  const [a, m] = v.split("-").map(Number);
  return new Date(a!, m! - 1, 1)
    .toLocaleDateString("pt-BR", { month: "short", year: "numeric" })
    .replace(".", "");
};
const VINCULO = { ja_alugou: "Já alugou", reserva_futura: "Reserva futura" } as const;

async function carregar() {
  const pegar = async <T,>(tabela: string, cols: string) => {
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from(tabela)
        .select(cols)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (error) throw new Error(`${tabela}: ${error.message}`);
      out.push(...((data ?? []) as T[]));
      if (!data || data.length < 1000) return out;
    }
  };
  const [participantes, indicacoes] = await Promise.all([
    pegar<Participante>(
      "clube_participants",
      "id, codigo, nome, whatsapp, email, vinculo, reserva_ref, novidades, origem, first_touch, last_touch, aceite_regulamento_at, envios, created_at",
    ),
    pegar<Indicacao>(
      "clube_referrals",
      "id, participant_id, nome, telefone, periodo_viagem, status, motivo_invalidacao, locacao_data, locacao_valor, trimestre, premio_liberado_at, observacao, origem, created_at, status_at",
    ),
  ]);
  return { participantes, indicacoes };
}

function baixarCsv(nome: string, linhas: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "﻿" + linhas.map((l) => l.map(esc).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

function StatusBadge({ s }: { s: Status }) {
  return (
    <Badge variant="outline" className={cn("shrink-0 font-medium", STATUS[s].cls)}>
      {STATUS[s].rotulo}
    </Badge>
  );
}

function OrcClubePage() {
  const q = useQuery({ queryKey: ["orc-clube"], queryFn: carregar, refetchInterval: 60_000 });
  const [aba, setAba] = useState("indicacoes");
  const [busca, setBusca] = useState("");
  const [status, setStatus] = useState<string>(TODOS);
  const [origem, setOrigem] = useState<string>(TODOS);
  const [trimestre, setTrimestre] = useState<string>(TODOS);
  const [editando, setEditando] = useState<Indicacao | null>(null);

  const dados = q.data;
  const porId = useMemo(() => new Map((dados?.participantes ?? []).map((p) => [p.id, p])), [dados]);
  const confirmadasPor = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of dados?.indicacoes ?? [])
      if (i.status === "locacao_confirmada")
        m.set(i.participant_id, (m.get(i.participant_id) ?? 0) + 1);
    return m;
  }, [dados]);

  const origens = useMemo(
    () =>
      [
        ...new Set([
          ...(dados?.participantes ?? []).map((p) => p.origem ?? "direto"),
          ...(dados?.indicacoes ?? []).map((i) => i.origem ?? "direto"),
        ]),
      ].sort(),
    [dados],
  );
  const trimestres = useMemo(() => {
    const s = new Set<string>([trimestreDe(new Date().toISOString())]);
    for (const i of dados?.indicacoes ?? []) {
      s.add(trimestreDe(i.created_at));
      if (i.trimestre) s.add(i.trimestre);
    }
    return [...s].sort().reverse();
  }, [dados]);

  const termo = busca.trim().toLowerCase();
  const termoDig = termo.replace(/\D/g, "");
  const indicacoes = useMemo(
    () =>
      (dados?.indicacoes ?? []).filter((i) => {
        const p = porId.get(i.participant_id);
        if (status !== TODOS && i.status !== status) return false;
        if (origem !== TODOS && (i.origem ?? "direto") !== origem) return false;
        if (trimestre !== TODOS && trimestreDe(i.created_at) !== trimestre) return false;
        if (!termo) return true;
        return (
          i.nome.toLowerCase().includes(termo) ||
          (!!termoDig && i.telefone.includes(termoDig)) ||
          !!p?.nome.toLowerCase().includes(termo) ||
          !!p?.codigo.toLowerCase().includes(termo) ||
          (!!termoDig && !!p?.whatsapp.includes(termoDig))
        );
      }),
    [dados, porId, status, origem, trimestre, termo, termoDig],
  );
  const participantes = useMemo(
    () =>
      (dados?.participantes ?? []).filter((p) => {
        if (origem !== TODOS && (p.origem ?? "direto") !== origem) return false;
        if (trimestre !== TODOS && trimestreDe(p.created_at) !== trimestre) return false;
        if (!termo) return true;
        return (
          p.nome.toLowerCase().includes(termo) ||
          p.codigo.toLowerCase().includes(termo) ||
          !!p.email?.includes(termo) ||
          (!!termoDig && p.whatsapp.includes(termoDig))
        );
      }),
    [dados, origem, trimestre, termo, termoDig],
  );

  const total = dados?.indicacoes.length ?? 0;
  const conf = dados?.indicacoes.filter((i) => i.status === "locacao_confirmada").length ?? 0;

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <Button asChild variant="outline" size="sm">
          <Link to="/app">
            <ArrowLeft className="mr-1 size-4" /> Voltar aos Módulos
          </Link>
        </Button>
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">ORC Clube</h1>
            <p className="text-sm text-muted-foreground">
              Inscrições e indicações que chegam pela LP do programa de indicação.
            </p>
          </div>
        </header>

        {q.isError && (
          <Card className="border-destructive/40 p-4 text-sm text-destructive">
            Não foi possível carregar os dados: {(q.error as Error).message}. Se as tabelas ainda
            não existem, rode <code>sql-para-gravar/orc_clube.sql</code> no Supabase.
          </Card>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi rotulo="Participantes" valor={dados?.participantes.length} />
          <Kpi rotulo="Indicações" valor={total} />
          <Kpi rotulo="Locações confirmadas" valor={conf} />
          <Kpi
            rotulo="Indicações que viraram locação"
            valor={total ? `${((conf / total) * 100).toFixed(1)}%` : "—"}
            dica="Locações confirmadas ÷ todas as indicações"
          />
        </div>

        <Card className="flex flex-wrap items-end gap-3 p-3">
          <div className="min-w-[200px] flex-1 space-y-1">
            <Label htmlFor="busca" className="text-xs">
              Buscar
            </Label>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                id="busca"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Nome, telefone, e-mail ou código ORC-"
                className="pl-8"
              />
            </div>
          </div>
          <Filtro
            rotulo="Status"
            valor={status}
            onChange={setStatus}
            opcoes={Object.entries(STATUS).map(([v, s]) => [v, s.rotulo])}
          />
          <Filtro
            rotulo="Origem"
            valor={origem}
            onChange={setOrigem}
            opcoes={origens.map((o) => [o, o])}
          />
          <Filtro
            rotulo="Trimestre do registro"
            valor={trimestre}
            onChange={setTrimestre}
            opcoes={trimestres.map((t) => [t, t])}
          />
        </Card>

        <Tabs value={aba} onValueChange={setAba}>
          <TabsList className="grid h-11 w-full grid-cols-4">
            <TabsTrigger value="indicacoes" className="h-9">
              Indicações
            </TabsTrigger>
            <TabsTrigger value="participantes" className="h-9">
              Participantes
            </TabsTrigger>
            <TabsTrigger value="top" className="h-9">
              <span className="sm:hidden">Top</span>
              <span className="hidden sm:inline">Top Indicador</span>
            </TabsTrigger>
            <TabsTrigger value="origens" className="h-9">
              Origens
            </TabsTrigger>
          </TabsList>

          <TabsContent value="indicacoes" className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                {q.isLoading ? "Carregando…" : `${indicacoes.length} indicações`}
              </p>
              <Button
                variant="outline"
                size="sm"
                disabled={!indicacoes.length}
                onClick={() =>
                  baixarCsv(`orc-clube-indicacoes-${new Date().toISOString().slice(0, 10)}.csv`, [
                    [
                      "registrada_em",
                      "indicado",
                      "telefone_indicado",
                      "viagem",
                      "status",
                      "motivo_invalidacao",
                      "locacao_data",
                      "locacao_valor_usd",
                      "trimestre_apuracao",
                      "premio_liberado_em",
                      "origem",
                      "codigo_indicador",
                      "indicador",
                      "whatsapp_indicador",
                      "email_indicador",
                      "observacao",
                    ],
                    ...indicacoes.map((i) => {
                      const p = porId.get(i.participant_id);
                      return [
                        dataHoraBR(i.created_at),
                        i.nome,
                        tel(i.telefone),
                        i.periodo_viagem,
                        STATUS[i.status].rotulo,
                        i.motivo_invalidacao,
                        i.locacao_data,
                        i.locacao_valor,
                        i.trimestre,
                        i.premio_liberado_at,
                        i.origem,
                        p?.codigo,
                        p?.nome,
                        p ? tel(p.whatsapp) : "",
                        p?.email,
                        i.observacao,
                      ];
                    }),
                  ])
                }
              >
                <Download className="mr-1 size-4" /> Exportar CSV
              </Button>
            </div>
            <div className="space-y-2">
              {indicacoes.map((i) => {
                const p = porId.get(i.participant_id);
                return (
                  <Card key={i.id} className="flex flex-wrap items-start gap-3 p-3 sm:flex-nowrap">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">{i.nome}</span>
                        <StatusBadge s={i.status} />
                        {i.periodo_viagem && (
                          <span className="text-xs text-muted-foreground">
                            viagem {mesBR(i.periodo_viagem)}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        <a
                          className="underline-offset-2 hover:underline"
                          href={`https://wa.me/${i.telefone}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {tel(i.telefone)}
                        </a>{" "}
                        · registrada em {dataHoraBR(i.created_at)} · origem {i.origem ?? "direto"}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Indicada por <span className="text-foreground">{p?.nome ?? "—"}</span> (
                        {p?.codigo}) · {p ? tel(p.whatsapp) : ""}
                      </p>
                      {i.status === "invalida" && i.motivo_invalidacao && (
                        <p className="text-sm text-rose-700 dark:text-rose-300">
                          Motivo: {i.motivo_invalidacao}
                        </p>
                      )}
                      {i.status === "locacao_confirmada" && (
                        <p className="text-sm text-emerald-700 dark:text-emerald-300">
                          Locação em {dataBR(i.locacao_data) || "—"}
                          {i.locacao_valor != null &&
                            ` · US$ ${Number(i.locacao_valor).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`}
                          {i.trimestre && ` · ${i.trimestre}`}
                          {i.premio_liberado_at
                            ? ` · prêmio liberado em ${dataBR(i.premio_liberado_at)}`
                            : " · prêmio a liberar"}
                        </p>
                      )}
                      {i.observacao && (
                        <p className="text-sm italic text-muted-foreground">{i.observacao}</p>
                      )}
                    </div>
                    <Button variant="outline" size="sm" onClick={() => setEditando(i)}>
                      <Pencil className="mr-1 size-4" /> Atualizar
                    </Button>
                  </Card>
                );
              })}
              {!q.isLoading && !indicacoes.length && (
                <Card className="p-6 text-center text-sm text-muted-foreground">
                  Nenhuma indicação com esses filtros.
                </Card>
              )}
            </div>
          </TabsContent>

          <TabsContent value="participantes" className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">{participantes.length} participantes</p>
              <Button
                variant="outline"
                size="sm"
                disabled={!participantes.length}
                onClick={() =>
                  baixarCsv(
                    `orc-clube-participantes-${new Date().toISOString().slice(0, 10)}.csv`,
                    [
                      [
                        "inscrito_em",
                        "codigo",
                        "nome",
                        "whatsapp",
                        "email",
                        "vinculo",
                        "reserva",
                        "novidades",
                        "envios",
                        "indicacoes",
                        "locacoes_confirmadas",
                        "origem_first_touch",
                        "utm_campaign_first",
                        "origem_last_touch",
                        "utm_campaign_last",
                        "aceite_regulamento_em",
                      ],
                      ...participantes.map((p) => [
                        dataHoraBR(p.created_at),
                        p.codigo,
                        p.nome,
                        tel(p.whatsapp),
                        p.email,
                        VINCULO[p.vinculo],
                        p.reserva_ref,
                        p.novidades ? "sim" : "não",
                        p.envios,
                        dados?.indicacoes.filter((i) => i.participant_id === p.id).length,
                        confirmadasPor.get(p.id) ?? 0,
                        p.first_touch?.canal ?? p.origem,
                        p.first_touch?.utm_campaign,
                        p.last_touch?.canal,
                        p.last_touch?.utm_campaign,
                        dataHoraBR(p.aceite_regulamento_at),
                      ]),
                    ],
                  )
                }
              >
                <Download className="mr-1 size-4" /> Exportar CSV
              </Button>
            </div>
            <div className="space-y-2">
              {participantes.map((p) => {
                const n = dados?.indicacoes.filter((i) => i.participant_id === p.id).length ?? 0;
                const c = confirmadasPor.get(p.id) ?? 0;
                return (
                  <Card key={p.id} className="space-y-1 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{p.nome}</span>
                      <Badge variant="outline" className="font-mono">
                        {p.codigo}
                      </Badge>
                      <span className="text-xs text-muted-foreground">{VINCULO[p.vinculo]}</span>
                      {p.reserva_ref && (
                        <span className="text-xs text-muted-foreground">
                          · reserva {p.reserva_ref}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      <a
                        className="underline-offset-2 hover:underline"
                        href={`https://wa.me/${p.whatsapp}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {tel(p.whatsapp)}
                      </a>{" "}
                      {p.email ? ` · ${p.email}` : ""} · inscrito em {dataHoraBR(p.created_at)} · origem{" "}
                      {p.origem ?? "direto"}
                    </p>
                    <p className="text-sm">
                      {n} {n === 1 ? "indicação" : "indicações"} · {c} com locação
                      {c > 0 && (
                        <span className="text-muted-foreground">
                          {" "}
                          · prêmios: {PREMIOS.slice(0, Math.min(c, PREMIOS.length)).join(" + ")}
                        </span>
                      )}
                      {c > PREMIOS.length && (
                        <span className="text-amber-700 dark:text-amber-300">
                          {" "}
                          · passou do 4º degrau (ver regulamento)
                        </span>
                      )}
                    </p>
                  </Card>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="top">
            <TopIndicador dados={dados} trimestres={trimestres} />
          </TabsContent>

          <TabsContent value="origens">
            <Origens
              participantes={participantes}
              indicacoes={
                dados?.indicacoes.filter((i) =>
                  participantes.some((p) => p.id === i.participant_id),
                ) ?? []
              }
            />
          </TabsContent>
        </Tabs>
      </main>
      {editando && <EditarIndicacao i={editando} onClose={() => setEditando(null)} />}
    </div>
  );
}

function Kpi({
  rotulo,
  valor,
  dica,
}: {
  rotulo: string;
  valor: number | string | undefined;
  dica?: string;
}) {
  return (
    <Card className="p-3" title={dica}>
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <p className="text-2xl font-semibold tabular-nums text-foreground">{valor ?? "—"}</p>
    </Card>
  );
}

function Filtro({
  rotulo,
  valor,
  onChange,
  opcoes,
}: {
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  opcoes: [string, string][];
}) {
  return (
    <div className="min-w-[160px] space-y-1">
      <Label className="text-xs">{rotulo}</Label>
      <Select value={valor} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todos</SelectItem>
          {opcoes.map(([v, r]) => (
            <SelectItem key={v} value={v}>
              {r}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function TopIndicador({
  dados,
  trimestres,
}: {
  dados: Awaited<ReturnType<typeof carregar>> | undefined;
  trimestres: string[];
}) {
  const [t, setT] = useState(trimestres[0] ?? "");
  const ranking = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of dados?.indicacoes ?? [])
      if (i.status === "locacao_confirmada" && i.trimestre === t)
        m.set(i.participant_id, (m.get(i.participant_id) ?? 0) + 1);
    return [...m.entries()]
      .map(([id, n]) => ({ p: dados?.participantes.find((x) => x.id === id), n }))
      .sort((a, b) => b.n - a.n);
  }, [dados, t]);
  const lider = ranking[0];
  const empate = lider && ranking.filter((r) => r.n === lider.n).length > 1;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[160px] space-y-1">
          <Label className="text-xs">Trimestre de apuração (data da locação)</Label>
          <Select value={t} onValueChange={setT}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {trimestres.map((x) => (
                <SelectItem key={x} value={x}>
                  {x}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="pb-2 text-sm text-muted-foreground">
          Mínimo de 3 locações confirmadas no trimestre. Prêmio: ingressos para os 4 parques (ref.
          US$ 399).
        </p>
      </div>
      {!ranking.length && (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          Nenhuma locação confirmada por indicação neste trimestre.
        </Card>
      )}
      {ranking.map((r, k) => {
        const elegivel = r.n >= 3;
        return (
          <Card
            key={r.p?.id ?? k}
            className={cn(
              "flex items-center gap-3 p-3",
              k === 0 && elegivel && "border-emerald-500/50",
            )}
          >
            <span className="w-6 text-center text-sm font-semibold tabular-nums text-muted-foreground">
              {k + 1}º
            </span>
            {k === 0 && elegivel && <Trophy className="size-4 text-emerald-600" />}
            <div className="min-w-0 flex-1">
              <p className="font-medium text-foreground">
                {r.p?.nome}{" "}
                <span className="font-mono text-xs text-muted-foreground">{r.p?.codigo}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {r.p ? `+${r.p.whatsapp}${r.p.email ? ` · ${r.p.email}` : ""}` : ""}
              </p>
            </div>
            <span className="tabular-nums text-foreground">{r.n} locações</span>
            <Badge
              variant="outline"
              className={
                elegivel ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-300" : ""
              }
            >
              {elegivel ? "Elegível" : `Faltam ${3 - r.n}`}
            </Badge>
          </Card>
        );
      })}
      {empate && lider!.n >= 3 && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          Há empate na primeira posição: o critério de desempate precisa estar no regulamento.
        </p>
      )}
    </div>
  );
}

function Origens({
  participantes,
  indicacoes,
}: {
  participantes: Participante[];
  indicacoes: Indicacao[];
}) {
  const linhas = useMemo(() => {
    const m = new Map<string, { inscritos: number; indicacoes: number; locacoes: number }>();
    const pega = (o: string) =>
      m.get(o) ?? (m.set(o, { inscritos: 0, indicacoes: 0, locacoes: 0 }), m.get(o)!);
    for (const p of participantes) pega(p.origem ?? "direto").inscritos++;
    const origemDe = new Map(participantes.map((p) => [p.id, p.origem ?? "direto"]));
    for (const i of indicacoes) {
      const o = pega(origemDe.get(i.participant_id) ?? "direto");
      o.indicacoes++;
      if (i.status === "locacao_confirmada") o.locacoes++;
    }
    return [...m.entries()].sort((a, b) => b[1].inscritos - a[1].inscritos);
  }, [participantes, indicacoes]);
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="p-3 font-medium">Origem do participante (first-touch)</th>
            <th className="p-3 text-right font-medium">Inscritos</th>
            <th className="p-3 text-right font-medium">Indicações</th>
            <th className="p-3 text-right font-medium">Locações</th>
            <th className="p-3 text-right font-medium">Indicações → locação</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map(([o, v]) => (
            <tr key={o} className="border-t">
              <td className="p-3 text-foreground">{o}</td>
              <td className="p-3 text-right tabular-nums">{v.inscritos}</td>
              <td className="p-3 text-right tabular-nums">{v.indicacoes}</td>
              <td className="p-3 text-right tabular-nums">{v.locacoes}</td>
              <td className="p-3 text-right tabular-nums">
                {v.indicacoes ? `${((v.locacoes / v.indicacoes) * 100).toFixed(1)}%` : "—"}
              </td>
            </tr>
          ))}
          {!linhas.length && (
            <tr>
              <td colSpan={5} className="p-6 text-center text-muted-foreground">
                Sem inscrições com esses filtros.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="border-t p-3 text-xs text-muted-foreground">
        Para o custo por inscrição, cruze os inscritos de cada origem (utm_source / utm_medium) com
        o investimento da campanha na aba de Marketing.
      </p>
    </Card>
  );
}

function EditarIndicacao({ i, onClose }: { i: Indicacao; onClose: () => void }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>(i.status);
  const motivoInicial = i.motivo_invalidacao ?? "";
  const [motivo, setMotivo] = useState(
    MOTIVOS.includes(motivoInicial) ? motivoInicial : motivoInicial ? "Outro" : "",
  );
  const [motivoOutro, setMotivoOutro] = useState(
    MOTIVOS.includes(motivoInicial) ? "" : motivoInicial,
  );
  const [locData, setLocData] = useState(i.locacao_data ?? "");
  const [locValor, setLocValor] = useState(i.locacao_valor != null ? String(i.locacao_valor) : "");
  const [premio, setPremio] = useState(i.premio_liberado_at ?? "");
  const [obs, setObs] = useState(i.observacao ?? "");

  const motivoFinal = motivo === "Outro" ? motivoOutro.trim() : motivo;
  const salvar = useMutation({
    mutationFn: async () => {
      if (status === "invalida" && !motivoFinal)
        throw new Error("Informe o motivo da invalidação.");
      if (status === "locacao_confirmada" && !locData)
        throw new Error("Informe a data da locação (define o trimestre de apuração).");
      const valor = locValor.trim() ? Number(locValor.replace(",", ".")) : null;
      if (valor != null && !Number.isFinite(valor)) throw new Error("Valor da locação inválido.");
      const { error } = await supabase
        .from("clube_referrals")
        .update({
          status,
          motivo_invalidacao: status === "invalida" ? motivoFinal : null,
          locacao_data: status === "locacao_confirmada" ? locData : null,
          locacao_valor: status === "locacao_confirmada" ? valor : null,
          premio_liberado_at: status === "locacao_confirmada" && premio ? premio : null,
          observacao: obs.trim() || null,
        })
        .eq("id", i.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Indicação atualizada");
      qc.invalidateQueries({ queryKey: ["orc-clube"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{i.nome}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <a
            className="inline-flex items-center gap-1 text-sm text-primary underline-offset-2 hover:underline"
            href={`https://wa.me/${i.telefone}`}
            target="_blank"
            rel="noreferrer"
          >
            +{i.telefone} <ExternalLink className="size-3" />
          </a>
          <div className="space-y-1">
            <Label>Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as Status)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(STATUS).map(([v, s]) => (
                  <SelectItem key={v} value={v}>
                    {s.rotulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {status === "invalida" && (
            <div className="space-y-2">
              <Label>Motivo</Label>
              <Select value={motivo} onValueChange={setMotivo}>
                <SelectTrigger>
                  <SelectValue placeholder="Escolha o motivo" />
                </SelectTrigger>
                <SelectContent>
                  {MOTIVOS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {motivo === "Outro" && (
                <Input
                  value={motivoOutro}
                  onChange={(e) => setMotivoOutro(e.target.value)}
                  placeholder="Descreva o motivo"
                />
              )}
            </div>
          )}
          {status === "locacao_confirmada" && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="loc-data">Data da locação</Label>
                <Input
                  id="loc-data"
                  type="date"
                  value={locData}
                  onChange={(e) => setLocData(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="loc-valor">Valor líquido (US$)</Label>
                <Input
                  id="loc-valor"
                  inputMode="decimal"
                  value={locValor}
                  onChange={(e) => setLocValor(e.target.value)}
                  placeholder="0,00"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <Label htmlFor="premio">Prêmio liberado em</Label>
                <Input
                  id="premio"
                  type="date"
                  value={premio}
                  onChange={(e) => setPremio(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Prazo: até 30 dias corridos após a locação. O prêmio vale 6 meses a partir desta
                  data.
                </p>
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="obs">Observação interna</Label>
            <Textarea id="obs" value={obs} onChange={(e) => setObs(e.target.value)} rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => salvar.mutate()} disabled={salvar.isPending}>
            {salvar.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
