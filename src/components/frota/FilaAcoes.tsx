import { useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  ArrowUpCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Pencil,
  MessageCircle,
  PhoneCall,
  Repeat,
  Truck,
  UserCheck,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { TRANSFER_HOURS, type FrotaVehicle, type Region } from "@/lib/frota";
import { REGION_COLOR } from "@/lib/frota-config";
import { carName } from "@/lib/frota-sugestao";
import type { Action, ActionOption, ActionType, Bucket } from "@/lib/frota-acoes";
import {
  countdown,
  describeAction,
  isLatePickup,
  fmtDia,
  type MiniTimeline,
  type ResInfo,
} from "@/lib/frota-texto";
import { URG } from "@/components/frota/shared";
import { isUpgradeAction, whatsappText, type PlanChange } from "@/lib/frota-extras";

export type { ResInfo };

export const TYPE: Record<ActionType, { verb: string; icon: typeof Truck; cls: string }> = {
  transferir: { verb: "Transferir", icon: Truck, cls: "bg-sky-600 text-white hover:bg-sky-600" },
  trocar: {
    verb: "Trocar carro",
    icon: Repeat,
    cls: "bg-emerald-600 text-white hover:bg-emerald-600",
  },
  upgrade: {
    verb: "Dar upgrade",
    icon: ArrowUpCircle,
    cls: "bg-violet-600 text-white hover:bg-violet-600",
  },
  sem_solucao: {
    verb: "Sem solução",
    icon: PhoneCall,
    cls: "bg-red-600 text-white hover:bg-red-600",
  },
};

/** Tipo mostrado na tela: troca numa reserva sem carro é "atribuir". */
export type ActionKind = ActionType | "atribuir";
export const kindOf = (a: Pick<Action, "type" | "currentVehicle">): ActionKind =>
  a.type === "trocar" && a.currentVehicle == null ? "atribuir" : a.type;
export const KIND: Record<ActionKind, (typeof TYPE)[ActionType]> = {
  transferir: TYPE.transferir,
  trocar: TYPE.trocar,
  atribuir: {
    verb: "Atribuir carro",
    icon: UserCheck,
    cls: "bg-amber-500 text-black hover:bg-amber-500",
  },
  upgrade: TYPE.upgrade,
  sem_solucao: TYPE.sem_solucao,
};

/** Borda do cartão e cor do ícone no filtro: a cor do tipo se lê de longe, sem abrir o cartão. */
const KIND_TONE: Record<ActionKind, { border: string; icon: string }> = {
  transferir: { border: "border-sky-600/45", icon: "text-sky-400" },
  trocar: { border: "border-emerald-600/45", icon: "text-emerald-400" },
  atribuir: { border: "border-amber-500/55", icon: "text-amber-400" },
  upgrade: { border: "border-violet-600/45", icon: "text-violet-400" },
  sem_solucao: { border: "border-red-600/70", icon: "text-red-400" },
};

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Instrução copiada");
  } catch {
    toast.error("Não foi possível copiar");
  }
}

const colorOf = (r: Region | null) => (r ? REGION_COLOR[r] : "#64748b");

/** "de Miami → para Orlando" — sempre de onde o carro está para onde precisa estar. */
function Rota({ from, to }: { from: Region | null; to: Region | null }) {
  return (
    <span className="flex items-center gap-1 whitespace-nowrap text-xs">
      <span className="text-muted-foreground">de</span>
      <span className="font-medium" style={{ color: colorOf(from) }}>
        {from ?? "sem carro"}
      </span>
      <ArrowRight className="size-3" />
      <span className="text-muted-foreground">para</span>
      <span className="font-medium" style={{ color: colorOf(to) }}>
        {to ?? "?"}
      </span>
      {from && from === to && <span className="text-muted-foreground">(já está lá)</span>}
    </span>
  );
}

