import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Download, Info, MessageSquareText, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  diaIso,
  useAtendimentos,
  useFiltrosAtend,
  type Atendimento,
} from "@/components/crm/atendimentos";
import { Erro } from "@/components/crm/Funil";

export const Route = createFileRoute("/_authenticated/crm/consulta")({ component: Consulta });

const POR_PAGINA = 50;
const TODOS = "__todos";

const COLUNAS: [string, (a: Atendimento) => string][] = [
  ["Ticket", (a) => a.ticket_id],
  ["Status", () => "Fechado"],
  ["Nome", (a) => a.nome ?? ""],
  ["Contato", (a) => a.telefone ?? ""],
  ["Canal", (a) => a.canal ?? ""],
  ["Agente", (a) => a.agente ?? ""],
  ["Departamento", (a) => a.departamento ?? ""],
  ["Motivo fechamento", (a) => a.motivo ?? ""],
  ["Mensagens", (a) => String(a.mensagens)],
  [
    "Fechado em",
    (a) =>
      new Date(a.fechado_em).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
  ],
];

function Consulta() {
  const filtros = useFiltrosAtend();
  const [form, setForm] = useState({
    de: diaIso(1),
    ate: diaIso(0),
    busca: "",
    agente: TODOS,
    canal: TODOS,
  });
  const [ativo, setAtivo] = useState(form);
  const [pagina, setPagina] = useState(0);

  const q = useAtendimentos({
    de: ativo.de,
    ate: ativo.ate,
    busca: ativo.busca,
    agente: ativo.agente === TODOS ? null : ativo.agente,
    canal: ativo.canal === TODOS ? null : ativo.canal,
    limite: POR_PAGINA,
    offset: pagina * POR_PAGINA,
  });
  const total = q.data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  // shortcut: exporta só a página visível (até 50 linhas); exportar tudo pede paginar a RPC no navegador.
  const exportar = () => {
    const linhas = [
      COLUNAS.map((c) => c[0]),
      ...(q.data?.linhas ?? []).map((a) => COLUNAS.map((c) => c[1](a))),
    ];
    const csv = linhas.map((l) => l.map((v) => `"${v.replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), {
      href: url,
      download: `atendimentos-${ativo.de}-${ativo.ate}.csv`,
    }).click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-lg border bg-white p-4">
        <h1 className="text-xl text-slate-800">Consultar Atendimentos</h1>
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(e) => {
            e.preventDefault();
            setAtivo(form);
            setPagina(0);
          }}
        >
          <Campo rotulo="De">
            <Input
              type="date"
              value={form.de}
              onChange={(e) => setForm({ ...form, de: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Até">
            <Input
              type="date"
              value={form.ate}
              onChange={(e) => setForm({ ...form, ate: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Nome, contato ou nº do ticket">
            <Input
              value={form.busca}
              onChange={(e) => setForm({ ...form, busca: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Agentes">
            <Select value={form.agente} onValueChange={(v) => setForm({ ...form, agente: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Todos</SelectItem>
                {filtros.data?.agentes.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          <Campo rotulo="Canal">
            <Select value={form.canal} onValueChange={(v) => setForm({ ...form, canal: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Todos</SelectItem>
                {filtros.data?.canais.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2 lg:col-span-5">
            <p className="mr-auto flex items-center gap-1.5 text-xs text-slate-500">
              <Info className="size-3.5" /> Agente, canal, departamento e motivo só existem nos
              atendimentos recebidos pelo webhook (desde 16/12); o histórico importado traz só
              telefone, data e mensagens.
            </p>
            <Button type="submit" className="bg-[#29b6f6] text-white hover:bg-[#03a9f4]">
              <Search className="mr-1 size-4" /> Gerar
            </Button>
            <Button
              type="button"
              className="bg-[#fbc02d] text-white hover:bg-[#f9a825]"
              onClick={exportar}
              disabled={!q.data?.linhas.length}
            >
              <Download className="mr-1 size-4" /> Excel
            </Button>
          </div>
        </form>
      </section>

      {q.error ? (
        <Erro e={q.error} />
      ) : (
        <section className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-[#e8f0fe]/60">
              <tr className="text-left text-xs font-semibold text-slate-700">
                {COLUNAS.map(([c]) => (
                  <th key={c} className="whitespace-nowrap px-3 py-3">
                    {c}
                  </th>
                ))}
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className={q.isFetching ? "opacity-60" : ""}>
              {q.isLoading && (
                <tr>
                  <td colSpan={COLUNAS.length + 1} className="p-4">
                    <Skeleton className="h-40 w-full" />
                  </td>
                </tr>
              )}
              {q.data?.linhas.map((a) => (
                <tr key={a.ticket_id} className="border-t hover:bg-slate-50">
                  {COLUNAS.map(([c, v]) => (
                    <td
                      key={c}
                      className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-700"
                    >
                      {v(a) || <span className="text-slate-300">—</span>}
                    </td>
                  ))}
                  <td className="px-3 py-2.5">
                    {a.telefone && (
                      <Button
                        asChild
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label="Ver conversa"
                      >
                        <Link to="/crm/atendimento" search={{ tel: a.telefone }}>
                          <MessageSquareText className="size-4" />
                        </Link>
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {q.data?.linhas.length === 0 && (
                <tr>
                  <td colSpan={COLUNAS.length + 1} className="py-12 text-center text-slate-500">
                    Nenhum atendimento com esses filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="flex items-center justify-end gap-2 border-t px-4 py-2 text-xs tabular-nums text-slate-500">
            {total.toLocaleString("pt-BR")} atendimentos · página {pagina + 1} de {paginas}
            <Button
              variant="outline"
              size="icon"
              className="size-7"
              aria-label="Página anterior"
              disabled={pagina === 0}
              onClick={() => setPagina((p) => p - 1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="size-7"
              aria-label="Próxima página"
              disabled={pagina + 1 >= paginas}
              onClick={() => setPagina((p) => p + 1)}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-slate-500">{rotulo}</Label>
      {children}
    </div>
  );
}
