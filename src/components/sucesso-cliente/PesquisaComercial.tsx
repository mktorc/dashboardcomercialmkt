import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase as typedClient } from "@/integrations/supabase/client";

// Tabelas em sql-para-gravar/pesquisa_comercial_automacao.sql (ainda fora de types.ts).
const supabase = typedClient as unknown as SupabaseClient;

type Config = {
  ativo: boolean;
  modo_teste: boolean;
  teste_opportunity_ids: number[];
  ligado_em: string | null;
  ultima_execucao: string | null;
};
type Log = {
  id: number;
  opportunity_id: string;
  nome: string | null;
  vendedor: string | null;
  ganho_em: string | null;
  situacao: string;
  motivo: string | null;
  modo: string;
  criado_em: string;
};
type Cor = "default" | "secondary" | "destructive" | "outline";

const SITUACAO: Record<string, { rotulo: string; cor: Cor }> = {
  enviada: { rotulo: "Pesquisa enviada", cor: "default" },
  simulada: { rotulo: "Enviaria (simulação)", cor: "outline" },
  ja_transferida: { rotulo: "Sem pesquisa: já no CS", cor: "secondary" },
  ja_encerrada: { rotulo: "Conversa já encerrada", cor: "secondary" },
  sem_conversa: { rotulo: "Sem conversa", cor: "secondary" },
  erro: { rotulo: "Erro", cor: "destructive" },
};

const fmtDia = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
const fmtHora = (d: string | null) =>
  d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";

async function carregar() {
  const [c, l] = await Promise.all([
    supabase.from("com_pesquisa_config").select("*").eq("id", 1).single(),
    supabase
      .from("com_pesquisa_log")
      .select("*")
      .order("criado_em", { ascending: false })
      .limit(200),
  ]);
  if (c.error) throw c.error;
  if (l.error) throw l.error;
  return { config: c.data as Config, log: (l.data ?? []) as Log[] };
}

export function PesquisaComercial({
  admin,
  filtra,
}: {
  admin: boolean;
  filtra: (r: { nome: string | null; opportunity_id: string }) => boolean;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["pesquisa-comercial"],
    queryFn: carregar,
    refetchInterval: 60_000,
  });
  const salvar = useMutation({
    mutationFn: async (patch: Partial<Config>) => {
      const { error } = await supabase.from("com_pesquisa_config").update(patch).eq("id", 1);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Configuração salva. Vale a partir da próxima execução (a cada 15 min).");
      void qc.invalidateQueries({ queryKey: ["pesquisa-comercial"] });
    },
    onError: (e) => toast.error(`Não foi possível salvar: ${(e as Error).message}`),
  });

  if (q.isError)
    return (
      <Card className="border-destructive/40 p-4 text-sm text-destructive">
        Pesquisa do Comercial: não foi possível carregar ({(q.error as Error).message}). Se as
        tabelas ainda não existem, rode{" "}
        <code>sql-para-gravar/pesquisa_comercial_automacao.sql</code> no Supabase.
      </Card>
    );
  const cfg = q.data?.config;
  const log = (q.data?.log ?? []).filter(filtra);
  const semPesquisa = log.filter(
    (l) => l.situacao === "ja_transferida" || l.situacao === "sem_conversa",
  ).length;
  const enviadas = log.filter((l) => l.situacao === "enviada").length;
  const estado = !cfg
    ? "…"
    : !cfg.ativo
      ? "Desligada (só simula)"
      : cfg.modo_teste
        ? `Modo teste (só ${cfg.teste_opportunity_ids.join(", ")})`
        : "Ligada";

  return (
    <section className="space-y-3">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold tracking-tight">Pesquisa do Comercial</h2>
        <p className="text-sm text-muted-foreground">
          Quando o card do funil Comercial vai para Ganho, a automação encerra a conversa com
          "Encerramento (Pesquisa) Comercial", como o vendedor faz, e a pesquisa de satisfação do
          comercial sai. Só se a conversa ainda estiver aberta na fila Comercial: se já foi para o
          CS ou foi encerrada, não mexe. Confere a cada 15 min.
        </p>
      </header>
      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <Info rotulo="Situação" valor={estado} />
          <Info rotulo="Enviadas" valor={enviadas} />
          <Info rotulo="Ganhos sem pesquisa" valor={semPesquisa} />
          <Info rotulo="Última execução" valor={fmtHora(cfg?.ultima_execucao ?? null)} />
          <Info
            rotulo="Ganhos a partir de"
            valor={cfg?.ligado_em ? fmtDia(cfg.ligado_em) : "o dia em que for ligada"}
          />
        </div>
        {cfg && (
          <div className="flex flex-wrap gap-6">
            <Chave
              rotulo="Pesquisa do Comercial ligada"
              ajuda="Desligada, nada é encerrado: só mostra o que faria."
              valor={cfg.ativo}
              desabilitado={!admin || salvar.isPending}
              onChange={(v) => salvar.mutate({ ativo: v })}
            />
            <Chave
              rotulo="Modo teste"
              ajuda={`Ligado, encerra de verdade só o(s) card(s) ${cfg.teste_opportunity_ids.join(", ")}.${admin ? "" : " Só Admin muda a configuração."}`}
              valor={cfg.modo_teste}
              desabilitado={!admin || salvar.isPending}
              onChange={(v) => salvar.mutate({ modo_teste: v })}
            />
          </div>
        )}
      </Card>
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Quando</TableHead>
              <TableHead>Card</TableHead>
              <TableHead>Vendedor</TableHead>
              <TableHead>Ganho em</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead>Detalhe</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {log.map((l) => {
              const s = SITUACAO[l.situacao] ?? { rotulo: l.situacao, cor: "outline" as const };
              return (
                <TableRow key={l.id}>
                  <TableCell className="whitespace-nowrap">{fmtHora(l.criado_em)}</TableCell>
                  <TableCell>
                    {l.nome || "—"}{" "}
                    <span className="text-muted-foreground">#{l.opportunity_id}</span>
                  </TableCell>
                  <TableCell>{l.vendedor || "—"}</TableCell>
                  <TableCell>{fmtDia(l.ganho_em)}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant={s.cor}>{s.rotulo}</Badge>
                    {l.modo === "teste" && (
                      <span className="ml-1 text-xs text-muted-foreground">teste</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{l.motivo || "—"}</TableCell>
                </TableRow>
              );
            })}
            {!log.length && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">
                  Nenhum card ganho no Comercial olhado ainda.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </section>
  );
}

function Info({ rotulo, valor }: { rotulo: string; valor: string | number }) {
  return (
    <span>
      <span className="text-muted-foreground">{rotulo}: </span>
      <span className="font-medium">{valor}</span>
    </span>
  );
}

function Chave(p: {
  rotulo: string;
  ajuda: string;
  valor: boolean;
  desabilitado: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3">
      <Switch
        checked={p.valor}
        disabled={p.desabilitado}
        onCheckedChange={p.onChange}
        className="mt-0.5"
      />
      <span>
        <span className="block text-sm font-medium">{p.rotulo}</span>
        <span className="block text-xs text-muted-foreground">{p.ajuda}</span>
      </span>
    </label>
  );
}