function CarroTroca({ orig, novo }: { orig: FrotaVehicle | null; novo: FrotaVehicle }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {orig ? (
        <span className="rounded border border-border px-2 py-1 text-muted-foreground line-through opacity-70">
          {carName(orig)} · {orig.class_label ?? "—"}
        </span>
      ) : (
        <span className="rounded border border-dashed border-border px-2 py-1 text-muted-foreground">
          sem carro
        </span>
      )}
      <ArrowRight className="size-3.5" />
      <span className="rounded border border-emerald-500/60 bg-emerald-500/15 px-2 py-1 font-semibold text-emerald-300">
        {carName(novo)} · {novo.class_label ?? "—"}
      </span>
    </div>
  );
}

const curto = (ms: number) =>
  new Date(ms)
    .toLocaleString("pt-BR", {
      timeZone: "America/New_York",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
    .replace(/,/g, "");

/** [reserva anterior] → [viagem] → [próxima reserva], com a cor da cidade. */
export function MiniLinhaTempo({ m }: { m: MiniTimeline }) {
  const travelColor = m.travel ? URG[m.travel.urgency].color : null;
  return (
    <div className="flex flex-wrap items-stretch gap-1 text-[11px]">
      {m.prev ? (
        <div
          className="rounded px-2 py-1 text-white"
          style={{ background: colorOf(m.prev.region) }}
        >
          <div className="font-semibold">Reserva anterior {m.prev.reservationId}</div>
          <div>
            devolução em {m.prev.region ?? m.prev.location ?? "?"} {curto(m.prev.at)}
          </div>
        </div>
      ) : (
        <div
          className="rounded border-2 border-dashed px-2 py-1"
          style={{ borderColor: colorOf(m.parkedAt) }}
        >
          parado em {m.parkedAt ?? "?"}
        </div>
      )}
      {m.travel && travelColor ? (
        <div
          className="flex min-w-24 flex-col justify-center rounded border px-2 py-1 font-semibold"
          style={{ borderColor: travelColor, background: `${travelColor}33`, color: travelColor }}
        >
          <div className="flex items-center gap-1">
            {m.travel.from} <ArrowRight className="size-3" /> {m.travel.to}
          </div>
          <div className="font-normal">
            viagem {TRANSFER_HOURS}h · tempo disponível: {m.travel.hours}h
          </div>
        </div>
      ) : (
        <div className="flex items-center px-1 text-muted-foreground">
          <span className="h-0.5 w-6 bg-muted-foreground/40" />
          <span className="ml-1">mesma cidade</span>
        </div>
      )}
      <div
        className="rounded border-2 border-dashed border-white/60 px-2 py-1 text-white"
        style={{ background: `${colorOf(m.next.region)}cc` }}
      >
        <div className="font-semibold">Reserva {m.next.reservationId}</div>
        <div>
          retirada em {m.next.region ?? m.next.location ?? "?"} {curto(m.next.at)}
        </div>
      </div>
    </div>
  );
}

function OptionLine({ o }: { o: ActionOption }) {
  const T = TYPE[o.type];
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 px-2 py-1 text-xs">
      <T.icon className="size-3.5" />
      <span className="min-w-0 flex-1">{o.text}</span>
      <span className="text-muted-foreground">até {fmtDia(o.deadline)}</span>
      <Button
        size="sm"
        variant="outline"
        className="h-6 px-2 text-xs"
        onClick={() => copy(o.instruction)}
      >
        <Copy className="mr-1 size-3" /> Copiar
      </Button>
    </div>
  );
}

function Bloco({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-0.5 text-xs font-semibold">{title}</div>
      <div className="text-sm">{children}</div>
    </div>
  );
}

export function ActionCard({
  a,
  now,
  resInfo,
  onDone,
  onAdjust,
  change,
  chain,
  onApply,
}: {
  a: Action;
  now: number;
  resInfo: Map<string, ResInfo>;
  onDone: (a: Action) => void;
  /** Plano mudou desde a última visita: selo "Novo"/"Alterado". */
  change?: PlanChange | undefined;
  /** Cadeia de reescalas da qual a ação faz parte (uma linha por elo). */
  chain?: string[] | undefined;
  /** "Feito com ajuste": abre o formulário do que foi feito no lugar da sugestão. */
  onAdjust?: ((a: Action) => void) | undefined;
  /** "Aplicar no HQ": troca o carro da reserva direto no HQ. */
  onApply?: ((a: Action) => Promise<boolean>) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [alts, setAlts] = useState(false);
  const [det, setDet] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const T = KIND[kindOf(a)];
  const cd = countdown(a.deadline, now);
  const tx = describeAction(a, resInfo, now);
  const res = resInfo.get(a.reservationId);
  const wpp = whatsappText(a);
  // Dá para aplicar no HQ quando a ação muda o carro da reserva.
  const podeAplicar =
    onApply != null &&
    a.vehicle != null &&
    a.vehicle.id !== a.currentVehicle?.id &&
    (a.type === "trocar" || a.type === "upgrade" || a.type === "transferir");
  const [confirmar, setConfirmar] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const aplicar = async () => {
    if (!onApply) return;
    setAplicando(true);
    const ok = await onApply(a).catch(() => false);
    setAplicando(false);
    setConfirmar(false);
    if (ok) done();
  };

  const done = () => {
    setLeaving(true);
    setTimeout(() => onDone(a), 280);
  };

  return (
    <div
      data-action-type={a.type}
      className={`grid transition-all duration-300 ease-out ${
        leaving ? "grid-rows-[0fr] -translate-x-6 opacity-0" : "grid-rows-[1fr] opacity-100"
      }`}
    >
      <div className="overflow-hidden">
        <Card className={`mb-2 p-2 ${KIND_TONE[kindOf(a)].border}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <button
              onClick={() => setOpen((o) => !o)}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Detalhes"
            >
              {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            </button>
            <Badge className={`${T.cls} gap-1`}>
              <T.icon className="size-3.5" /> {T.verb}
            </Badge>
            {(a.transfer?.returnTripWith || a.transfer?.returnTripOf) && (
              <Badge
                variant="outline"
                className="border-sky-500/60 text-sky-400"
                title={
                  a.transfer.returnTripWith
                    ? `Na volta, o motorista traz ${carName(a.transfer.returnTripWith.vehicle)} (reserva ${a.transfer.returnTripWith.toReservation})`
                    : `Volta da viagem de quem leva ${carName(a.transfer.returnTripOf!.vehicle)} (reserva ${a.transfer.returnTripOf!.toReservation})`
                }
              >
                <ArrowLeftRight className="mr-1 size-3.5" />
                {a.transfer.returnTripWith ? "Ida (com volta)" : "Volta"}
              </Badge>
            )}
            {change && (
              <Badge
                className={
                  change === "novo"
                    ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                    : "border-violet-500/50 bg-violet-500/15 text-violet-300"
                }
              >
                {change === "novo" ? "Novo" : "Alterado"}
              </Badge>
            )}
            {isLatePickup(a, now) && (
              <Badge className="border-amber-500/50 bg-amber-500/15 text-amber-300">
                Retirada atrasada
              </Badge>
            )}
            <div className="min-w-[220px] flex-1 leading-snug">
              <button className="text-left text-sm" onClick={() => setOpen((o) => !o)}>
                {tx.headline}{" "}
                <span
                  className={`font-semibold ${cd.red ? "text-red-400" : "text-muted-foreground"}`}
                >
                  ({cd.text})
                </span>
              </button>
              <span className="flex flex-wrap items-center gap-x-2">
                <Rota from={tx.from} to={tx.to} />
                {res?.customer && (
                  <span className="truncate text-xs text-muted-foreground">· {res.customer}</span>
                )}
              </span>
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={() => copy(tx.instruction)}>
                <Copy className="mr-1 size-4" />
                <span className="hidden sm:inline">Copiar instrução</span>
              </Button>
              {wpp && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => copy(wpp)}
                  title="Copiar mensagem pronta para o motorista"
                >
                  <MessageCircle className="mr-1 size-4" />
                  <span className="hidden lg:inline">WhatsApp</span>
                </Button>
              )}
              {onAdjust && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onAdjust(a)}
                  disabled={leaving}
                  title="Fiz diferente da sugestão: registrar o que foi feito"
                >
                  <Pencil className="mr-1 size-4" />
                  <span className="hidden sm:inline">Feito com ajuste</span>
                </Button>
              )}
              <Button
                size="sm"
                onClick={() => setConfirmar(true)}
                disabled={leaving || aplicando}
                title={
                  podeAplicar
                    ? `${a.currentVehicle ? "Troca" : "Atribui"} o carro no HQ e marca como feito`
                    : undefined
                }
              >
                <Check className="mr-1 size-4" /> Feito
              </Button>
            </div>
          </div>

          {confirmar && !podeAplicar && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-sky-600/50 bg-sky-600/10 px-3 py-2 text-sm">
              <span className="flex-1">
                Marcar a reserva <b>{a.reservationId}</b> como feita?{" "}
                <span className="text-muted-foreground">
                  {a.type === "transferir"
                    ? "Nada muda no HQ: o carro já é o da reserva; é só a viagem."
                    : a.type === "sem_solucao"
                      ? "Nada muda no HQ: confirme que já falou com o cliente."
                      : "Nada muda no HQ."}
                </span>
              </span>
              <Button size="sm" variant="outline" onClick={() => setConfirmar(false)}>
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setConfirmar(false);
                  done();
                }}
              >
                Confirmar
              </Button>
            </div>
          )}

          {confirmar && podeAplicar && a.vehicle && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-emerald-600/50 bg-emerald-600/10 px-3 py-2 text-sm">
              <span className="flex-1">
                {a.currentVehicle ? "Trocar" : "Atribuir"} no HQ: reserva <b>{a.reservationId}</b> →{" "}
                <b>{carName(a.vehicle)}</b>
                {a.currentVehicle ? ` (sai ${carName(a.currentVehicle)})` : ""}
                {isUpgradeAction(a)
                  ? ` · registra upgrade grátis de ${a.fromClass} para ${a.vehicle.class_label}, mantendo o preço`
                  : ""}
                {a.type === "transferir" ? " · a viagem continua sendo feita por vocês" : ""}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirmar(false)}
                disabled={aplicando}
              >
                Cancelar
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setConfirmar(false);
                  done();
                }}
                disabled={aplicando}
                title="A troca já foi feita no HQ: só marcar como feito"
              >
                Já fiz no HQ
              </Button>
              <Button size="sm" onClick={aplicar} disabled={aplicando}>
                {aplicando ? "Aplicando…" : "Aplicar no HQ e concluir"}
              </Button>
            </div>
          )}

          {open && (
            <div className="mt-2 space-y-3 border-t pt-3">
              <Bloco title="❓ Problema">{tx.problem}</Bloco>
              <Bloco title="✅ Solução">
                <p>{tx.solution}</p>
                {(a.type === "transferir" || a.type === "sem_solucao") &&
                  a.suggestion?.upgradeNote && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Upgrade não sugerido: {a.suggestion.upgradeNote}.
                    </p>
                  )}
                {a.type === "upgrade" && a.suggestion?.upgradeLossUsd != null && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {a.suggestion.upgradeLossUsd > 0
                      ? `Deixa de faturar ~US$ ${Math.round(a.suggestion.upgradeLossUsd).toLocaleString("pt-BR")} (diferença de diária × diárias).`
                      : "Sem perda: a diária média da categoria de cima não é maior."}
                  </p>
                )}
                {tx.newCar && (
                  <div className="mt-1.5">
                    <CarroTroca orig={tx.originalCar} novo={tx.newCar} />
                  </div>
                )}
              </Bloco>
              <Bloco title="🛠 No HQ">
                <ol className="list-decimal space-y-0.5 pl-5">
                  {tx.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </Bloco>
              {chain && chain.length > 1 && (
                <Bloco title="🔗 Por que este arranjo">
                  <p className="mb-1 text-xs text-muted-foreground">
                    Esta ação faz parte de uma cadeia: olhando todas as reservas, um carro liberado
                    por uma resolve a seguinte.
                  </p>
                  <ol className="list-decimal space-y-0.5 pl-5">
                    {chain.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ol>
                </Bloco>
              )}
              <MiniLinhaTempo m={tx.mini} />

              {a.alternatives.length > 0 && (
                <div className="text-xs">
                  <button
                    className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
                    onClick={() => setAlts((x) => !x)}
                  >
                    {alts ? (
                      <ChevronDown className="size-3" />
                    ) : (
                      <ChevronRight className="size-3" />
                    )}
                    Ver outras opções ({a.alternatives.length})
                  </button>
                  {alts && (
                    <div className="mt-1 space-y-1">
                      {a.alternatives.map((o, i) => (
                        <OptionLine key={i} o={o} />
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="text-xs">
                <button
                  className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
                  onClick={() => setDet((x) => !x)}
                >
                  {det ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                  Detalhes
                </button>
                {det && (
                  <div className="mt-1 grid gap-0.5 sm:grid-cols-2">
                    <div>
                      <span className="text-muted-foreground">Reserva:</span> {a.reservationId}
                    </div>
                    <div>
                      <span className="text-muted-foreground">Cliente:</span> {res?.customer ?? "—"}
                    </div>
                    <div>
                      <span className="text-muted-foreground">Retirada:</span>{" "}
                      {res?.pickLocation ?? "—"} · {fmtDia(a.pickUpAt)}
                    </div>
                    {res && (
                      <div>
                        <span className="text-muted-foreground">Devolução:</span>{" "}
                        {res.retLocation ?? "—"} · {fmtDia(res.end)}
                      </div>
                    )}
                    <div>
                      <span className="text-muted-foreground">Carro atual da reserva:</span>{" "}
                      {a.currentVehicle
                        ? `${carName(a.currentVehicle)} (${a.currentVehicle.plate ?? "sem placa"})`
                        : "nenhum"}
                    </div>
                    {a.transfer && (
                      <>
                        <div>
                          <span className="text-muted-foreground">Fica livre em:</span>{" "}
                          {a.transfer.fromLocation ?? a.transfer.fromRegion} ·{" "}
                          {a.transfer.freeFrom ? fmtDia(a.transfer.freeFrom) : "já está parado"}
                        </div>
                        <div>
                          <span className="text-muted-foreground">Viagem:</span>{" "}
                          {a.transfer.fromLocation ?? a.transfer.fromRegion} →{" "}
                          {a.transfer.toLocation ?? a.transfer.toRegion}
                        </div>
                        <div>
                          <span className="text-muted-foreground">Tempo disponível:</span>{" "}
                          {a.transfer.windowHours}h
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export type TypeFilter = ActionKind | "todas";

const GROUPS: { id: Bucket; title: string }[] = [
  { id: "hoje", title: "Fazer hoje" },
  { id: "amanha", title: "Fazer amanhã" },
  { id: "programado", title: "Programado" },
];

/**
 * Filtra (região e tipo) ANTES de agrupar por prazo. Com filtro de tipo ativo, grupos vazios somem;
 * sem filtro, "Fazer hoje" fica sempre (mostra o estado vazio).
 */
export function groupActions(
  actions: Action[],
  typeFilter: TypeFilter,
  regionFilter: Region | "todas",
  search = "",
) {
  const q = search.trim().toLowerCase().replace(/^#/, "");
  const matches = (a: Action) =>
    !q ||
    a.reservationId.toLowerCase().includes(q) ||
    [a.vehicle, a.currentVehicle].some((v) => v?.plate?.toLowerCase().includes(q));
  const byRegion = actions.filter(
    (a) =>
      (regionFilter === "todas" || a.region === regionFilter || a.fromRegion === regionFilter) &&
      matches(a),
  );
  const filtered = byRegion.filter((a) => typeFilter === "todas" || kindOf(a) === typeFilter);
  const counts = Object.fromEntries(
    (Object.keys(KIND) as ActionKind[]).map((t) => [
      t,
      byRegion.filter((a) => kindOf(a) === t).length,
    ]),
  ) as Record<ActionKind, number>;
  const groups = GROUPS.map((g) => ({
    ...g,
    list: filtered.filter((a) => a.bucket === g.id),
  })).filter((g) => g.list.length > 0 || (typeFilter === "todas" && !q && g.id === "hoje"));
  return { total: byRegion.length, counts, groups };
}

export function FilaAcoes({
  actions,
  now,
  resInfo,
  onDone,
  onAdjust,
  changes,
  chainFor,
  onApply,
  typeFilter,
  onTypeFilter,
  regionFilter,
  dayResolved,
  onClearRegion,
  defaultOpen = { hoje: true, amanha: true, programado: false },
}: {
  actions: Action[];
  now: number;
  resInfo: Map<string, ResInfo>;
  onDone: (a: Action) => void;
  onAdjust?: ((a: Action) => void) | undefined;
  changes?: Map<string, PlanChange> | undefined;
  chainFor?: ((a: Action) => string[]) | undefined;
  onApply?: ((a: Action) => Promise<boolean>) | undefined;
  typeFilter: TypeFilter;
  onTypeFilter: (t: TypeFilter) => void;
  regionFilter: Region | "todas";
  dayResolved: boolean;
  onClearRegion?: () => void;
  defaultOpen?: Record<Bucket, boolean>;
}) {
  const [openGroups, setOpenGroups] = useState<Record<Bucket, boolean>>(defaultOpen);
  const [search, setSearch] = useState("");
  const searching = search.trim() !== "";
  const { total, counts, groups } = groupActions(actions, typeFilter, regionFilter, search);

  return (
    <div className="space-y-3">
      {regionFilter !== "todas" && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-sm text-amber-300">
          Mostrando só ações de {regionFilter} ({total} de {actions.length})
          {onClearRegion && (
            <Button
              size="sm"
              variant="outline"
              className="h-6 px-2 text-xs"
              onClick={onClearRegion}
            >
              Ver todas as regiões
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar reserva ou placa…"
          aria-label="Buscar reserva ou placa"
          className="h-8 w-full sm:w-64"
        />
        {searching && (
          <span className="text-sm text-muted-foreground">
            {total} {total === 1 ? "ação encontrada" : "ações encontradas"}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant={typeFilter === "todas" ? "default" : "outline"}
          onClick={() => onTypeFilter("todas")}
        >
          {regionFilter === "todas" ? "Todas" : `Todas em ${regionFilter}`} ({total})
        </Button>
        {(Object.keys(KIND) as ActionKind[]).map((t) => {
          const X = KIND[t];
          return (
            <Button
              key={t}
              size="sm"
              variant={typeFilter === t ? "default" : "outline"}
              className={typeFilter === t ? X.cls : counts[t] === 0 ? "opacity-50" : undefined}
              aria-pressed={typeFilter === t}
              onClick={() => onTypeFilter(typeFilter === t ? "todas" : t)}
            >
              <X.icon className={`mr-1 size-3.5 ${typeFilter === t ? "" : KIND_TONE[t].icon}`} />{" "}
              {X.verb} <span className="tabular-nums">({counts[t]})</span>
            </Button>
          );
        })}
      </div>

      {groups.length === 0 && (
        <Card className="p-4 text-center text-sm text-muted-foreground">
          {searching
            ? `Nenhuma ação pendente para "${search.trim()}".`
            : "Nenhuma ação deste tipo."}
        </Card>
      )}

      {groups.map((g) => {
        const isOpen = searching || openGroups[g.id];
        return (
          <section key={`${typeFilter}|${g.id}`}>
            <button
              className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"
              onClick={() => setOpenGroups((s) => ({ ...s, [g.id]: !s[g.id] }))}
            >
              {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              {g.title}
              <Badge variant="outline">{g.list.length}</Badge>
            </button>
            {isOpen && g.list.length === 0 && (
              <p className="mb-2 flex items-center gap-1.5 pl-6 text-sm text-emerald-400">
                <CheckCircle2 className="size-4" />
                {dayResolved ? "Dia resolvido." : "Nada para hoje."}
              </p>
            )}
            {isOpen &&
              g.list.map((a) => (
                <ActionCard
                  key={a.key}
                  a={a}
                  now={now}
                  resInfo={resInfo}
                  onDone={onDone}
                  onAdjust={onAdjust}
                  change={changes?.get(a.reservationId)}
                  chain={chainFor?.(a)}
                  onApply={onApply}
                />
              ))}
          </section>
        );
      })}
    </div>
  );
}

export function StatusBar({
  actions,
  regions,
  dayResolved,
}: {
  actions: Action[];
  regions: Region[];
  dayResolved: boolean;
}) {
  const n = (b: Bucket) => actions.filter((a) => a.bucket === b).length;
  const hoje = n("hoje");
  const amanha = n("amanha");
  const prog = n("programado");
  const ok = regions.filter((r) => !actions.some((a) => a.region === r || a.fromRegion === r));
  const Stat = ({
    value,
    label,
    dot,
    strong,
  }: {
    value: number;
    label: string;
    dot: string;
    strong: string;
  }) => (
    <div className="flex min-w-24 flex-col gap-0.5">
      <span
        className={`text-2xl font-semibold tabular-nums leading-none ${value ? strong : "text-muted-foreground"}`}
      >
        {value}
      </span>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className={`size-2 rounded-full ${dot}`} aria-hidden />
        {label}
      </span>
    </div>
  );
  return (
    <Card
      className={`flex flex-wrap items-center gap-x-8 gap-y-4 px-5 py-4 ${
        hoje ? "border-red-600/60 bg-red-600/5" : "border-emerald-500/40 bg-emerald-500/5"
      }`}
    >
      <div className="flex min-w-56 flex-1 items-center gap-3">
        {hoje ? (
          <AlertTriangle className="size-7 shrink-0 text-red-400" />
        ) : (
          <CheckCircle2 className="size-7 shrink-0 text-emerald-400" />
        )}
        <div>
          <p className={`text-lg font-semibold ${hoje ? "text-red-400" : "text-emerald-400"}`}>
            {hoje
              ? `${hoje} ${hoje === 1 ? "ação" : "ações"} para hoje`
              : dayResolved
                ? "Dia resolvido"
                : "Nada para fazer hoje"}
          </p>
          <p className="text-sm text-muted-foreground">
            {ok.length ? (
              <span className="text-emerald-400">{ok.join(" e ")} sem pendência</span>
            ) : (
              <span className="text-amber-400">Todas as cidades têm pendência</span>
            )}
          </p>
        </div>
      </div>
      <div className="flex gap-6">
        <Stat value={hoje} label="hoje" dot="bg-red-500" strong="text-red-400" />
        <Stat value={amanha} label="até amanhã" dot="bg-amber-500" strong="text-amber-400" />
        <Stat value={prog} label="programadas" dot="bg-sky-500" strong="text-sky-400" />
      </div>
    </Card>
  );
}
