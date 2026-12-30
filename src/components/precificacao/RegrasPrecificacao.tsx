// Aba Regras: os números da decisão de preço, editáveis (tabela pricing_settings). Valem para todas as abas e para o registro.
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DECISAO_PADRAO,
  regrasDe,
  SUBIR_MEDIO_CARROS,
  SUBIR_MEDIO_PCT,
  SUBIR_MEDIO_PP,
  SUBIR_PASSO_PCT,
  type Decisao,
} from "@/lib/decisao";
import { DEFAULT_CRIT, priorityRows } from "@/lib/prioridades";
import { Ajuda } from "@/components/precificacao/Ajuda";
import { useDecisorPadrao } from "@/components/precificacao/decisor-padrao";
import { nomeCategoria } from "@/lib/demanda-preco";
import { usePace } from "@/lib/occupancy-pace";
import {
  CAMPOS_EDITAVEIS,
  diffRegras,
  useHistoricoRegras,
  useRegrasPrecificacao,
  useSalvarRegras,
  versaoRegras,
  type RegrasPrecificacao as Regras,
} from "@/lib/regras-precificacao";
import {
  efeitoRegras,
  pisosSugeridos,
  sugerirAjustes,
  type EfeitoRegras,
  type SugestaoAjuste,
} from "@/lib/ajustes-regras";
import { calibrar } from "@/lib/resultado-decisoes";
import { useAvaliacoes } from "@/components/precificacao/ResultadoDecisoes";

type Campo = (typeof CAMPOS_EDITAVEIS)[number];

