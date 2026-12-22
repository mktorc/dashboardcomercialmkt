import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Briefcase,
  ClipboardCheck,
  Contact,
  FileSearch,
  Menu,
  MessageSquareText,
  Settings,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { guardPage } from "@/lib/roles";
import { Ficha } from "@/components/crm/Ficha";

type Busca = { card?: string };

// CRM próprio (sql-para-gravar/crm_proprio.sql). Layout copiado do ClickMassa: barra de ícones à
// esquerda e uma página por seção. Grava só nas tabelas crm_v2_*; nada volta para o ClickMassa.
export const Route = createFileRoute("/_authenticated/crm")({
  head: () => ({
    meta: [
      { title: "CRM | Orlando Rent Car Analytics" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): Busca =>
    typeof s["card"] === "string" ? { card: s["card"] } : {},
  beforeLoad: () => guardPage("crm"),
  component: CrmLayout,
});

const MENU = [
  { to: "/crm/atendimento", rotulo: "Atendimento", icone: MessageSquareText },
  { to: "/crm/consulta", rotulo: "Consulta de Atendimentos", icone: FileSearch },
  { to: "/crm/contatos", rotulo: "Contatos", icone: Contact },
  { to: "/crm/pipeline", rotulo: "Pipeline", icone: Briefcase },
  { to: "/crm/tarefas", rotulo: "Tarefas", icone: ClipboardCheck },
  { to: "/crm/configuracoes", rotulo: "Configurações", icone: Settings },
] as const;

function CrmLayout() {
  const { card } = Route.useSearch();
  const navigate = useNavigate();
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    document.body.classList.add("crm-claro");
    return () => document.body.classList.remove("crm-claro");
  }, []);

  return (
    <TooltipProvider delayDuration={150}>
      <div className="crm-claro flex min-h-screen bg-[#f5f6f8] text-[13px] text-foreground">
        <aside
          className={`sticky top-0 z-20 flex h-screen shrink-0 flex-col border-r bg-white transition-[width] duration-150 ${
            aberto ? "w-56" : "w-14"
          }`}
        >
          <div className="flex h-[53px] items-center justify-center border-b px-2">
            <span className="text-sm font-bold tracking-tight text-primary">
              {aberto ? "ORC · CRM" : "CRM"}
            </span>
          </div>
          <nav className="flex flex-1 flex-col gap-1 p-2" aria-label="CRM">
            {MENU.map((m) => (
              <Tooltip key={m.to}>
                <TooltipTrigger asChild>
                  <Link
                    to={m.to}
                    search={{}}
                    className="flex h-10 items-center gap-3 rounded-lg px-2.5 text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    activeProps={{ className: "bg-[#e8f0fe] text-[#1a73e8]" }}
                    activeOptions={{ includeSearch: false }}
                  >
                    <m.icone className="size-5 shrink-0" />
                    {aberto && <span className="truncate font-medium">{m.rotulo}</span>}
                  </Link>
                </TooltipTrigger>
                {!aberto && <TooltipContent side="right">{m.rotulo}</TooltipContent>}
              </Tooltip>
            ))}
          </nav>
          <Tooltip>
            <TooltipTrigger asChild>
              <Link
                to="/app"
                className="m-2 flex h-10 items-center gap-3 rounded-lg px-2.5 text-slate-500 hover:bg-slate-100"
              >
                <ArrowLeft className="size-5 shrink-0" />
                {aberto && <span className="font-medium">Módulos do painel</span>}
              </Link>
            </TooltipTrigger>
            {!aberto && <TooltipContent side="right">Módulos do painel</TooltipContent>}
          </Tooltip>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-10 flex h-[53px] items-center border-b bg-white px-4">
            <button
              type="button"
              onClick={() => setAberto((a) => !a)}
              aria-label={aberto ? "Recolher menu" : "Expandir menu"}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <Menu className="size-5" />
            </button>
          </header>
          <main className="min-w-0 flex-1 p-4 sm:p-5">
            <Outlet />
          </main>
        </div>

        <Ficha
          id={card ?? null}
          onClose={() =>
            navigate({
              to: ".",
              search: ((s: Busca) => ({ ...s, card: undefined })) as never,
            })
          }
        />
      </div>
    </TooltipProvider>
  );
}
