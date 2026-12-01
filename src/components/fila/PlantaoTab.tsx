// Fila de Leads → aba "Plantão": escala de quem recebe os leads fora do expediente.
// Regra (SQL fila_plantao_ids / fila_cobertura_ids, sql-para-gravar/fila_plantoes.sql):
// ninguém no horário normal → rodízio entre quem está de plantão no momento; sem plantão cadastrado
// para o momento → quem tem "Recebe fora do expediente". Data especial substitui a escala semanal.
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, Moon, Plus, Trash2, X } from "lucide-react";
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

/** Faixas de plantão que ocupam o dia `d` NESTA semana (inclui a madrugada de faixas da véspera). */
function plantaoNoDia(lista: Plantao[], d: number): (Seg & { p: Plantao })[] {
  const out: (Seg & { p: Plantao })[] = [];
  const data = dataNaSemana(d);
  for (const p of lista) {
    if (p.dia == null) continue;
    if (p.dia === d && ativa(p, data))
      // "23:59" = até o fim do dia (o campo de hora não aceita 24:00).
      out.push({ de: min(p.ini), ate: atravessa(p) || p.fim === "23:59" ? 1440 : min(p.fim), p });
    if (atravessa(p) && p.dia === (d + 6) % 7 && ativa(p, addDias(data, -1)))
      out.push({ de: 0, ate: min(p.fim), p });
  }
  return out;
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
    queryFn: () => api<{ plantoes: Plantao[]; agora: number[] }>("plantoes"),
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
      toast.success("Plantão removido");
      atualizar();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const semanais = lista.filter((p) => p.dia != null);
  const especiais = lista.filter((p) => p.data != null);
  const cobreAntigo = vendedores.filter((v) => v.cobre_fora_expediente).map((v) => v.nome);

  return (
    <div className="mt-4 space-y-5">
      <AgoraCard
        vendedores={vendedores}
        plantaoAgora={(q.data?.agora ?? []).map((id) => nome.get(id) ?? `#${id}`)}
        cobreAntigo={cobreAntigo}
        carregando={q.isLoading}
      />

      <section className="space-y-3">
        <div className="space-y-1">
          <h2 className="font-medium text-foreground">Segunda a sexta: noites e madrugadas</h2>
          <p className="text-sm text-muted-foreground">
            Cada dia mostra as 24 horas. Expediente vem do horário programado na aba Equipe; fora
            dele, quem está de sobreaviso recebe os leads.
          </p>
        </div>
        <ol className="divide-y rounded-xl border bg-card">
          {DIAS_UTEIS.map((d) => (
            <DiaLinha
              key={d}
              dia={d}
              vendedores={vendedores}
              plantoes={semanais}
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
            plantoes={semanais}
            nome={nome}
            cobreAntigo={cobreAntigo}
            api={api}
            onSalvo={atualizar}
            onRemover={(id) => remover.mutate(id)}
            removendo={remover.isPending}
          />
        ))}
      </Revezamento>

      <Especiais
        lista={especiais}
        vendedores={vendedores}
        nome={nome}
        api={api}
        onSalvo={atualizar}
        onRemover={(id) => remover.mutate(id)}
        removendo={remover.isPending}
      />
    </div>
  );
}

