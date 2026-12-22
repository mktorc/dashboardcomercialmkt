import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Archive, Check, CheckCheck, Hourglass, Info, MessageCircle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Conversa } from "@/components/crm/Conversa";
import { quando, diaIso, useAtendimentos, type Atendimento } from "@/components/crm/atendimentos";

type Busca = { tel?: string };

export const Route = createFileRoute("/_authenticated/crm/atendimento")({
  validateSearch: (s: Record<string, unknown>): Busca =>
    typeof s["tel"] === "string" ? { tel: s["tel"] } : {},
  component: Atendimento_,
});

const PERIODOS = [
  { id: 0, rotulo: "Hoje" },
  { id: 7, rotulo: "7 dias" },
  { id: 30, rotulo: "30 dias" },
  { id: -1, rotulo: "Tudo" },
];
const POR_PAGINA = 40;

function Atendimento_() {
  const { tel } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [periodo, setPeriodo] = useState(7);
  const [texto, setTexto] = useState("");
  const [busca, setBusca] = useState("");
  const [limite, setLimite] = useState(POR_PAGINA);
  useEffect(() => {
    const t = setTimeout(() => {
      setBusca(texto);
      setLimite(POR_PAGINA);
    }, 350);
    return () => clearTimeout(t);
  }, [texto]);

  const q = useAtendimentos({
    de: periodo < 0 ? null : diaIso(periodo),
    ate: null,
    busca,
    limite,
    offset: 0,
  });
  const selecionado = q.data?.linhas.find((a) => a.telefone === tel);
  const abrir = (a: Atendimento) =>
    navigate({ search: a.telefone ? { tel: a.telefone } : {}, replace: true });

  return (
    <div className="-m-4 flex h-[calc(100vh-53px)] sm:-m-5">
      {/* Lista, no lugar de Ativos / Pendentes / Grupos do ClickMassa */}
      <aside className="flex w-[400px] shrink-0 flex-col border-r bg-white">
        <div className="flex gap-2 border-b p-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[#1976d2] bg-[#e3f2fd] px-3 py-1.5 text-sm font-medium text-[#1976d2]">
            <Archive className="size-4" /> Finalizados
            <span className="rounded-full bg-white px-1.5 text-xs tabular-nums">
              {q.data?.total ?? "…"}
            </span>
          </span>
          <span
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm text-slate-400"
            title="Atendimentos em andamento ficam no ClickMassa até o WhatsApp migrar para o CRM"
          >
            <Hourglass className="size-4" /> Ativos
          </span>
        </div>
        <div className="space-y-2 border-b p-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Pesquisar nome, telefone ou nº do ticket"
              className="pl-9"
            />
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {PERIODOS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={periodo === p.id}
                onClick={() => {
                  setPeriodo(p.id);
                  setLimite(POR_PAGINA);
                }}
                className={`rounded-full border px-2 py-1 text-xs ${
                  periodo === p.id
                    ? "border-[#1976d2] bg-[#e3f2fd] text-[#1976d2]"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {p.rotulo}
              </button>
            ))}
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto">
          {q.isLoading && (
            <li className="p-3">
              <Skeleton className="h-40 w-full" />
            </li>
          )}
          {q.data?.linhas.map((a) => {
            const ativo = a.telefone === tel;
            return (
              <li key={a.ticket_id}>
                <button
                  type="button"
                  onClick={() => abrir(a)}
                  className={`flex w-full gap-3 border-b px-3 py-2.5 text-left hover:bg-slate-50 ${
                    ativo ? "bg-[#e3f2fd]" : ""
                  }`}
                >
                  <Avatar nome={a.nome} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold text-slate-800">
                        {a.nome ?? a.telefone}
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-slate-500">
                        {quando(a.fechado_em)}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 truncate text-xs text-slate-500">
                      {a.ultima_de_nos && (
                        <CheckCheck className="size-3.5 shrink-0 text-[#1976d2]" />
                      )}
                      <span className="truncate">{a.ultima ?? "(mídia)"}</span>
                    </span>
                    <span className="mt-0.5 flex gap-1.5 text-[11px] text-slate-400">
                      <span>#{a.ticket_id}</span>
                      {a.agente && <span>· {a.agente}</span>}
                      {a.canal && <span>· {a.canal}</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {q.data && q.data.linhas.length < q.data.total && (
            <li className="p-3 text-center">
              <Button variant="ghost" size="sm" onClick={() => setLimite((l) => l + POR_PAGINA)}>
                Carregar mais ({q.data.total - q.data.linhas.length})
              </Button>
            </li>
          )}
          {q.data?.linhas.length === 0 && (
            <li className="p-6 text-center text-sm text-slate-500">
              Nenhum atendimento no período.
            </li>
          )}
        </ul>
      </aside>

      {/* Conversa */}
      <section className="flex min-w-0 flex-1 flex-col bg-[#e3f2fd]/40">
        {tel ? (
          <>
            <header className="flex items-center gap-3 border-b bg-white px-4 py-2.5">
              <Avatar nome={selecionado?.nome ?? null} />
              <div className="min-w-0">
                <div className="truncate font-semibold text-slate-800">
                  {selecionado?.nome ?? tel}
                </div>
                <div className="text-xs tabular-nums text-slate-500">{tel}</div>
              </div>
              <Button
                asChild
                size="sm"
                className="ml-auto bg-[#25d366] text-white hover:bg-[#1ebe57]"
              >
                <a
                  href={`https://wa.me/${tel.replace(/\D/g, "")}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle className="mr-1 size-4" /> Responder no WhatsApp
                </a>
              </Button>
            </header>
            <div className="min-h-0 flex-1 p-3">
              <Conversa telefone={tel} alto />
            </div>
          </>
        ) : (
          <div className="m-auto max-w-sm space-y-2 text-center text-slate-500">
            <Check className="mx-auto size-10 text-[#1976d2]" />
            <p className="text-xl font-semibold text-slate-600">Suas mensagens</p>
            <p className="text-sm">Escolha um atendimento à esquerda para ver a conversa.</p>
            <p className="flex items-start gap-1.5 rounded-md bg-amber-50 p-2 text-left text-xs text-amber-800">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              Aqui aparecem os atendimentos já encerrados no ClickMassa. Responder de dentro do CRM
              depende de ligar o WhatsApp Business API nele.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

export function Avatar({ nome }: { nome: string | null }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold uppercase text-slate-600">
      {(nome ?? "?").trim().charAt(0) || "?"}
    </span>
  );
}