const num = (v: string) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export function RegrasPrecificacao() {
  const q = useRegrasPrecificacao();
  const salvar = useSalvarRegras();
  const pace = usePace();
  const categorias = useMemo(
    () => [...new Set((pace.data?.payload?.linhas ?? []).map((l) => l.c))].sort(),
    [pace.data],
  );
  const [rascunho, setRascunho] = useState<Regras>({});
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (q.data) setRascunho(q.data);
  }, [q.data]);
  const ef = regrasDe(rascunho);
  const semPiso = categorias.filter((c) => ef.pisos[c] == null).length;
  const hist = useHistoricoRegras();
  const { avs } = useAvaliacoes();
  const ajustes = useMemo(
    () => sugerirAjustes(calibrar(avs), q.data, q.data?._ignoradas ?? {}),
    [avs, q.data],
  );
  const pisosSug = useMemo(
    () =>
      pace.data?.payload ? pisosSugeridos(pace.data.payload.linhas, pace.data.payload.hoje) : {},
    [pace.data],
  );
  // Sugestão aceita/ignorada grava na hora (com motivo no histórico), sem depender do Salvar.
  const aplicarAjuste = async (a: SugestaoAjuste, aceitar: boolean) => {
    const atual = q.data ?? {};
    const hoje = new Date().toISOString().slice(0, 10);
    const novo: Regras = aceitar
      ? { ...atual, [a.campo]: a.para }
      : { ...atual, _ignoradas: { ...(atual._ignoradas ?? {}), [a.chave]: hoje } };
    const erro = await salvar(
      novo,
      atual,
      aceitar
        ? `Sugestão aceita: ${a.titulo} ${a.de}% → ${a.para}%. ${a.porque}`
        : `Sugestão ignorada: ${a.titulo} ${a.de}% → ${a.para}%`,
    );
    if (erro) toast.error(erro);
    else toast.success(aceitar ? "Regra ajustada" : "Sugestão ignorada por 30 dias");
  };
  const mudou = JSON.stringify(rascunho) !== JSON.stringify(q.data ?? {});

  // O efeito do rascunho na fila de hoje. Adiado: recalcular ~1.400 datas a cada tecla travaria a digitação.
  const payload = pace.data?.payload ?? null;
  const testado = useDeferredValue(rascunho);
  const emVigor = useDecisorPadrao(payload);
  const teste = useDecisorPadrao(payload, testado);
  const decidirTudo = (x: typeof emVigor) =>
    !payload || !x.model || !x.decide
      ? null
      : priorityRows(
          x.model,
          payload.hoje,
          { from: payload.hoje, to: payload.ate, category: null, minLead: 0, maxLead: 9999 },
          DEFAULT_CRIT,
        )
          .map((r) => x.decide!(r))
          .filter((d): d is Decisao => d != null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const antes = useMemo(() => (mudou ? decidirTudo(emVigor) : null), [mudou, emVigor.decide]);
  const efeito = useMemo(() => {
    const depois = antes ? decidirTudo(teste) : null;
    return antes && depois ? efeitoRegras(antes, depois) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [antes, teste.decide]);
  const calculando = testado !== rascunho || !efeito;

  const setCampo = (k: Campo, v: string) => {
    const n = num(v);
    setRascunho((r) => {
      const x = { ...r };
      if (v.trim() === "" || n == null || n === DECISAO_PADRAO[k]) delete x[k];
      else (x as Record<string, number>)[k] = n;
      return x;
    });
  };
  const setPiso = (c: string, v: string) => {
    const n = num(v);
    setRascunho((r) => {
      const p = { ...(r.pisos ?? {}) };
      if (v.trim() === "" || n == null || n <= 0) delete p[c];
      else p[c] = n;
      const x: Regras = { ...r, pisos: p };
      if (!Object.keys(p).length) delete x.pisos;
      return x;
    });
  };
  const gravar = async () => {
    setSalvando(true);
    const erro = await salvar(rascunho, q.data ?? {}, "Ajuste manual na aba Regras");
    setSalvando(false);
    if (erro) toast.error(erro);
    else toast.success("Regras salvas: todas as abas já usam os números novos");
  };

  /** O número editável dentro da frase; `escala` mostra uma fração como porcentagem (0,6 = 60). */
  const campo = (k: Campo, escala = 1) => {
    const padrao = Math.round(Number(DECISAO_PADRAO[k]) * escala * 100) / 100;
    const v = rascunho[k];
    return (
      <Input
        key={k}
        className={`mx-1 inline-block h-8 w-14 px-1 text-center font-semibold tabular-nums ${v != null ? "border-warning" : ""}`}
        inputMode="decimal"
        aria-label={ROTULO[k]}
        title={`${ROTULO[k]} (padrão: ${padrao})`}
        placeholder={String(padrao)}
        value={v != null ? String(Math.round(Number(v) * escala * 100) / 100) : ""}
        onChange={(e) => {
          const n = num(e.target.value);
          setCampo(k, e.target.value.trim() === "" || n == null ? "" : String(n / escala));
        }}
      />
    );
  };

  return (
    <div className="space-y-4">
      {ajustes.length ? (
        <Card className="space-y-2 p-4 text-sm">
          <h2 className="font-semibold">Sugestões de ajuste</h2>
          {ajustes.map((a) => (
            <div
              key={a.chave}
              className="space-y-1 rounded-md border border-warning/50 bg-warning/5 p-3"
            >
              <div className="font-medium">
                <Lightbulb className="mr-1 inline size-3.5 align-text-bottom" aria-hidden />
                {a.titulo}: {a.de}% → {a.para}%
              </div>
              <p className="text-xs text-muted-foreground">{a.porque}</p>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void aplicarAjuste(a, true)}>
                  Aplicar
                </Button>
                <Button size="sm" variant="outline" onClick={() => void aplicarAjuste(a, false)}>
                  Ignorar
                </Button>
              </div>
            </div>
          ))}
        </Card>
      ) : null}
      {/* Gruda no topo: o efeito e o Salvar ficam à vista enquanto se mexe nos números lá embaixo. */}
      <Card className="sticky top-16 z-10 flex flex-wrap items-center justify-between gap-3 p-4 text-sm lg:top-2">
        <div className="min-w-0 flex-1" aria-live="polite">
          {mudou ? (
            <Efeito efeito={efeito} calculando={calculando} />
          ) : (
            <>
              <p className="font-semibold">Mude um número para ver o efeito antes de salvar</p>
              <p className="text-xs text-muted-foreground">
                Vale para a fila e todas as abas. Em branco, usa o padrão. Versão{" "}
                {versaoRegras(q.data)}.
              </p>
            </>
          )}
        </div>
        <div className="flex gap-2">
          {mudou ? (
            <Button
              variant="outline"
              size="sm"
              disabled={salvando}
              onClick={() => setRascunho(q.data ?? {})}
            >
              Desfazer
            </Button>
          ) : null}
          <Button variant="outline" size="sm" disabled={salvando} onClick={() => setRascunho({})}>
            Voltar ao padrão
          </Button>
          <Button size="sm" disabled={!mudou || salvando} onClick={() => void gravar()}>
            {salvando ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </Card>
      <Card className="p-4">
        <h2 className="pb-2 font-semibold">Vendendo menos que o melhor ano: quanto baixar</h2>
        <Degrau pct={ef.passoMaxPct} cor="bg-info">
          Até {ef.baixarMedioPp} pontos atrás, baixa até {campo("passoMaxPct")}%
        </Degrau>
        <Degrau pct={ef.baixarMedioPct} cor="bg-info">
          A partir de {campo("baixarMedioPp")} pontos e {campo("baixarMedioCarros")} carros a menos,
          baixa pelo menos {campo("baixarMedioPct")}%
        </Degrau>
        <Degrau pct={ef.baixarFortePct} cor="bg-info">
          A partir de {campo("baixarFortePp")} pontos e {campo("baixarForteCarros")} carros a menos,
          baixa pelo menos {campo("baixarFortePct")}%
        </Degrau>
        <Degrau pct={ef.baixarPoucoPct} cor="bg-info">
          Quando só o mercado ou só o histórico pede, baixa até {campo("baixarPoucoPct")}%
        </Degrau>
        <Degrau>
          Reservas do mês em {campo("pickupMuitoAtras", 100)}% ou menos do ano passado: o desconto
          sobe um degrau
        </Degrau>
        <Degrau>
          Época que costuma lotar não baixa, a não ser com {campo("travaAtrasoPp")} pontos ou mais
          de atraso
        </Degrau>
      </Card>
      <Card className="p-4">
        <h2 className="pb-2 font-semibold">Vendendo mais que o melhor ano: quanto subir</h2>
        <Degrau pct={SUBIR_PASSO_PCT} cor="bg-success">
          Até {SUBIR_MEDIO_PP} pontos à frente, sobe pelo menos {SUBIR_PASSO_PCT}%
        </Degrau>
        <Degrau pct={SUBIR_MEDIO_PCT} cor="bg-success">
          De {SUBIR_MEDIO_PP} a {ef.subirFortePp} pontos, sobe pelo menos {SUBIR_MEDIO_PCT}%
        </Degrau>
        <Degrau pct={ef.subirFortePct} cor="bg-success">
          A partir de {campo("subirFortePp")} pontos, sobe pelo menos {campo("subirFortePct")}%
        </Degrau>
        <Degrau>
          Os degraus de cima também pedem carros a mais: {SUBIR_MEDIO_CARROS} no do meio e{" "}
          {campo("subirForteCarros")} no mais alto
        </Degrau>
      </Card>
      <Card className="p-4">
        <h2 className="pb-2 font-semibold">Sempre</h2>
        <Degrau>
          Mudança menor que {campo("minMudancaPct")}% não é sugerida: não muda a venda
        </Degrau>
      </Card>
      <Card className="space-y-2 p-4">
        <div className="flex items-center gap-1.5">
          <h2 className="font-semibold">Piso: o menor preço de cada categoria</h2>
          <Ajuda titulo="Piso de preço">
            <p>
              Diária em US$ abaixo da qual a fila nunca sugere baixar. Onde a aba Mesa e pátio tem
              um mínimo histórico maior para a época, vale o maior.
            </p>
            <p>
              Sugestão = a diária das datas que encheram 80% ou mais da frota nos anos anteriores,
              considerando as 10% mais baratas. É a diária paga nas reservas, não a cotação do site.
            </p>
          </Ajuda>
        </div>
        <p className={`text-sm ${semPiso ? "text-warning" : "text-muted-foreground"}`}>
          {semPiso
            ? `${semPiso} de ${categorias.length} categorias sem piso: nelas, só o mínimo histórico da época segura o desconto.`
            : "A fila nunca sugere baixar abaixo destes valores."}
        </p>
        {Object.keys(pisosSug).length ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setRascunho((r) => ({
                ...r,
                pisos: {
                  ...Object.fromEntries(Object.entries(pisosSug).map(([c, x]) => [c, x.valor])),
                  ...(r.pisos ?? {}),
                },
              }))
            }
          >
            Preencher os vazios com a sugestão
          </Button>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {categorias.map((c) => (
            <label
              key={c}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border/60 bg-background/30 px-3 py-2 text-sm"
            >
              <span className="min-w-0 flex-1 truncate font-medium">{nomeCategoria(c)}</span>
              <span className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">US$</span>
                <Input
                  className="h-8 w-20 text-right tabular-nums"
                  inputMode="decimal"
                  placeholder="—"
                  value={ef.pisos[c] != null ? String(ef.pisos[c]) : ""}
                  onChange={(e) => setPiso(c, e.target.value)}
                />
              </span>
              {pisosSug[c] ? (
                <button
                  type="button"
                  className="w-full text-right text-xs whitespace-nowrap text-link hover:underline"
                  title={`${pisosSug[c]!.datas} datas cheias nos anos anteriores`}
                  onClick={() => setPiso(c, String(pisosSug[c]!.valor))}
                >
                  sugestão: US$ {pisosSug[c]!.valor}
                </button>
              ) : null}
            </label>
          ))}
        </div>
      </Card>
      <Card className="space-y-2 p-4 text-sm">
        <h2 className="font-semibold">Histórico de mudanças</h2>
        {hist.data?.length ? (
          <ul className="space-y-2 text-xs">
            {hist.data.map((h) => {
              const d = diffRegras(h.antes ?? {}, h.depois ?? {});
              return (
                <li key={h.changed_at} className="border-t border-border pt-2">
                  <div className="text-muted-foreground">
                    {new Date(h.changed_at).toLocaleString("pt-BR")} · {h.changed_by_email ?? "—"}
                  </div>
                  {h.motivo ? <div>{h.motivo}</div> : null}
                  {d.length ? <div className="text-muted-foreground">{d.join(" · ")}</div> : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">
            Nenhuma mudança registrada ainda (ou a tabela de histórico ainda não foi criada).
          </p>
        )}
      </Card>
    </div>
  );
}

/** Nome de cada número, para o leitor de tela e o balão. */
const ROTULO: Record<Campo, string> = {
  passoMaxPct: "Maior desconto quando o atraso é pequeno",
  baixarPoucoPct: "Desconto quando só um sinal pede",
  baixarMedioPp: "Atraso do degrau do meio, em pontos",
  baixarMedioCarros: "Carros a menos do degrau do meio",
  baixarMedioPct: "Desconto do degrau do meio",
  baixarFortePp: "Atraso do degrau mais alto, em pontos",
  baixarForteCarros: "Carros a menos do degrau mais alto",
  baixarFortePct: "Desconto do degrau mais alto",
  travaAtrasoPp: "Atraso que libera baixar em época que costuma lotar",
  pickupMuitoAtras: "Reservas do mês contra o ano passado, em %",
  subirFortePp: "Adiantamento do degrau mais alto, em pontos",
  subirForteCarros: "Carros a mais do degrau mais alto",
  subirFortePct: "Aumento do degrau mais alto",
  minMudancaPct: "Menor mudança sugerida",
};

/** Uma regra escrita como frase, com a barra do tamanho da mudança. */
function Degrau({ children, pct, cor }: { children: ReactNode; pct?: number; cor?: string }) {
  return (
    <div className="grid items-center gap-x-6 gap-y-2 border-t border-border py-2.5 text-sm sm:grid-cols-[1fr_12rem]">
      <p className="leading-9">{children}</p>
      {pct != null ? (
        <span className="h-3 overflow-hidden rounded bg-muted/50" aria-hidden>
          <span
            className={`block h-full rounded transition-[width] ${cor}`}
            style={{ width: `${Math.min(100, (pct / 25) * 100)}%` }}
          />
        </span>
      ) : null}
    </div>
  );
}

function Efeito({ efeito, calculando }: { efeito: EfeitoRegras | null; calculando: boolean }) {
  if (!efeito) return <p className="text-muted-foreground">Calculando o efeito na fila de hoje…</p>;
  return (
    <div className={calculando ? "opacity-50" : ""}>
      <p className="font-semibold">
        {efeito.mudam
          ? `Mudaria ${efeito.mudam} de ${efeito.total} datas que a fila decide hoje`
          : "Não mudaria nada na fila de hoje"}
      </p>
      <p className="text-xs text-muted-foreground">
        {efeito.mudam
          ? `${efeito.grupos.map((g) => `${g.n} ${g.n === 1 ? g.texto.replace(/^(\w+)m\b/, "$1") : g.texto}`).join(" · ")}.`
          : "O número novo só pesa em situações que não existem hoje."}
        {" Nada é salvo até você clicar em Salvar."}
      </p>
    </div>
  );
}
