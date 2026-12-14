// Aba Regras: os números da decisão de preço, editáveis (tabela pricing_settings). Valem para todas as abas e para o registro.
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DECISAO_PADRAO, regrasDe, type DecisaoConfig } from "@/lib/decisao";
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
import { pisosSugeridos, sugerirAjustes, type SugestaoAjuste } from "@/lib/ajustes-regras";
import { calibrar } from "@/lib/resultado-decisoes";
import { useAvaliacoes } from "@/components/precificacao/ResultadoDecisoes";

type Campo = (typeof CAMPOS_EDITAVEIS)[number];

/** Rótulo e explicação de cada número, agrupados como a decisão os usa. */
const GRUPOS: {
  titulo: string;
  campos: { k: Campo; rotulo: string; un: string; dica: string }[];
}[] = [
  {
    titulo: "Baixar",
    campos: [
      {
        k: "passoMaxPct",
        rotulo: "Passo normal",
        un: "%",
        dica: "Até quanto baixar (ou subir) de uma vez rumo ao mercado e ao histórico.",
      },
      {
        k: "baixarPoucoPct",
        rotulo: "Baixar pouco",
        un: "%",
        dica: 'Teto do "Baixar pouco"; também é o degrau dado pelo pickup muito atrás.',
      },
      {
        k: "baixarMedioPp",
        rotulo: "Degrau médio a partir de",
        un: "p.p. abaixo",
        dica: "Atraso que dispara o degrau médio.",
      },
      {
        k: "baixarMedioCarros",
        rotulo: "…e pelo menos",
        un: "carros",
        dica: "Numa frota pequena, poucos p.p. podem ser um carro só.",
      },
      {
        k: "baixarMedioPct",
        rotulo: "Degrau médio: baixar pelo menos",
        un: "%",
        dica: "Revisar canais vira Baixar com este %.",
      },
      {
        k: "baixarFortePp",
        rotulo: "Degrau forte a partir de",
        un: "p.p. abaixo",
        dica: "Atraso que dispara o degrau forte.",
      },
      {
        k: "baixarForteCarros",
        rotulo: "…e pelo menos",
        un: "carros",
        dica: "Carros a menos exigidos para o degrau forte.",
      },
      {
        k: "baixarFortePct",
        rotulo: "Degrau forte: baixar pelo menos",
        un: "%",
        dica: "Menos quando já somos mais baratos que o mercado com cotação confiável: aí é Revisar canais.",
      },
      {
        k: "travaAtrasoPp",
        rotulo: "Soltar travas do passado a partir de",
        un: "p.p. abaixo",
        dica: '"Mês que já esgotou cedo" e "época que lota" deixam de segurar o Baixar.',
      },
      {
        k: "pickupMuitoAtras",
        rotulo: "Pickup muito atrás: até",
        un: "× ano anterior",
        dica: "0,6 = 60% das reservas do ano anterior no mês; sobe um degrau.",
      },
    ],
  },
  {
    titulo: "Subir",
    campos: [
      {
        k: "subirFortePp",
        rotulo: "Subir forte a partir de",
        un: "p.p. acima",
        dica: "Folga que dispara o subir forte.",
      },
      {
        k: "subirForteCarros",
        rotulo: "…e pelo menos",
        un: "carros",
        dica: "Só vale quando a data não tem meta do melhor ano.",
      },
      {
        k: "subirFortePct",
        rotulo: "Subir forte: pelo menos",
        un: "%",
        dica: "Vale mesmo acima do mercado, se está vendendo à frente do melhor ano.",
      },
    ],
  },
  {
    titulo: "Geral",
    campos: [
      {
        k: "minMudancaPct",
        rotulo: "Mudança mínima",
        un: "%",
        dica: "Abaixo disso a sugestão vira Manter.",
      },
    ],
  },
];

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

  return (
    <div className="space-y-4">
      <Card className="space-y-2 p-4 text-sm">
        <h2 className="font-semibold">Sugestões de ajuste</h2>
        {ajustes.length ? (
          ajustes.map((a) => (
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
          ))
        ) : (
          <p className="text-xs text-muted-foreground">
            Nenhuma por enquanto. O sistema compara os resultados das sugestões seguidas (aba
            Resultados) e propõe ajustes quando há pelo menos 20 decisões avaliadas em cada faixa.
            Nada muda sem você aplicar.
          </p>
        )}
      </Card>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <div>
          <h2 className="font-semibold">Regras da decisão de preço</h2>
          <div className="text-xs text-muted-foreground">
            Valem para a fila, todas as abas e o registro diário (versão {versaoRegras(q.data)}).
            Campo vazio = padrão.
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!mudou || salvando}
            onClick={() => setRascunho(q.data ?? {})}
          >
            Desfazer
          </Button>
          <Button variant="outline" size="sm" disabled={salvando} onClick={() => setRascunho({})}>
            Voltar ao padrão
          </Button>
          <Button size="sm" disabled={!mudou || salvando} onClick={() => void gravar()}>
            {salvando ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </Card>
      {GRUPOS.map((g) => (
        <Card key={g.titulo} className="space-y-2 p-4">
          <h2 className="font-semibold">{g.titulo}</h2>
          <div className="grid gap-2 md:grid-cols-2">
            {g.campos.map((c) => (
              <label key={c.k} className="flex items-center gap-2 text-sm" title={c.dica}>
                <span className="min-w-0 flex-1 sm:w-64 sm:flex-none">{c.rotulo}</span>
                <Input
                  className="h-8 w-20 text-right tabular-nums"
                  inputMode="decimal"
                  placeholder={String(DECISAO_PADRAO[c.k] as DecisaoConfig[Campo])}
                  value={rascunho[c.k] != null ? String(rascunho[c.k]) : ""}
                  onChange={(e) => setCampo(c.k, e.target.value)}
                />
                <span className="text-xs text-muted-foreground">
                  {c.un}
                  {rascunho[c.k] == null ? " (padrão)" : ""}
                </span>
              </label>
            ))}
          </div>
        </Card>
      ))}
      <Card className="space-y-2 p-4">
        <h2 className="font-semibold">Piso de preço por categoria</h2>
        <p className="text-xs text-muted-foreground">
          A fila nunca sugere baixar abaixo deste valor (diária, US$). Onde a Dinheiro na mesa tem
          um mínimo histórico maior para a época, vale o maior. &quot;Sugestão&quot; = a menor
          diária média (10% mais baixas) das datas que encheram 80%+ da frota nos anos anteriores; é
          a diária paga nas reservas, não a cotação do site.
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
