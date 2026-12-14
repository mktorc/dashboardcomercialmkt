import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TODAS, nomeCategoria, type Alerta } from "@/lib/demanda-preco";
import { InfoTip } from "@/components/precificacao/DemandaPreco";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesTxt = (m: string) =>
  /^\d{4}-\d{2}$/.test(m) ? `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}` : m;

/** Ordem de leitura: primeiro o que mexe em preço/abertura de um mês, depois os padrões de 12 meses. */
const ORDEM_ACAO: Record<string, number> = {
  "Subir preço da categoria": 0,
  "Parar de vender o carro mais barato": 1,
  "Fazer promoção (vendas fracas)": 2,
  "Revisar preço / testar redução": 3,
  "Revisar desconto de última hora": 4,
};

/**
 * Ações da análise Demanda & Preço (Orlando): as de um mês abrem a fila naquela categoria e mês; as de padrão
 * (últimos 12 meses) só informam. Meses sem sinal não aparecem: o mapa "Reservas por mês" já mostra os números.
 */
export function SinaisDemanda({
  alertas,
  hoje,
  onVer,
}: {
  alertas: Alerta[];
  hoje: string;
  onVer?: ((categoria: string | null, mes: string) => void) | undefined;
}) {
  const lista = [...alertas].sort(
    (a, b) => (ORDEM_ACAO[a.acao] ?? 9) - (ORDEM_ACAO[b.acao] ?? 9) || a.mes.localeCompare(b.mes),
  );
  const catTxt = (c: string) => (c === TODAS ? "todas as categorias" : nomeCategoria(c));
  const ehMes = (a: Alerta) => /^\d{4}-\d{2}$/.test(a.mes);
  const mensais = lista.filter((a) => ehMes(a) && a.mes >= hoje.slice(0, 7));
  // Padrões de 12 meses: agrupa a mesma ação numa linha só, com as categorias e os motivos juntos.
  const padroes = new Map<string, Alerta[]>();
  for (const a of lista) if (!ehMes(a)) padroes.set(a.acao, [...(padroes.get(a.acao) ?? []), a]);
  if (!mensais.length && !padroes.size) return null;
  return (
    <Card className="space-y-2 p-4">
      <div className="flex items-center gap-1.5">
        <h2 className="font-semibold">Sinais do mês</h2>
        <InfoTip>
          Leitura do mês inteiro: reservas contra a mesma data do ano anterior, ADR, sazonalidade do
          mercado (NTTO) e antecedência. Quem decide o preço de cada data é a fila das Prioridades;
          quando as duas discordarem, vale a fila.
        </InfoTip>
      </div>
      <ul className="divide-y divide-border text-sm">
        {mensais.map((a, i) => (
          <li key={i} className="flex items-center gap-3 py-1.5">
            <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">
              {mesTxt(a.mes)}
            </span>
            <span className="min-w-0 flex-1">
              {a.acao}
              <span className="text-muted-foreground"> · {catTxt(a.categoria)}</span>
            </span>
            <InfoTip label="Por quê">{a.motivo}</InfoTip>
            {onVer ? (
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0 px-2 text-xs"
                onClick={() => onVer(a.categoria === TODAS ? null : a.categoria, a.mes)}
              >
                Ver na fila <ArrowRight className="ml-1 size-3" />
              </Button>
            ) : null}
          </li>
        ))}
        {[...padroes.entries()].map(([acao, itens]) => (
          <li key={acao} className="flex items-center gap-3 py-1.5">
            <span className="w-14 shrink-0 text-xs text-muted-foreground">12 meses</span>
            <span className="min-w-0 flex-1">
              {acao}
              <span className="text-muted-foreground">
                {" · "}
                {itens.length === 1
                  ? catTxt(itens[0]?.categoria ?? TODAS)
                  : `${itens.length} categorias`}
              </span>
            </span>
            <InfoTip label="Por quê">
              {itens.map((a, i) => (
                <span key={i} className="block">
                  {itens.length > 1 && <b>{catTxt(a.categoria)}: </b>}
                  {a.motivo}
                </span>
              ))}
            </InfoTip>
          </li>
        ))}
      </ul>
    </Card>
  );
}
