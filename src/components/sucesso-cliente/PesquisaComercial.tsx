import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Busca,
  Card_,
  Chave,
  Estado,
  Numeros,
  Painel,
  Vazio,
  estadoDe,
  fmtDia,
  fmtHora,
} from "./ui";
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

export function PesquisaComercial({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const [busca, setBusca] = useState("");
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

  const cfg = q.data?.config;
  const termo = busca.trim().toLowerCase();
  const todos = q.data?.log ?? [];
  const log = todos.filter(
    (r) =>
      !termo || (r.nome ?? "").toLowerCase().includes(termo) || r.opportunity_id.includes(termo),
  );
  const conta = (...s: string[]) =>
    q.data ? todos.filter((l) => s.includes(l.situacao)).length : undefined;
  const estado = estadoDe(cfg);

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Pesquisa do Comercial</h1>
          {cfg && <Estado {...estado} />}
        </div>
        <p className="max-w-[68ch] text-sm leading-relaxed text-muted-foreground">
          Quando o card do funil Comercial vai para Ganho, a automação encerra a conversa com
          "Encerramento (Pesquisa) Comercial", como o vendedor faz, e a pesquisa de satisfação do
          comercial sai. Só se a conversa ainda estiver aberta na fila Comercial: se já foi para o
          CS ou foi encerrada, não mexe. Confere a cada 15 min.
        </p>
      </header>

      {q.isError && (
        <Card className="border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          Não foi possível carregar ({(q.error as Error).message}). Se as tabelas ainda não existem,
          rode <code>sql-para-gravar/pesquisa_comercial_automacao.sql</code> no Supabase.
        </Card>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          <Numeros
            itens={[
              { rotulo: "Pesquisas enviadas", valor: conta("enviada"), tom: "ok" },
              { rotulo: "Enviaria (simulação)", valor: conta("simulada"), tom: "info" },
              {
                rotulo: "Ganhos sem pesquisa",
                valor: conta("ja_transferida", "sem_conversa", "ja_encerrada"),
              },
              {
                rotulo: "Última execução",
                valor: fmtHora(cfg?.ultima_execucao ?? null),
                pequeno: true,
              },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">Ganhos olhados</h2>
            <Busca valor={busca} onChange={setBusca} />
          </div>
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead>Card</TableHead>
                  <TableHead>Vendedor</TableHead>
                  <TableHead>Ganho em</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="text-right">Quando</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {log.map((l) => {
                  const s = SITUACAO[l.situacao] ?? { rotulo: l.situacao, cor: "outline" as const };
                  return (
                    <TableRow key={l.id}>
                      <TableCell>
                        <Card_ nome={l.nome} id={l.opportunity_id} />
                      </TableCell>
                      <TableCell>{l.vendedor || "—"}</TableCell>
                      <TableCell className="tabular-nums">{fmtDia(l.ganho_em)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <Badge variant={s.cor}>{s.rotulo}</Badge>
                          {l.modo === "teste" && (
                            <span className="text-xs text-muted-foreground">teste</span>
                          )}
                        </div>
                        {l.motivo && (
                          <p className="mt-1 max-w-[40ch] text-xs text-muted-foreground">
                            {l.motivo}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground">
                        {fmtHora(l.criado_em)}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!log.length && (
                  <Vazio
                    colunas={5}
                    texto={
                      q.isLoading ? "Carregando…" : "Nenhum card ganho no Comercial olhado ainda."
                    }
                  />
                )}
              </TableBody>
            </Table>
          </Card>
        </div>

        {cfg && (
          <aside className="space-y-4 lg:sticky lg:top-6">
            <Painel titulo="Automação">
              <Chave
                rotulo="Pesquisa ligada"
                ajuda="Desligada, nada é encerrado: só mostra o que faria."
                valor={cfg.ativo}
                desabilitado={!admin || salvar.isPending}
                onChange={(v) => salvar.mutate({ ativo: v })}
              />
              <Chave
                rotulo="Modo teste"
                ajuda={`Ligado, encerra de verdade só o(s) card(s) ${cfg.teste_opportunity_ids.join(", ")}.`}
                valor={cfg.modo_teste}
                desabilitado={!admin || salvar.isPending}
                onChange={(v) => salvar.mutate({ modo_teste: v })}
              />
              <div className="border-t pt-4 text-sm">
                <p className="text-xs text-muted-foreground">Ganhos a partir de</p>
                <p className="mt-0.5 font-medium">
                  {cfg.ligado_em ? fmtDia(cfg.ligado_em) : "o dia em que for ligada"}
                </p>
              </div>
              {!admin && (
                <p className="text-xs text-muted-foreground">Só Admin muda a configuração.</p>
              )}
            </Painel>
          </aside>
        )}
      </div>
    </div>
  );
}
