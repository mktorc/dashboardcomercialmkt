// Aba Regras: os números da decisão de preço, editáveis (tabela pricing_settings). Valem para todas as abas e para o registro.
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DECISAO_PADRAO, regrasDe, type DecisaoConfig } from "@/lib/decisao";
import { nomeCategoria } from "@/lib/demanda-preco";
import { usePace } from "@/lib/occupancy-pace";
import {
  CAMPOS_EDITAVEIS,
  useRegrasPrecificacao,
  useSalvarRegras,
  versaoRegras,
  type RegrasPrecificacao as Regras,
} from "@/lib/regras-precificacao";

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
        dica: "Mesmo já abaixo do mercado.",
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
        dica: "Carros a mais exigidos.",
      },
      {
        k: "subirFortePct",
        rotulo: "Subir forte: pelo menos",
        un: "%",
        dica: "Salvo se já estamos muito acima do mercado.",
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
    const erro = await salvar(rascunho);
    setSalvando(false);
    if (erro) toast.error(erro);
    else toast.success("Regras salvas: todas as abas já usam os números novos");
  };

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <div>
          <div className="font-medium">Regras da decisão de preço</div>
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
          <div className="text-sm font-medium">{g.titulo}</div>
          <div className="grid gap-2 md:grid-cols-2">
            {g.campos.map((c) => (
              <label key={c.k} className="flex items-center gap-2 text-sm" title={c.dica}>
                <span className="w-64 shrink-0">{c.rotulo}</span>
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
        <div className="text-sm font-medium">Piso de preço por categoria</div>
        <p className="text-xs text-muted-foreground">
          A fila nunca sugere baixar abaixo deste valor (diária, US$). Onde a Dinheiro na mesa tem
          um mínimo histórico maior para a época, vale o maior.
        </p>
        <div className="grid gap-2 md:grid-cols-3">
          {categorias.map((c) => (
            <label key={c} className="flex items-center gap-2 text-sm">
              <span className="w-44 shrink-0 truncate">{nomeCategoria(c)}</span>
              <span className="text-xs text-muted-foreground">US$</span>
              <Input
                className="h-8 w-20 text-right tabular-nums"
                inputMode="decimal"
                placeholder="—"
                value={ef.pisos[c] != null ? String(ef.pisos[c]) : ""}
                onChange={(e) => setPiso(c, e.target.value)}
              />
            </label>
          ))}
        </div>
      </Card>
    </div>
  );
}