function AgoraCard({
  vendedores,
  plantaoAgora,
  cobreAntigo,
  carregando,
}: {
  vendedores: VendedorPlantao[];
  plantaoAgora: string[];
  cobreAntigo: string[];
  carregando: boolean;
}) {
  const noHorario = vendedores.filter((v) => recebendo(v)).map((v) => primeiroNome(v.nome));
  let titulo: string;
  let texto: string;
  let alerta = false;
  if (noHorario.length) {
    titulo = "Agora é expediente";
    texto = `Rodízio normal entre ${noHorario.join(", ")}. O plantão só entra quando ninguém estiver no horário.`;
  } else if (plantaoAgora.length) {
    titulo = "Agora é plantão";
    texto = `Os leads vão em rodízio para ${plantaoAgora.map(primeiroNome).join(", ")}.`;
  } else if (cobreAntigo.length) {
    titulo = "Fora do expediente, sem plantão cadastrado";
    texto = `Os leads vão para quem recebe fora do expediente: ${cobreAntigo.map(primeiroNome).join(", ")}.`;
  } else {
    titulo = "Ninguém cobrindo agora";
    texto = "Os leads ficam sem vendedor até alguém ligar a chave ou entrar de plantão.";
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
  tipo: "expediente" | "sobreaviso" | "vazio";
  nomes: string[];
  fontes: Plantao[];
};

/**
 * Agenda das 24 h do dia `d` nesta semana: expediente (horário programado), sobreaviso ou buraco.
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
    const e = exp.filter((x) => x.de <= de && x.ate >= ate);
    const p = e.length ? [] : pl.filter((x) => x.de <= de && x.ate >= ate);
    const item: ItemAgenda = e.length
      ? { de, ate, tipo: "expediente", nomes: e.map((x) => x.nome), fontes: [] }
      : p.length
        ? {
            de,
            ate,
            tipo: "sobreaviso",
            nomes: [...new Set(p.map((x) => x.nome))].sort(),
            fontes: [...new Set(p.map((x) => x.p))],
          }
        : { de, ate, tipo: "vazio", nomes: [], fontes: [] };
    const u = out[out.length - 1];
    // Expediente vira uma faixa só; sobreaviso junta enquanto as mesmas pessoas cobrem.
    if (
      u &&
      u.tipo === item.tipo &&
      (item.tipo !== "sobreaviso" || u.nomes.join() === item.nomes.join())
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
  const d = p.dia ?? 0;
  const fim = atravessa(p) ? `${DIA_LONGO[(d + 1) % 7]!.toLowerCase()} ${p.fim}` : p.fim;
  return `${DIA_LONGO[d]} ${p.ini} → ${fim}${p.alternar_ref ? " · semana sim, semana não" : ""}`;
}

function DiaLinha({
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
  const [ajustando, setAjustando] = useState<number | null>(null);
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
          {aberto ? "Fechar" : "Sobreaviso"}
        </Button>
      </div>

      <ul className="space-y-1">
        {agenda.map((it, i) => (
          <li key={`${it.de}-${it.tipo}`} className="space-y-1">
            <div className="grid grid-cols-[6.75rem_minmax(0,1fr)] items-center gap-3 text-sm">
              <span className="tabular-nums text-muted-foreground">{faixaTxt(it)}</span>
              {it.tipo === "expediente" ? (
                <span className="text-muted-foreground">Expediente</span>
              ) : it.tipo === "sobreaviso" ? (
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate rounded-full border border-primary/40 bg-primary/15 px-2.5 py-0.5 font-medium text-foreground">
                    {juntar(it.nomes)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAjustando(ajustando === i ? null : i)}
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
            {ajustando === i && it.tipo === "sobreaviso" ? (
              <ul className="ml-[7.5rem] space-y-1 rounded-lg border bg-background/60 p-2">
                {it.fontes.map((f) => (
                  <li key={f.id} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-foreground">
                        {primeiroNome(nome.get(f.vendedor_id) ?? "?")}
                      </span>{" "}
                      <span className="text-muted-foreground">{fonteTxt(f)}</span>
                    </span>
                    <button
                      type="button"
                      disabled={removendo}
                      onClick={() => onRemover(f.id)}
                      aria-label={`Remover: ${primeiroNome(nome.get(f.vendedor_id) ?? "?")}, ${fonteTxt(f)}`}
                      className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>

      {aberto ? (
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
      ) : null}
    </li>
  );
}

/** Sugere a faixa noturna: do fim do expediente até 08:00 do dia seguinte. */
function sugestao(expediente: Seg[]): { ini: string; fim: string } {
  const ult = expediente[expediente.length - 1];
  return { ini: ult ? hm(ult.ate) : "18:00", fim: "08:00" };
}

function Chip({
  texto,
  quem,
  nota,
  apagado,
  onRemover,
  removendo,
}: {
  texto: string;
  quem: string;
  nota?: string | undefined;
  apagado?: boolean;
  onRemover: () => void;
  removendo: boolean;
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
}: {
  vendedores: VendedorPlantao[];
  api: Api;
  alvo: { dia: number } | { data: string };
  sugestao: { ini: string; fim: string };
  onSalvo: () => void;
}) {
  const [vendedor, setVendedor] = useState<number | null>(null);
  const [ini, setIni] = useState(sug.ini);
  const [fim, setFim] = useState(sug.fim);
  const [repetir, setRepetir] = useState<"toda" | "esta" | "proxima">("toda");
  const semanal = "dia" in alvo;
  const alternarRef =
    semanal && repetir !== "toda" ? dataNaSemana(alvo.dia, repetir === "esta" ? 0 : 1) : null;
  const salvar = useMutation({
    mutationFn: () =>
      api("plantoes", {
        method: "POST",
        body: { vendedor_id: vendedor, ini, fim, ...alvo, alternar_ref: alternarRef },
      }),
    onSuccess: () => {
      toast.success("Plantão salvo");
      onSalvo();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const cruza = ini && fim && min(fim) <= min(ini);
  const invalido = !vendedor || !ini || !fim || ini === fim;
  return (
    <div className="space-y-4 rounded-lg border bg-background/60 p-4">
      <fieldset className="space-y-2">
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
          <Label htmlFor="pl-ini">Começa</Label>
          <Input
            id="pl-ini"
            type="time"
            className="h-11"
            value={ini}
            onChange={(e) => setIni(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pl-fim">Termina</Label>
          <Input
            id="pl-fim"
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
      <Button
        className="h-11 w-full"
        disabled={invalido || salvar.isPending}
        onClick={() => salvar.mutate()}
      >
        {salvar.isPending ? "Salvando…" : "Salvar sobreaviso"}
      </Button>
    </div>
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
            No dia cadastrado, esta escala vale no lugar da semanal.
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
                  />
                ))}
              </ul>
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
