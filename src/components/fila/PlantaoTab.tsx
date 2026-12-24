// Fila de Leads → aba "Escala" (expediente + sobreaviso): escala de quem recebe os leads fora do expediente.
// Regra (SQL fila_plantao_ids / fila_cobertura_ids, sql-para-gravar/fila_plantoes.sql):
// data especial cobrindo o momento → só quem está nela, no lugar do expediente e do sobreaviso
// (fila_receptores, sql-para-gravar/fila_data_especial_prioridade.sql). Sem ela: expediente; ninguém
// no expediente → sobreaviso do momento; sem sobreaviso → quem tem "Recebe fora do expediente".
import { useId, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, Moon, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { recebendo, type Horarios } from "@/lib/fila-horario";

export type VendedorPlantao = {
  id: number;
  nome: string;
  usar_horario?: boolean;
  horarios?: Horarios | null;
  cobre_fora_expediente?: boolean;
  pausado_ate?: string | null;
  ativo: boolean;
  forcar_ativo?: boolean;
};

type Plantao = {
  id: number;
  vendedor_id: number;
  dia: number | null;
  data: string | null;
  ini: string;
  fim: string;
  alternar_ref: string | null; // semana sim, semana não: uma data da semana em que vale
};

/** Quem está na fila agora e por quê (SQL fila_receptores). */
export type Receptor = {
  id: number;
  motivo: "data_especial" | "normal" | "fora_expediente";
};

type Api = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;

const DIAS_UTEIS = [1, 2, 3, 4, 5];
const DIA_LONGO = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const min = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const hm = (m: number) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const primeiroNome = (n: string) => n.split(" ")[0] ?? n;
const atravessa = (p: { ini: string; fim: string }) => min(p.fim) <= min(p.ini);

// Datas no fuso de Brasília, como "AAAA-MM-DD". A semana começa na segunda (igual ao SQL).
const hojeBR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
function addDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const segundaDe = (iso: string) =>
  addDias(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));
/** Data do dia da semana `d` (0 = domingo) na semana atual (+ `semanas`). */
const dataNaSemana = (d: number, semanas = 0) =>
  addDias(segundaDe(hojeBR()), ((d + 6) % 7) + semanas * 7);
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/** Mesma regra de fila_plantao_ativo: vale nas semanas pares contadas a partir de alternar_ref. */
function ativa(p: Plantao, inicio: string): boolean {
  if (!p.alternar_ref) return true;
  const semanas = Math.round(
    (Date.parse(segundaDe(inicio)) - Date.parse(segundaDe(p.alternar_ref))) / 604_800_000,
  );
  return Math.abs(semanas) % 2 === 0;
}

type Seg = { de: number; ate: number };

/** Une intervalos (minutos do dia) sobrepostos. */
function unir(segs: Seg[]): Seg[] {
  const s = [...segs].filter((x) => x.ate > x.de).sort((a, b) => a.de - b.de);
  const out: Seg[] = [];
  for (const x of s) {
    const u = out[out.length - 1];
    if (u && x.de <= u.ate) u.ate = Math.max(u.ate, x.ate);
    else out.push({ ...x });
  }
  return out;
}

/** Fim da faixa em minutos; minuto 59 vale até o fim dele (12:59 emenda em 13:00), igual ao SQL. */
const fimMin = (p: Plantao) => min(p.fim) + (p.fim.endsWith(":59") ? 1 : 0);

/** Faixas (semanais e de data especial) que ocupam o dia `d` NESTA semana, com a madrugada da véspera. */
function plantaoNoDia(lista: Plantao[], d: number): (Seg & { p: Plantao })[] {
  const out: (Seg & { p: Plantao })[] = [];
  const data = dataNaSemana(d);
  const vespera = addDias(data, -1);
  for (const p of lista) {
    const vale = (dow: number, iso: string) =>
      p.data ? p.data === iso : p.dia === dow && ativa(p, iso);
    if (vale(d, data)) out.push({ de: min(p.ini), ate: atravessa(p) ? 1440 : fimMin(p), p });
    if (atravessa(p) && vale((d + 6) % 7, vespera)) out.push({ de: 0, ate: fimMin(p), p });
  }
  return out;
}

/** Tira de `x` os pedaços cobertos por `fora` (intervalos já unidos). */
function descontar(x: Seg, fora: Seg[]): Seg[] {
  let resto: Seg[] = [x];
  for (const f of fora)
    resto = resto.flatMap((s) =>
      [
        { de: s.de, ate: Math.min(s.ate, f.de) },
        { de: Math.max(s.de, f.ate), ate: s.ate },
      ].filter((y) => y.ate > y.de),
    );
  return resto;
}

function expedienteNoDia(vs: VendedorPlantao[], d: number): Seg[] {
  return unir(
    vs
      .filter((v) => v.usar_horario && v.horarios?.[String(d)])
      .map((v) => {
        const j = v.horarios![String(d)]!;
        return { de: min(j.ini), ate: min(j.fim) };
      }),
  );
}

export function PlantaoTab({ vendedores, api }: { vendedores: VendedorPlantao[]; api: Api }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["fila-plantoes"],
    queryFn: () =>
      api<{ plantoes: Plantao[]; agora: number[]; receptores: Receptor[] }>("plantoes"),
    refetchInterval: 60_000,
  });
  const lista = q.data?.plantoes ?? [];
  const nome = useMemo(() => new Map(vendedores.map((v) => [v.id, v.nome])), [vendedores]);
  const atualizar = () => {
    qc.invalidateQueries({ queryKey: ["fila-plantoes"] });
    qc.invalidateQueries({ queryKey: ["fila-vendedores"] });
  };

  const remover = useMutation({
    mutationFn: (id: number) => api(`plantoes/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Sobreaviso removido");
      atualizar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const semanais = lista.filter((p) => p.dia != null);
  const especiais = lista.filter((p) => p.data != null);
  const [visao, setVisao] = useState<"geral" | "dia" | "vendedor">("geral");
  const cobreAntigo = vendedores.filter((v) => v.cobre_fora_expediente).map((v) => v.nome);

  return (
    <div className="mt-4 space-y-5">
      <AgoraCard
        vendedores={vendedores}
        plantaoAgora={(q.data?.agora ?? []).map((id) => nome.get(id) ?? `#${id}`)}
        especialAgora={
          q.data?.receptores.some((r) => r.motivo === "data_especial")
            ? q.data.receptores.map((r) => nome.get(r.id) ?? `#${r.id}`)
            : []
        }
        cobreAntigo={cobreAntigo}
        carregando={q.isLoading}
      />

      <Segmentos
        rotulo="Como ver a escala"
        valor={visao}
        onChange={setVisao}
        opcoes={[
          ["geral", "Visão geral"],
          ["dia", "Por dia"],
          ["vendedor", "Por vendedor"],
        ]}
      />

      {visao === "geral" ? (
        <VisaoGeral vendedores={vendedores} plantoes={lista} cobreAntigo={cobreAntigo} />
      ) : visao === "vendedor" ? (
        <PorVendedor
          vendedores={vendedores}
          plantoes={semanais}
          api={api}
          onSalvo={atualizar}
          onRemover={(id) => remover.mutate(id)}
          removendo={remover.isPending}
        />
      ) : (
        <>
          <section className="space-y-3">
            <div className="space-y-1">
              <h2 className="font-medium text-foreground">Segunda a sexta</h2>
              <p className="text-sm text-muted-foreground">
                Cada dia mostra as 24 horas. Em Adicionar, cadastre o expediente (horário de
                trabalho) ou o sobreaviso (quem recebe fora do expediente, inclusive de madrugada).
              </p>
            </div>
            <ol className="divide-y rounded-xl border bg-card">
              {DIAS_UTEIS.map((d) => (
                <DiaLinha
                  key={d}
                  dia={d}
                  vendedores={vendedores}
                  plantoes={lista}
                  nome={nome}
                  cobreAntigo={cobreAntigo}
                  api={api}
                  onSalvo={atualizar}
                  onRemover={(id) => remover.mutate(id)}
                  removendo={remover.isPending}
                />
              ))}
            </ol>
          </section>

          <Revezamento
            lista={semanais}
            vendedores={vendedores}
            nome={nome}
            api={api}
            onSalvo={atualizar}
          >
            {[6, 0].map((d) => (
              <DiaLinha
                key={d}
                dia={d}
                vendedores={vendedores}
                plantoes={lista}
                nome={nome}
                cobreAntigo={cobreAntigo}
                api={api}
                onSalvo={atualizar}
                onRemover={(id) => remover.mutate(id)}
                removendo={remover.isPending}
              />
            ))}
          </Revezamento>

          <Reserva vendedores={vendedores} api={api} onSalvo={atualizar} />

          <Especiais
            lista={especiais}
            vendedores={vendedores}
            nome={nome}
            api={api}
            onSalvo={atualizar}
            onRemover={(id) => remover.mutate(id)}
            removendo={remover.isPending}
          />
        </>
      )}
    </div>
  );
}

function Segmentos<T extends string>({
  rotulo,
  valor,
  onChange,
  opcoes,
}: {
  rotulo: string;
  valor: T;
  onChange: (v: T) => void;
  opcoes: (readonly [T, string])[];
}) {
  return (
    <div
      role="radiogroup"
      aria-label={rotulo}
      className="grid gap-1 rounded-lg border bg-card p-1"
      style={{ gridTemplateColumns: `repeat(${opcoes.length}, minmax(0, 1fr))` }}
    >
      {opcoes.map(([k, t]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={valor === k}
          onClick={() => onChange(k)}
          className={cn(
            "min-h-10 rounded-md px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            valor === k
              ? "bg-primary/15 text-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

type Bloco = { de: number; ate: number; tipo: "expediente" | "sobreaviso" | "especial" };

/** Blocos do vendedor no dia `d` desta semana; a data especial (de qualquer um) tira a escala padrão. */
function blocosDoDia(d: number, v: VendedorPlantao, plantoes: Plantao[]): Bloco[] {
  const faixas = plantaoNoDia(plantoes, d);
  const especiais = unir(faixas.filter((x) => x.p.data).map(({ de, ate }) => ({ de, ate })));
  const minhas = faixas.filter((x) => x.p.vendedor_id === v.id);
  const out: Bloco[] = [];
  const padrao = (x: Seg, tipo: Bloco["tipo"]) =>
    descontar(x, especiais).forEach((s) => out.push({ ...s, tipo }));
  const j = v.usar_horario ? v.horarios?.[String(d)] : null;
  if (j) padrao({ de: min(j.ini), ate: min(j.fim) }, "expediente");
  for (const x of minhas) {
    if (x.p.data) out.push({ de: x.de, ate: x.ate, tipo: "especial" });
    else padrao({ de: x.de, ate: x.ate }, "sobreaviso");
  }
  return out;
}

const TIPO_TXT = {
  expediente: "expediente",
  sobreaviso: "sobreaviso",
  especial: "data especial",
} as const;

const ORDEM = [1, 2, 3, 4, 5, 6, 0];
const DIA_CURTO = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const hojeDow = () => new Date(`${hojeBR()}T12:00:00Z`).getUTCDay();

/** Uma linha do tempo de 24 h por vendedor + a lista de quem recebe em cada faixa. */
function VisaoGeral({
  vendedores,
  plantoes,
  cobreAntigo,
}: {
  vendedores: VendedorPlantao[];
  plantoes: Plantao[];
  cobreAntigo: string[];
}) {
  const [dia, setDia] = useState(hojeDow);
  const blocos = vendedores.map((v) => ({ v, b: blocosDoDia(dia, v, plantoes) }));
  // Faixas do dia: data especial manda; depois o expediente; sem expediente, o sobreaviso.
  const cortes = [
    ...new Set([0, 1440, ...blocos.flatMap((x) => x.b.flatMap((b) => [b.de, b.ate]))]),
  ].sort((a, b) => a - b);
  const faixas: { de: number; ate: number; tipo: Bloco["tipo"] | "vazio"; nomes: string[] }[] = [];
  for (let i = 0; i < cortes.length - 1; i++) {
    const de = cortes[i]!;
    const ate = cortes[i + 1]!;
    const em = (t: Bloco["tipo"]) =>
      blocos
        .filter((x) => x.b.some((b) => b.tipo === t && b.de <= de && b.ate >= ate))
        .map((x) => primeiroNome(x.v.nome));
    const tipo = (["especial", "expediente", "sobreaviso"] as const).find((t) => em(t).length);
    const item = { de, ate, tipo: tipo ?? ("vazio" as const), nomes: tipo ? em(tipo) : [] };
    const u = faixas[faixas.length - 1];
    if (u && u.tipo === item.tipo && u.nomes.join() === item.nomes.join()) u.ate = ate;
    else faixas.push(item);
  }
  const agoraMin = (() => {
    const t = new Date().toLocaleTimeString("en-GB", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
    });
    return min(t);
  })();
  const ehHoje = dia === hojeDow();

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-7 gap-1">
        {ORDEM.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={dia === d}
            onClick={() => setDia(d)}
            className={cn(
              "flex min-h-11 flex-col items-center justify-center rounded-md border text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              dia === d
                ? "border-primary bg-primary/15 text-foreground"
                : "border-input text-muted-foreground hover:bg-accent",
            )}
          >
            <span className="font-medium">{DIA_CURTO[d]}</span>
            <span className="tabular-nums opacity-70">{ddmm(dataNaSemana(d))}</span>
          </button>
        ))}
      </div>

      <div className="space-y-2 rounded-xl border bg-card p-4">
        <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 text-[11px] tabular-nums text-muted-foreground">
          <span />
          <div className="relative h-4">
            {[0, 6, 12, 18, 24].map((h) => (
              <span
                key={h}
                className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full"
                style={{ left: `${(h / 24) * 100}%` }}
              >
                {h}h
              </span>
            ))}
          </div>
        </div>
        {blocos.map(({ v, b }) => (
          <div key={v.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3">
            <span className="truncate text-sm font-medium text-foreground">
              {primeiroNome(v.nome)}
            </span>
            <div className="relative h-7 overflow-hidden rounded-md bg-muted/40">
              {[6, 12, 18].map((h) => (
                <span
                  key={h}
                  className="absolute inset-y-0 w-px bg-border"
                  style={{ left: `${(h / 24) * 100}%` }}
                />
              ))}
              {b.map((x, i) => (
                <span
                  key={i}
                  title={`${TIPO_TXT[x.tipo]} ${faixaTxt(x)}`}
                  className={cn(
                    "absolute inset-y-1 rounded",
                    x.tipo === "expediente"
                      ? "bg-primary"
                      : x.tipo === "especial"
                        ? "bg-sky-400"
                        : "border border-primary/60 bg-primary/25",
                  )}
                  style={{
                    left: `${(x.de / 1440) * 100}%`,
                    width: `${((x.ate - x.de) / 1440) * 100}%`,
                  }}
                />
              ))}
              {ehHoje ? (
                <span
                  className="absolute inset-y-0 w-0.5 bg-amber-400"
                  style={{ left: `${(agoraMin / 1440) * 100}%` }}
                />
              ) : null}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-primary" /> Expediente
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm border border-primary/60 bg-primary/25" /> Sobreaviso
          </span>
          {blocos.some((x) => x.b.some((b) => b.tipo === "especial")) ? (
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded-sm bg-sky-400" /> Data especial
            </span>
          ) : null}
          {ehHoje ? (
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-0.5 bg-amber-400" /> Agora
            </span>
          ) : null}
        </div>
      </div>

      <div className="space-y-2">
        <h2 className="font-medium text-foreground">
          Quem recebe os leads na {DIA_LONGO[dia]!.toLowerCase()}
        </h2>
        <ul className="divide-y rounded-xl border bg-card">
          {faixas.map((f) => (
            <li
              key={f.de}
              className="grid grid-cols-[6.75rem_minmax(0,1fr)] items-center gap-3 px-4 py-2.5 text-sm"
            >
              <span className="tabular-nums text-muted-foreground">{faixaTxt(f)}</span>
              {f.tipo === "vazio" ? (
                <span className="text-amber-300/90">
                  Ninguém escalado
                  {cobreAntigo.length
                    ? ` · vai para ${juntar(cobreAntigo.map(primeiroNome))}`
                    : " · ninguém cobre"}
                </span>
              ) : (
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">{juntar(f.nomes)}</span>
                  <span className="text-xs text-muted-foreground">{TIPO_TXT[f.tipo]}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

type LinhaExp = { on: boolean; ini: string; fim: string };

/** Escala de uma pessoa: expediente da semana inteira + sobreavisos dela. */
function PorVendedor({
  vendedores,
  plantoes,
  api,
  onSalvo,
  onRemover,
  removendo,
}: {
  vendedores: VendedorPlantao[];
  plantoes: Plantao[];
  api: Api;
  onSalvo: () => void;
  onRemover: (id: number) => void;
  removendo: boolean;
}) {
  const [id, setId] = useState<number | null>(vendedores[0]?.id ?? null);
  const v = vendedores.find((x) => x.id === id) ?? null;
  return (
    <section className="space-y-4">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {vendedores.map((x) => (
          <button
            key={x.id}
            type="button"
            aria-pressed={id === x.id}
            onClick={() => setId(x.id)}
            className={cn(
              "h-11 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              id === x.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-background text-foreground hover:bg-accent",
            )}
          >
            {primeiroNome(x.nome)}
          </button>
        ))}
      </div>
      {v ? (
        <EscalaPessoa
          key={`${v.id}-${JSON.stringify(v.horarios)}-${v.usar_horario}`}
          v={v}
          plantoes={plantoes.filter((p) => p.vendedor_id === v.id)}
          vendedores={vendedores}
          api={api}
          onSalvo={onSalvo}
          onRemover={onRemover}
          removendo={removendo}
        />
      ) : null}
    </section>
  );
}

function EscalaPessoa({
  v,
  plantoes,
  vendedores,
  api,
  onSalvo,
  onRemover,
  removendo,
}: {
  v: VendedorPlantao;
  plantoes: Plantao[];
  vendedores: VendedorPlantao[];
  api: Api;
  onSalvo: () => void;
  onRemover: (id: number) => void;
  removendo: boolean;
}) {
  const inicial = () =>
    Object.fromEntries(
      ORDEM.map((d) => {
        const j = v.usar_horario ? v.horarios?.[String(d)] : null;
        return [d, { on: !!j, ini: j?.ini ?? "08:00", fim: j?.fim ?? "18:00" }];
      }),
    ) as Record<number, LinhaExp>;
  const [linhas, setLinhas] = useState(inicial);
  const [novoDia, setNovoDia] = useState<number | null>(null);
  const [editando, setEditando] = useState<number | null>(null);
  const set = (d: number, p: Partial<LinhaExp>) =>
    setLinhas((l) => ({ ...l, [d]: { ...l[d]!, ...p } }));
  const erro = ORDEM.some((d) => linhas[d]!.on && min(linhas[d]!.fim) <= min(linhas[d]!.ini));
  const salvar = useMutation({
    mutationFn: () => {
      const h: Horarios = {};
      for (const d of ORDEM)
        if (linhas[d]!.on) h[String(d)] = { ini: linhas[d]!.ini, fim: linhas[d]!.fim };
      return api(`vendedores/${v.id}`, {
        method: "PATCH",
        body: { usar_horario: true, horarios: h },
      });
    },
    onSuccess: () => {
      toast.success(`Expediente de ${primeiroNome(v.nome)} salvo`);
      onSalvo();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h2 className="font-medium text-foreground">Expediente de {primeiroNome(v.nome)}</h2>
        <ul className="divide-y rounded-xl border bg-card">
          {ORDEM.map((d) => {
            const l = linhas[d]!;
            return (
              <li key={d} className="flex flex-wrap items-center gap-3 px-4 py-2">
                <label className="flex min-h-11 w-24 cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={l.on}
                    onChange={(e) => set(d, { on: e.target.checked })}
                  />
                  {DIA_LONGO[d]}
                </label>
                {l.on ? (
                  <span className="flex items-center gap-2">
                    <Input
                      type="time"
                      aria-label={`${DIA_LONGO[d]}: começa`}
                      className="h-10 w-28"
                      value={l.ini}
                      onChange={(e) => set(d, { ini: e.target.value })}
                    />
                    <span className="text-muted-foreground">às</span>
                    <Input
                      type="time"
                      aria-label={`${DIA_LONGO[d]}: termina`}
                      className="h-10 w-28"
                      value={l.fim}
                      onChange={(e) => set(d, { fim: e.target.value })}
                    />
                  </span>
                ) : (
                  <span className="text-sm text-muted-foreground">Folga</span>
                )}
              </li>
            );
          })}
        </ul>
        {erro ? (
          <p className="text-xs text-destructive">
            O expediente termina no mesmo dia. Para a noite e a madrugada, use Sobreaviso.
          </p>
        ) : null}
        <Button
          className="h-11 w-full"
          disabled={erro || salvar.isPending}
          onClick={() => salvar.mutate()}
        >
          {salvar.isPending ? "Salvando…" : "Salvar expediente"}
        </Button>
      </div>

      <div className="space-y-2">
        <h2 className="font-medium text-foreground">Sobreaviso de {primeiroNome(v.nome)}</h2>
        {plantoes.length ? (
          <ul className="divide-y rounded-xl border bg-card">
            {[...plantoes]
              .sort(
                (a, b) =>
                  ORDEM.indexOf(a.dia ?? 0) - ORDEM.indexOf(b.dia ?? 0) || min(a.ini) - min(b.ini),
              )
              .map((p) => (
                <li key={p.id} className="space-y-2 px-4 py-2 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 text-foreground">{fonteTxt(p)}</span>
                    <BotaoEditar
                      ativo={editando === p.id}
                      onClick={() => setEditando(editando === p.id ? null : p.id)}
                      rotulo={`Ajustar sobreaviso: ${fonteTxt(p)}`}
                    />
                    <button
                      type="button"
                      disabled={removendo}
                      onClick={() => onRemover(p.id)}
                      aria-label={`Remover sobreaviso: ${fonteTxt(p)}`}
                      className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                  {editando === p.id ? (
                    <NovoPlantao
                      key={`${p.id}-${p.ini}-${p.fim}-${p.alternar_ref}`}
                      vendedores={vendedores}
                      vendedorFixo={v.id}
                      api={api}
                      alvo={{ dia: p.dia ?? 0 }}
                      sugestao={{ ini: p.ini, fim: p.fim }}
                      editando={p}
                      onCancelar={() => setEditando(null)}
                      onSalvo={() => {
                        setEditando(null);
                        onSalvo();
                      }}
                    />
                  ) : null}
                </li>
              ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum sobreaviso cadastrado.</p>
        )}
        <fieldset className="space-y-2">
          <legend className="text-sm text-muted-foreground">
            Adicionar sobreaviso que começa na
          </legend>
          <div className="grid grid-cols-7 gap-1">
            {ORDEM.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={novoDia === d}
                onClick={() => setNovoDia(novoDia === d ? null : d)}
                className={cn(
                  "min-h-11 rounded-md border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  novoDia === d
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-input text-muted-foreground hover:bg-accent",
                )}
              >
                {DIA_CURTO[d]}
              </button>
            ))}
          </div>
        </fieldset>
        {novoDia != null ? (
          <NovoPlantao
            key={novoDia}
            vendedores={vendedores}
            vendedorFixo={v.id}
            api={api}
            alvo={{ dia: novoDia }}
            sugestao={sugestao(expedienteNoDia(vendedores, novoDia))}
            onSalvo={() => {
              setNovoDia(null);
              onSalvo();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

function AgoraCard({
  vendedores,
  plantaoAgora,
  especialAgora,
  cobreAntigo,
  carregando,
}: {
  vendedores: VendedorPlantao[];
  plantaoAgora: string[];
  especialAgora: string[];
  cobreAntigo: string[];
  carregando: boolean;
}) {
  const noHorario = vendedores.filter((v) => recebendo(v)).map((v) => primeiroNome(v.nome));
  let titulo: string;
  let texto: string;
  let alerta = false;
  if (especialAgora.length) {
    titulo = "Agora vale a data especial";
    texto = `Os leads vão para ${juntar(especialAgora.map(primeiroNome))}, no lugar da escala padrão.`;
  } else if (noHorario.length) {
    titulo = "Agora é expediente";
    texto = `Rodízio normal entre ${noHorario.join(", ")}. O sobreaviso só entra quando ninguém estiver no expediente.`;
  } else if (plantaoAgora.length) {
    titulo = "Agora é sobreaviso";
    texto = `Os leads vão em rodízio para ${plantaoAgora.map(primeiroNome).join(", ")}.`;
  } else if (cobreAntigo.length) {
    titulo = "Fora do expediente, sem sobreaviso cadastrado";
    texto = `Os leads vão para quem recebe fora do expediente: ${cobreAntigo.map(primeiroNome).join(", ")}.`;
  } else {
    titulo = "Ninguém cobrindo agora";
    texto = "Os leads ficam sem vendedor até alguém ligar a chave ou entrar de sobreaviso.";
    alerta = true;
  }
  return (
    <section
      aria-live="polite"
      className={cn(
        "flex items-start gap-3 rounded-xl border p-4",
        alerta ? "border-destructive/40 bg-destructive/10" : "bg-card",
      )}
    >
      <Moon
        className={cn("mt-0.5 size-5 shrink-0", alerta ? "text-destructive" : "text-primary")}
      />
      <div className="space-y-0.5">
        <p className="font-medium text-foreground">{carregando ? "Carregando…" : titulo}</p>
        {!carregando ? <p className="text-sm text-muted-foreground">{texto}</p> : null}
      </div>
    </section>
  );
}

type ItemAgenda = {
  de: number;
  ate: number;
  tipo: "expediente" | "sobreaviso" | "especial" | "vazio";
  nomes: string[];
  fontes: Plantao[];
};

/**
 * Agenda das 24 h do dia `d` nesta semana: data especial (no lugar do resto), expediente (horário
 * programado), sobreaviso ou buraco.
 * Faixas que atravessam a meia-noite aparecem cortadas em cada dia (22:30–24:00 hoje, 00:00–08:00
 * amanhã); pessoas na mesma faixa ficam juntas; o revezamento só mostra quem vale nesta semana.
 */
function agendaDoDia(
  d: number,
  vendedores: VendedorPlantao[],
  plantoes: Plantao[],
  nome: Map<number, string>,
): ItemAgenda[] {
  const exp = vendedores
    .filter((v) => v.usar_horario && v.horarios?.[String(d)])
    .map((v) => {
      const j = v.horarios![String(d)]!;
      return { de: min(j.ini), ate: min(j.fim), nome: primeiroNome(v.nome) };
    });
  const pl = plantaoNoDia(plantoes, d).map((x) => ({
    de: x.de,
    ate: x.ate,
    nome: primeiroNome(nome.get(x.p.vendedor_id) ?? "?"),
    p: x.p,
  }));
  const cortes = [
    ...new Set([
      0,
      1440,
      ...exp.flatMap((e) => [e.de, e.ate]),
      ...pl.flatMap((e) => [e.de, e.ate]),
    ]),
  ].sort((x, y) => x - y);
  const out: ItemAgenda[] = [];
  for (let i = 0; i < cortes.length - 1; i++) {
    const de = cortes[i]!;
    const ate = cortes[i + 1]!;
    if (ate <= de) continue;
    const cobre = (x: Seg) => x.de <= de && x.ate >= ate;
    const especial = pl.filter((x) => x.p.data && cobre(x));
    const e = especial.length ? [] : exp.filter(cobre);
    const p = especial.length ? especial : e.length ? [] : pl.filter(cobre);
    const item: ItemAgenda = e.length
      ? { de, ate, tipo: "expediente", nomes: e.map((x) => x.nome), fontes: [] }
      : p.length
        ? {
            de,
            ate,
            tipo: especial.length ? "especial" : "sobreaviso",
            nomes: [...new Set(p.map((x) => x.nome))].sort(),
            fontes: [...new Set(p.map((x) => x.p))],
          }
        : { de, ate, tipo: "vazio", nomes: [], fontes: [] };
    const u = out[out.length - 1];
    // Expediente vira uma faixa só; sobreaviso junta enquanto as mesmas pessoas cobrem.
    if (
      u &&
      u.tipo === item.tipo &&
      (item.tipo === "expediente" || u.nomes.join() === item.nomes.join())
    ) {
      u.ate = ate;
      for (const n of item.nomes) if (!u.nomes.includes(n)) u.nomes.push(n);
      for (const f of item.fontes) if (!u.fontes.includes(f)) u.fontes.push(f);
    } else out.push(item);
  }
  return out;
}

const faixaTxt = (i: { de: number; ate: number }) =>
  `${hm(i.de)}–${i.ate === 1440 ? "24:00" : hm(i.ate)}`;
const juntar = (n: string[]) =>
  n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}`;

/** Como a faixa foi cadastrada, por extenso: "Segunda 22:30 → terça 08:00". */
function fonteTxt(p: Plantao): string {
  if (p.data)
    return `${ddmm(p.data)} ${p.ini} → ${atravessa(p) ? `${ddmm(addDias(p.data, 1))} ` : ""}${p.fim}`;
  const d = p.dia ?? 0;
  const fim = atravessa(p) ? `${DIA_LONGO[(d + 1) % 7]!.toLowerCase()} ${p.fim}` : p.fim;
  return `${DIA_LONGO[d]} ${p.ini} → ${fim}${p.alternar_ref ? " · semana sim, semana não" : ""}`;
}

export function DiaLinha({
  dia,
  vendedores,
  plantoes,
  nome,
  cobreAntigo,
  api,
  onSalvo,
  onRemover,
  removendo,
}: {
  dia: number;
  vendedores: VendedorPlantao[];
  plantoes: Plantao[];
  nome: Map<number, string>;
  cobreAntigo: string[];
  api: Api;
  onSalvo: () => void;
  onRemover: (id: number) => void;
  removendo: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [tipoNovo, setTipoNovo] = useState<"expediente" | "sobreaviso">("sobreaviso");
  const [ajustando, setAjustando] = useState<number | null>(null);
  const [editando, setEditando] = useState<number | null>(null);
  const qc = useQueryClient();
  const tirarExpediente = useMutation({
    mutationFn: (v: VendedorPlantao) => {
      const h: Horarios = { ...(v.horarios ?? {}) };
      delete h[String(dia)];
      return api(`vendedores/${v.id}`, {
        method: "PATCH",
        body: { usar_horario: true, horarios: h },
      });
    },
    onSuccess: () => {
      toast.success("Expediente removido deste dia");
      qc.invalidateQueries({ queryKey: ["fila-vendedores"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const comExpediente = vendedores.filter((v) => v.usar_horario && v.horarios?.[String(dia)]);
  const agenda = agendaDoDia(dia, vendedores, plantoes, nome);
  const expediente = expedienteNoDia(vendedores, dia);

  return (
    <li className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-medium text-foreground">
          {DIA_LONGO[dia]}{" "}
          <span className="font-normal tabular-nums text-muted-foreground">
            {ddmm(dataNaSemana(dia))}
          </span>
        </h3>
        <Button
          size="sm"
          variant={aberto ? "secondary" : "ghost"}
          className={aberto ? "" : "text-primary"}
          onClick={() => setAberto((x) => !x)}
          aria-expanded={aberto}
        >
          {aberto ? <X className="mr-1 size-4" /> : <Plus className="mr-1 size-4" />}
          {aberto ? "Fechar" : "Adicionar"}
        </Button>
      </div>

      <ul className="space-y-1">
        {agenda.map((it, i) => (
          <li key={`${it.de}-${it.tipo}`} className="space-y-1">
            <div className="grid grid-cols-[6.75rem_minmax(0,1fr)] items-center gap-3 text-sm">
              <span className="tabular-nums text-muted-foreground">{faixaTxt(it)}</span>
              {it.tipo !== "vazio" ? (
                <span className="flex min-w-0 items-center gap-2">
                  {it.tipo === "expediente" ? (
                    <span className="shrink-0 text-muted-foreground">Expediente</span>
                  ) : it.tipo === "especial" ? (
                    <span className="shrink-0 text-sky-300">Especial</span>
                  ) : null}
                  <span
                    className={cn(
                      "truncate rounded-full border px-2.5 py-0.5 font-medium",
                      it.tipo === "sobreaviso"
                        ? "border-primary/40 bg-primary/15 text-foreground"
                        : it.tipo === "especial"
                          ? "border-sky-500/30 bg-sky-500/15 text-foreground"
                          : "border-border text-muted-foreground",
                    )}
                  >
                    {juntar(it.nomes)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAjustando(ajustando === i ? null : i);
                      setEditando(null);
                    }}
                    aria-expanded={ajustando === i}
                    className="shrink-0 rounded px-1 text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {ajustando === i ? "fechar" : "ajustar"}
                  </button>
                </span>
              ) : (
                <span className="text-amber-300/90">
                  Sem sobreaviso
                  {cobreAntigo.length
                    ? ` · vai para ${juntar(cobreAntigo.map(primeiroNome))}`
                    : " · ninguém cobre"}
                </span>
              )}
            </div>
            {ajustando === i && it.tipo === "expediente" ? (
              <ul className="ml-[7.5rem] space-y-1 rounded-lg border bg-background/60 p-2">
                {comExpediente.map((v) => {
                  const j = v.horarios![String(dia)]!;
                  return (
                    <li key={v.id} className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-foreground">{primeiroNome(v.nome)}</span>{" "}
                        <span className="tabular-nums text-muted-foreground">
                          {j.ini}–{j.fim}
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={tirarExpediente.isPending}
                        onClick={() => tirarExpediente.mutate(v)}
                        aria-label={`Tirar o expediente de ${primeiroNome(v.nome)} na ${DIA_LONGO[dia]}`}
                        className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {ajustando === i && (it.tipo === "sobreaviso" || it.tipo === "especial") ? (
              <ul className="ml-[7.5rem] space-y-1 rounded-lg border bg-background/60 p-2">
                {it.fontes.map((f) => (
                  <li key={f.id} className="space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-foreground">
                          {primeiroNome(nome.get(f.vendedor_id) ?? "?")}
                        </span>{" "}
                        <span className="text-muted-foreground">{fonteTxt(f)}</span>
                      </span>
                      <BotaoEditar
                        ativo={editando === f.id}
                        onClick={() => setEditando(editando === f.id ? null : f.id)}
                        rotulo={`Ajustar: ${primeiroNome(nome.get(f.vendedor_id) ?? "?")}, ${fonteTxt(f)}`}
                      />
                      <button
                        type="button"
                        disabled={removendo}
                        onClick={() => onRemover(f.id)}
                        aria-label={`Remover: ${primeiroNome(nome.get(f.vendedor_id) ?? "?")}, ${fonteTxt(f)}`}
                        className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                    {editando === f.id ? (
                      <NovoPlantao
                        key={`${f.id}-${f.vendedor_id}-${f.ini}-${f.fim}-${f.alternar_ref}`}
                        vendedores={vendedores}
                        api={api}
                        alvo={f.data ? { data: f.data } : { dia: f.dia ?? dia }}
                        sugestao={{ ini: f.ini, fim: f.fim }}
                        editando={f}
                        onCancelar={() => setEditando(null)}
                        onSalvo={() => {
                          setEditando(null);
                          setAjustando(null);
                          onSalvo();
                        }}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>

      {aberto ? (
        <div className="space-y-3">
          <div role="radiogroup" aria-label="O que adicionar" className="grid grid-cols-2 gap-2">
            {(
              [
                ["expediente", "Expediente"],
                ["sobreaviso", "Sobreaviso"],
              ] as const
            ).map(([k, rotulo]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={tipoNovo === k}
                onClick={() => setTipoNovo(k)}
                className={cn(
                  "h-11 rounded-md border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  tipoNovo === k
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-input bg-background text-muted-foreground hover:bg-accent",
                )}
              >
                {rotulo}
              </button>
            ))}
          </div>
          {tipoNovo === "sobreaviso" ? (
            <NovoPlantao
              vendedores={vendedores}
              api={api}
              alvo={{ dia }}
              sugestao={sugestao(expediente)}
              onSalvo={() => {
                setAberto(false);
                onSalvo();
              }}
            />
          ) : (
            <NovoExpediente
              vendedores={vendedores}
              api={api}
              dia={dia}
              onSalvo={() => {
                setAberto(false);
                onSalvo();
              }}
            />
          )}
        </div>
      ) : null}
    </li>
  );
}

/** Sugere a faixa noturna: do fim do expediente até 08:00 do dia seguinte. */
function sugestao(expediente: Seg[]): { ini: string; fim: string } {
  const ult = expediente[expediente.length - 1];
  return { ini: ult ? hm(ult.ate) : "18:00", fim: "08:00" };
}

/** Quem recebe quando não há expediente nem sobreaviso (vendedores.cobre_fora_expediente). */
function Reserva({
  vendedores,
  api,
  onSalvo,
}: {
  vendedores: VendedorPlantao[];
  api: Api;
  onSalvo: () => void;
}) {
  const trocar = useMutation({
    mutationFn: (v: VendedorPlantao) =>
      api(`vendedores/${v.id}`, {
        method: "PATCH",
        body: { cobre_fora_expediente: !v.cobre_fora_expediente },
      }),
    onSuccess: onSalvo,
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="font-medium text-foreground">Sem expediente nem sobreaviso</h2>
        <p className="text-sm text-muted-foreground">
          Nos horários vazios da escala, os leads vão em rodízio para quem estiver marcado aqui.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {vendedores.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={!!v.cobre_fora_expediente}
            disabled={trocar.isPending}
            onClick={() => trocar.mutate(v)}
            className={cn(
              "h-11 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
              v.cobre_fora_expediente
                ? "border-primary bg-primary/15 text-foreground"
                : "border-input bg-background text-muted-foreground hover:bg-accent",
            )}
          >
            {primeiroNome(v.nome)}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Expediente (horário padrão do vendedor, vendedores.horarios) num dia ou de segunda a sexta. */
function NovoExpediente({
  vendedores,
  api,
  dia,
  onSalvo,
}: {
  vendedores: VendedorPlantao[];
  api: Api;
  dia: number;
  onSalvo: () => void;
}) {
  const [vendedor, setVendedor] = useState<VendedorPlantao | null>(null);
  const [ini, setIni] = useState("08:00");
  const [fim, setFim] = useState("18:00");
  const util = DIAS_UTEIS.includes(dia);
  const [semana, setSemana] = useState(false);
  const escolher = (v: VendedorPlantao) => {
    setVendedor(v);
    const j = v.horarios?.[String(dia)];
    if (j) {
      setIni(j.ini);
      setFim(j.fim);
    }
  };
  const salvar = useMutation({
    mutationFn: () => {
      const v = vendedor!;
      const h: Horarios = v.usar_horario ? { ...(v.horarios ?? {}) } : {};
      for (const d of semana && util ? DIAS_UTEIS : [dia]) h[String(d)] = { ini, fim };
      return api(`vendedores/${v.id}`, {
        method: "PATCH",
        body: { usar_horario: true, horarios: h },
      });
    },
    onSuccess: () => {
      toast.success("Expediente salvo");
      onSalvo();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const invalido = !vendedor || !ini || !fim || min(fim) <= min(ini);
  return (
    <div className="space-y-4 rounded-lg border bg-background/60 p-4">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-foreground">Quem trabalha</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {vendedores.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={vendedor?.id === v.id}
              onClick={() => escolher(v)}
              className={cn(
                "h-11 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                vendedor?.id === v.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input bg-background text-foreground hover:bg-accent",
              )}
            >
              {primeiroNome(v.nome)}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`ex-ini-${dia}`}>Começa</Label>
          <Input
            id={`ex-ini-${dia}`}
            type="time"
            className="h-11"
            value={ini}
            onChange={(e) => setIni(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`ex-fim-${dia}`}>Termina</Label>
          <Input
            id={`ex-fim-${dia}`}
            type="time"
            className="h-11"
            value={fim}
            onChange={(e) => setFim(e.target.value)}
          />
        </div>
      </div>
      {util ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            className="size-4 accent-[hsl(var(--primary))]"
            checked={semana}
            onChange={(e) => setSemana(e.target.checked)}
          />
          Aplicar de segunda a sexta
        </label>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {ini && fim && min(fim) <= min(ini)
          ? "O expediente termina no mesmo dia. Para a noite e a madrugada, use Sobreaviso."
          : vendedor && !vendedor.usar_horario
            ? `${primeiroNome(vendedor.nome)} ainda não tem horário programado: passa a receber só nos dias cadastrados aqui.`
            : "Substitui o horário dessa pessoa nesse dia."}
      </p>
      <Button
        className="h-11 w-full"
        disabled={invalido || salvar.isPending}
        onClick={() => salvar.mutate()}
      >
        {salvar.isPending ? "Salvando…" : "Salvar expediente"}
      </Button>
    </div>
  );
}

function Chip({
  texto,
  quem,
  nota,
  apagado,
  onRemover,
  removendo,
  onEditar,
  editando = false,
}: {
  texto: string;
  quem: string;
  nota?: string | undefined;
  apagado?: boolean;
  onRemover: () => void;
  removendo: boolean;
  onEditar?: (() => void) | undefined;
  editando?: boolean;
}) {
  return (
    <li
      className={cn(
        "flex items-center gap-2 rounded-full border py-1 pl-3 pr-1 text-sm",
        apagado ? "border-border bg-transparent" : "border-primary/40 bg-primary/15",
      )}
    >
      <span className={cn("font-medium", apagado ? "text-muted-foreground" : "text-foreground")}>
        {quem}
      </span>
      <span className="tabular-nums text-muted-foreground">{texto}</span>
      {nota ? <span className="text-xs text-muted-foreground">· {nota}</span> : null}
      {onEditar ? (
        <BotaoEditar
          ativo={editando}
          onClick={onEditar}
          rotulo={`Ajustar plantão de ${quem}, ${texto}`}
        />
      ) : null}
      <button
        type="button"
        disabled={removendo}
        onClick={onRemover}
        aria-label={`Remover plantão de ${quem}, ${texto}`}
        className="flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <Trash2 className="size-3.5" />
      </button>
    </li>
  );
}

function NovoPlantao({
  vendedores,
  api,
  alvo,
  sugestao: sug,
  onSalvo,
  vendedorFixo,
  editando,
  onCancelar,
}: {
  vendedores: VendedorPlantao[];
  api: Api;
  alvo: { dia: number } | { data: string };
  sugestao: { ini: string; fim: string };
  onSalvo: () => void;
  vendedorFixo?: number | undefined;
  /** Sobreaviso já cadastrado: o formulário vem preenchido e salva por cima (PATCH). */
  editando?: Plantao | undefined;
  onCancelar?: (() => void) | undefined;
}) {
  const uid = useId();
  const [vendedor, setVendedor] = useState<number | null>(
    editando?.vendedor_id ?? vendedorFixo ?? null,
  );
  const [ini, setIni] = useState(editando?.ini ?? sug.ini);
  const [fim, setFim] = useState(editando?.fim ?? sug.fim);
  const semanal = "dia" in alvo;
  const [repetir, setRepetir] = useState<"toda" | "esta" | "proxima">(() =>
    !editando?.alternar_ref || !semanal
      ? "toda"
      : ativa(editando, dataNaSemana(alvo.dia))
        ? "esta"
        : "proxima",
  );
  const alternarRef =
    semanal && repetir !== "toda" ? dataNaSemana(alvo.dia, repetir === "esta" ? 0 : 1) : null;
  const salvar = useMutation({
    mutationFn: () =>
      editando
        ? api(`plantoes/${editando.id}`, {
            method: "PATCH",
            body: { vendedor_id: vendedor, ini, fim, alternar_ref: alternarRef },
          })
        : api("plantoes", {
            method: "POST",
            body: { vendedor_id: vendedor, ini, fim, ...alvo, alternar_ref: alternarRef },
          }),
    onSuccess: () => {
      toast.success(editando ? "Sobreaviso ajustado" : "Sobreaviso salvo");
      onSalvo();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const cruza = ini && fim && min(fim) <= min(ini);
  const invalido = !vendedor || !ini || !fim || ini === fim;
  return (
    <div className="space-y-4 rounded-lg border bg-background/60 p-4">
      <fieldset className={cn("space-y-2", vendedorFixo != null && "hidden")}>
        <legend className="text-sm font-medium text-foreground">Quem fica de sobreaviso</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {vendedores.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={vendedor === v.id}
              onClick={() => setVendedor(v.id)}
              className={cn(
                "h-11 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                vendedor === v.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input bg-background text-foreground hover:bg-accent",
              )}
            >
              {primeiroNome(v.nome)}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-ini`}>Começa</Label>
          <Input
            id={`${uid}-ini`}
            type="time"
            className="h-11"
            value={ini}
            onChange={(e) => setIni(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-fim`}>Termina</Label>
          <Input
            id={`${uid}-fim`}
            type="time"
            className="h-11"
            value={fim}
            onChange={(e) => setFim(e.target.value)}
          />
        </div>
      </div>
      {semanal ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">Repete</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                ["toda", "Toda semana"],
                ["esta", `Semana sim, semana não · a partir de ${ddmm(dataNaSemana(alvo.dia))}`],
                [
                  "proxima",
                  `Semana sim, semana não · a partir de ${ddmm(dataNaSemana(alvo.dia, 1))}`,
                ],
              ] as const
            ).map(([k, rotulo]) => (
              <button
                key={k}
                type="button"
                aria-pressed={repetir === k}
                onClick={() => setRepetir(k)}
                className={cn(
                  "min-h-11 rounded-md border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  repetir === k
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-input bg-background text-muted-foreground hover:bg-accent",
                )}
              >
                {rotulo}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {ini === fim
          ? "O início e o fim precisam ser diferentes."
          : cruza
            ? `Atravessa a meia-noite: termina às ${fim} do dia seguinte.`
            : "Termina no mesmo dia."}
      </p>
      <div className="flex gap-2">
        {onCancelar ? (
          <Button variant="outline" className="h-11 flex-1" onClick={onCancelar}>
            Cancelar
          </Button>
        ) : null}
        <Button
          className="h-11 flex-1"
          disabled={invalido || salvar.isPending}
          onClick={() => salvar.mutate()}
        >
          {salvar.isPending ? "Salvando…" : editando ? "Salvar alterações" : "Salvar sobreaviso"}
        </Button>
      </div>
    </div>
  );
}

/** Botão de lápis que abre o ajuste de um sobreaviso. */
function BotaoEditar({
  ativo,
  onClick,
  rotulo,
}: {
  ativo: boolean;
  onClick: () => void;
  rotulo: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={ativo}
      aria-label={rotulo}
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        ativo ? "bg-accent text-foreground" : "text-muted-foreground",
      )}
    >
      <Pencil className="size-3.5" />
    </button>
  );
}

function Especiais({
  lista,
  vendedores,
  nome,
  api,
  onSalvo,
  onRemover,
  removendo,
}: {
  lista: Plantao[];
  vendedores: VendedorPlantao[];
  nome: Map<number, string>;
  api: Api;
  onSalvo: () => void;
  onRemover: (id: number) => void;
  removendo: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [data, setData] = useState("");
  const [editando, setEditando] = useState<number | null>(null);
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const futuras = lista.filter((p) => (p.data ?? "") >= hoje);
  const porData = new Map<string, Plantao[]>();
  for (const p of futuras) porData.set(p.data!, [...(porData.get(p.data!) ?? []), p]);
  const rotulo = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "2-digit",
      month: "long",
    });

  return (
    <section className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-medium text-foreground">Feriados e datas especiais</h2>
          <p className="text-sm text-muted-foreground">
            Nos horários cadastrados, só esta escala recebe: ela substitui o expediente e o
            sobreaviso.
          </p>
        </div>
        <Button
          size="sm"
          variant={aberto ? "secondary" : "outline"}
          onClick={() => setAberto((a) => !a)}
          aria-expanded={aberto}
        >
          {aberto ? <X className="mr-1 size-4" /> : <CalendarDays className="mr-1 size-4" />}
          {aberto ? "Fechar" : "Data"}
        </Button>
      </div>
      {aberto ? (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <div className="space-y-1.5">
            <Label htmlFor="pl-data">Data</Label>
            <Input
              id="pl-data"
              type="date"
              min={hoje}
              className="h-11 sm:w-56"
              value={data}
              onChange={(e) => setData(e.target.value)}
            />
          </div>
          {data ? (
            <NovoPlantao
              key={data}
              vendedores={vendedores}
              api={api}
              alvo={{ data }}
              sugestao={{ ini: "00:00", fim: "23:59" }}
              onSalvo={() => {
                setAberto(false);
                setData("");
                onSalvo();
              }}
            />
          ) : null}
        </div>
      ) : null}
      {porData.size ? (
        <ul className="divide-y rounded-xl border bg-card">
          {[...porData.entries()].map(([d, ps]) => (
            <li key={d} className="space-y-2 p-4">
              <p className="font-medium capitalize text-foreground">{rotulo(d)}</p>
              <ul className="flex flex-wrap gap-2">
                {ps.map((p) => (
                  <Chip
                    key={p.id}
                    texto={`${p.ini} → ${p.fim}${atravessa(p) ? " (dia seguinte)" : ""}`}
                    quem={primeiroNome(nome.get(p.vendedor_id) ?? "?")}
                    onRemover={() => onRemover(p.id)}
                    removendo={removendo}
                    editando={editando === p.id}
                    onEditar={() => setEditando(editando === p.id ? null : p.id)}
                  />
                ))}
              </ul>
              {ps.map((p) =>
                editando === p.id ? (
                  <NovoPlantao
                    key={`${p.id}-${p.vendedor_id}-${p.ini}-${p.fim}`}
                    vendedores={vendedores}
                    api={api}
                    alvo={{ data: d }}
                    sugestao={{ ini: p.ini, fim: p.fim }}
                    editando={p}
                    onCancelar={() => setEditando(null)}
                    onSalvo={() => {
                      setEditando(null);
                      onSalvo();
                    }}
                  />
                ) : null,
              )}
            </li>
          ))}
        </ul>
      ) : !aberto ? (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          Nenhuma data especial cadastrada.
        </p>
      ) : null}
    </section>
  );
}

function EscolhaVendedor({
  vendedores,
  valor,
  onEscolher,
  legenda,
}: {
  vendedores: VendedorPlantao[];
  valor: number | null;
  onEscolher: (id: number) => void;
  legenda: string;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-foreground">{legenda}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {vendedores.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={valor === v.id}
            onClick={() => onEscolher(v.id)}
            className={cn(
              "h-11 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              valor === v.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-background text-foreground hover:bg-accent",
            )}
          >
            {primeiroNome(v.nome)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function FaixaHorario({
  titulo,
  valor,
  onMudar,
}: {
  titulo: string;
  valor: { ini: string; fim: string };
  onMudar: (v: { ini: string; fim: string }) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-foreground">{titulo}</p>
      <div className="flex items-center gap-2">
        <Input
          type="time"
          aria-label={`${titulo}: começa`}
          className="h-11"
          value={valor.ini}
          onChange={(e) => onMudar({ ...valor, ini: e.target.value })}
        />
        <span className="text-xs text-muted-foreground">até</span>
        <Input
          type="time"
          aria-label={`${titulo}: termina`}
          className="h-11"
          value={valor.fim}
          onChange={(e) => onMudar({ ...valor, fim: e.target.value })}
        />
      </div>
    </div>
  );
}

/** Atalho para o revezamento de fins de semana entre duas pessoas (semana sim, semana não). */
function Revezamento({
  lista,
  vendedores,
  nome,
  api,
  onSalvo,
  children,
}: {
  lista: Plantao[];
  vendedores: VendedorPlantao[];
  nome: Map<number, string>;
  api: Api;
  onSalvo: () => void;
  children: ReactNode;
}) {
  // Revezamento atual = faixas de sábado/domingo marcadas como semana sim, semana não.
  const atuais = lista.filter((p) => (p.dia === 6 || p.dia === 0) && p.alternar_ref);
  const [aberto, setAberto] = useState(false);
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  const [sab, setSab] = useState({ ini: "00:00", fim: "23:59" });
  const [dom, setDom] = useState({ ini: "00:00", fim: "23:59" });

  // Quem está escalado em cada fim de semana (sábado e domingo), pelas faixas cadastradas.
  const fds = [0, 1].map((n) => {
    const nomes = new Set<string>();
    for (const d of [6, 0]) {
      const data = dataNaSemana(d, n);
      for (const p of lista)
        if (p.dia === d && ativa(p, data)) nomes.add(primeiroNome(nome.get(p.vendedor_id) ?? "?"));
    }
    return {
      rotulo: n === 0 ? "Este fim de semana" : "Próximo fim de semana",
      datas: `${ddmm(dataNaSemana(6, n))} e ${ddmm(dataNaSemana(0, n))}`,
      quem: [...nomes],
    };
  });

  const criar = useMutation({
    mutationFn: async () => {
      // Salvar de novo substitui o revezamento anterior (não acumula faixas).
      for (const p of atuais) await api(`plantoes/${p.id}`, { method: "DELETE" });
      // Quem fica "neste" fim de semana: âncora nesta semana; o outro, na próxima.
      for (const [vendedor, semanas] of [
        [a, 0],
        [b, 1],
      ] as const)
        for (const f of [
          { dia: 6, ...sab },
          { dia: 0, ...dom },
        ])
          await api("plantoes", {
            method: "POST",
            body: {
              vendedor_id: vendedor,
              dia: f.dia,
              ini: f.ini,
              fim: f.fim,
              alternar_ref: dataNaSemana(f.dia, semanas),
            },
          });
    },
    onSuccess: () => {
      toast.success("Revezamento salvo");
      setAberto(false);
      onSalvo();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      onSalvo();
    },
  });
  const invalido =
    !a || !b || a === b || sab.ini === sab.fim || dom.ini === dom.fim || criar.isPending;

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-medium text-foreground">Fim de semana: sobreaviso</h2>
          <p className="text-sm text-muted-foreground">
            Revezamento semana sim, semana não. Ajuste quem fica e o horário quando precisar.
          </p>
        </div>
        <Button
          size="sm"
          variant={aberto ? "secondary" : "outline"}
          onClick={() => setAberto((x) => !x)}
          aria-expanded={aberto}
        >
          {aberto ? <X className="mr-1 size-4" /> : <Plus className="mr-1 size-4" />}
          {aberto ? "Fechar" : atuais.length ? "Alterar" : "Revezamento"}
        </Button>
      </div>

      <dl className="grid gap-2 sm:grid-cols-2">
        {fds.map((f) => (
          <div key={f.rotulo} className="rounded-lg border px-3 py-2.5">
            <dt className="text-xs text-muted-foreground">
              {f.rotulo} · <span className="tabular-nums">{f.datas}</span>
            </dt>
            <dd
              className={cn(
                "mt-0.5 font-medium",
                f.quem.length ? "text-foreground" : "text-amber-300/90",
              )}
            >
              {f.quem.length ? f.quem.join(" e ") : "Ninguém escalado"}
            </dd>
          </div>
        ))}
      </dl>

      {aberto ? (
        <div className="space-y-4 rounded-lg border bg-background/60 p-4">
          <EscolhaVendedor
            vendedores={vendedores}
            legenda={`Fica neste fim de semana (${fds[0]!.datas})`}
            valor={a}
            onEscolher={setA}
          />
          <EscolhaVendedor
            vendedores={vendedores}
            legenda={`Fica no próximo (${fds[1]!.datas}) e reveza daí em diante`}
            valor={b}
            onEscolher={setB}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <FaixaHorario titulo="Sábado" valor={sab} onMudar={setSab} />
            <FaixaHorario titulo="Domingo" valor={dom} onMudar={setDom} />
          </div>
          {a && b && a === b ? (
            <p className="text-xs text-destructive">Escolha duas pessoas diferentes.</p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Fora dessas faixas, vale o resto da escala (ou quem recebe fora do expediente).
            </p>
          )}
          {atuais.length ? (
            <p className="text-xs text-muted-foreground">
              Salvar substitui o revezamento atual de sábado e domingo.
            </p>
          ) : null}
          <Button className="h-11 w-full" disabled={invalido} onClick={() => criar.mutate()}>
            {criar.isPending ? "Salvando…" : "Salvar revezamento"}
          </Button>
        </div>
      ) : null}

      <ol className="divide-y rounded-lg border">{children}</ol>
    </section>
  );
}
