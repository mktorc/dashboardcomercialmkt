import type React from "react";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Car,
  ClipboardList,
  Gift,
  Globe,
  HandCoins,
  HeartHandshake,
  KanbanSquare,
  LineChart,
  ListOrdered,
  LogIn,
  LogOut,
  Megaphone,
  Search,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { norm } from "@/components/base-conhecimento/kb-search";
import { canAccess, canSeePricing, getMyEmail, getMyAccess, type PageKey } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";

type Modulo = {
  /** Sem página: todo usuário logado vê. */
  page?: PageKey;
  to: string;
  icon: LucideIcon;
  title: string;
  /** Aparece também no acesso sem login. */
  publico?: boolean;
};

// Uma placa por área de trabalho; dentro dela, os módulos na ordem de uso.
const AREAS: { nome: string; modulos: Modulo[] }[] = [
  {
    nome: "Dashboards",
    modulos: [
      {
        page: "dashboard",
        to: "/app/dashboard",
        icon: Megaphone,
        title: "Marketing",
      },
      {
        page: "comercial",
        to: "/comercial",
        icon: Briefcase,
        title: "Comercial Gerencial",
      },
      {
        page: "comercial-operacional",
        to: "/comercial-operacional",
        icon: Users,
        title: "Comercial Operacional",
        publico: true,
      },
    ],
  },
  {
    nome: "Vendas",
    modulos: [
      {
        page: "fila-leads",
        to: "/fila-leads",
        icon: ListOrdered,
        title: "Fila de Leads",
      },
      {
        page: "comissoes",
        to: "/app/comissoes/a-pagar",
        icon: HandCoins,
        title: "Gerenciamento de Comissões",
        publico: true,
      },
      {
        page: "orc-clube",
        to: "/orc-clube",
        icon: Gift,
        title: "ORC Clube",
      },
    ],
  },
  {
    nome: "Reservas e frota",
    modulos: [
      {
        to: "/controle-reservas",
        icon: ClipboardList,
        title: "Controle de Reservas",
        publico: true,
      },
      {
        page: "frota",
        to: "/frota",
        icon: Car,
        title: "Gestão de Frota",
      },
      {
        page: "precificacao",
        to: "/precificacao",
        icon: LineChart,
        title: "Gestão de Precificação Dinâmica",
      },
      {
        page: "precificacao",
        to: "/planejamento-frota",
        icon: LineChart,
        title: "Planejamento de Frota",
      },
    ],
  },
  {
    nome: "CRM",
    modulos: [
      {
        page: "crm",
        to: "/crm",
        icon: KanbanSquare,
        title: "CRM",
      },
    ],
  },
  {
    nome: "Atendimento",
    modulos: [
      {
        page: "sucesso-cliente",
        to: "/sucesso-cliente",
        icon: HeartHandshake,
        title: "Automação CS e Comercial",
      },
      {
        page: "base-conhecimento",
        to: "/base-conhecimento",
        icon: BookOpen,
        title: "Base de Conhecimento",
      },
    ],
  },
];

const CHAVE = "hub-acesso-publico";

/** Placa de rodovia: painel verde da marca com o filete branco por dentro. */
function Placa({ nome, children }: { nome?: string | undefined; children: React.ReactNode }) {
  return (
    <section aria-label={nome} className="placa">
      {nome ? <h2 className="px-3 pb-2 pt-1 text-2xl font-bold">{nome}</h2> : null}
      <ul>{children}</ul>
    </section>
  );
}

const LINHA = "placa-linha flex w-full items-center gap-4 rounded-sm px-3 py-3 text-left";

function Destino({
  icon: Icon,
  title,
  description,
}: Pick<Modulo, "icon" | "title"> & { description?: string }) {
  return (
    <>
      <Icon aria-hidden className="size-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{title}</span>
        {description ? (
          <span className="block text-pretty text-sm opacity-80">{description}</span>
        ) : null}
      </span>
      <ArrowRight aria-hidden className="placa-seta size-5 shrink-0" />
    </>
  );
}

export function ModuleSelection() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: access = null, isLoading: carregandoAcesso } = useQuery({
    queryKey: ["my-access"],
    queryFn: getMyAccess,
  });
  const { data: email = null, isLoading: carregandoEmail } = useQuery({
    queryKey: ["my-email"],
    queryFn: getMyEmail,
  });
  const isLoading = carregandoAcesso || carregandoEmail;
  const [publico, setPublicoState] = useState(() => {
    try {
      return sessionStorage.getItem(CHAVE) === "1";
    } catch {
      return false;
    }
  });
  const setPublico = (v: boolean) => {
    setPublicoState(v);
    try {
      sessionStorage.setItem(CHAVE, v ? "1" : "0");
    } catch {
      /* sem storage: só não lembra a escolha */
    }
  };

  const [busca, setBusca] = useState("");
  const irParaLogin = () => navigate({ to: "/auth", search: { next: "/app" } });

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    setPublico(false);
    navigate({ to: "/app", replace: true });
  }

  const logado = access != null;
  const verPreco = canSeePricing(email, access);
  const liberado = (m: Modulo) =>
    logado
      ? m.page === "precificacao"
        ? verPreco
        : !m.page || canAccess(access, m.page)
      : publico && !!m.publico;
  const areas = AREAS.map((a) => ({ ...a, modulos: a.modulos.filter(liberado) }));
  const total = areas.reduce((n, a) => n + a.modulos.length, 0);

  const termo = norm(busca.trim());
  const visiveis = areas
    .map((a) => ({
      ...a,
      modulos: a.modulos.filter((m) => norm(`${a.nome} ${m.title}`).includes(termo)),
    }))
    .filter((a) => a.modulos.length > 0);
  // Poucos módulos: uma placa só, sem dividir por área (senão cada placa teria uma linha).
  const placas: { nome?: string; modulos: Modulo[] }[] =
    total <= 4 && visiveis.length > 0
      ? [{ modulos: visiveis.flatMap((a) => a.modulos) }]
      : visiveis;
  const escolhendo = !isLoading && !logado && !publico;
  const umaColuna = !isLoading && (escolhendo || total <= 4);

  return (
    <div className="min-h-screen">
      <div className={cn("mx-auto px-4 pb-10 sm:px-6", umaColuna ? "max-w-2xl" : "max-w-6xl")}>
        <header className="flex items-center justify-between gap-4 py-5 sm:py-6">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/logo-orc.png"
              alt="Orlando Rent Car"
              className="size-11 rounded-lg object-cover"
            />
            <h1 className="text-lg text-foreground sm:text-2xl">
              {escolhendo ? "Como deseja acessar?" : "Escolha um módulo"}
            </h1>
          </div>
          {logado ? (
            <div className="flex items-center gap-2">
              {canAccess(access, "configuracoes") ? (
                <Button
                  asChild
                  variant="outline"
                  size="icon"
                  className="size-11"
                  title="Configurações"
                  aria-label="Configurações"
                >
                  <Link to="/configuracoes">
                    <Settings />
                  </Link>
                </Button>
              ) : null}
              <Button variant="outline" className="h-11" onClick={signOut}>
                <LogOut /> Sair
              </Button>
            </div>
          ) : publico && !isLoading ? (
            <Button variant="outline" className="h-11" onClick={irParaLogin}>
              <LogIn /> Fazer login
            </Button>
          ) : null}
        </header>

        <main>
          {isLoading ? (
            <div
              role="status"
              aria-label="Carregando módulos"
              className="grid gap-4 lg:grid-cols-2"
            >
              {AREAS.map((a) => (
                <Skeleton key={a.nome} className="h-56 rounded-3xl" />
              ))}
            </div>
          ) : escolhendo ? (
            <Placa>
              <li>
                <button type="button" className={LINHA} onClick={irParaLogin}>
                  <Destino
                    icon={LogIn}
                    title="Fazer login"
                    description="Entre com o seu usuário para acessar todos os módulos do seu perfil."
                  />
                </button>
              </li>
              <li>
                <button type="button" className={LINHA} onClick={() => setPublico(true)}>
                  <Destino
                    icon={Globe}
                    title="Acesso público"
                    description="Sem login: Comercial Operacional, Comissões (visualização e edição da comissão) e Controle de Reservas."
                  />
                </button>
              </li>
            </Placa>
          ) : (
            <>
              {total > 4 ? (
                <div className="relative mb-4">
                  <Search
                    aria-hidden
                    className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Pesquisar módulo…"
                    aria-label="Pesquisar módulo"
                    className="h-11 pl-11"
                  />
                </div>
              ) : null}
              <div className={cn("grid gap-4", !umaColuna && "lg:grid-cols-2")}>
                {placas.map((a) => (
                  <Placa key={a.nome ?? "todos"} nome={a.nome}>
                    {a.modulos.map((m) => (
                      <li key={m.to}>
                        <Link to={m.to} className={LINHA}>
                          <Destino icon={m.icon} title={m.title} />
                        </Link>
                      </li>
                    ))}
                  </Placa>
                ))}
              </div>
              {placas.length === 0 ? (
                <p role="status" className="py-10 text-center text-muted-foreground">
                  {total === 0
                    ? "Nenhum módulo disponível para o seu perfil."
                    : `Nenhum módulo encontrado para “${busca.trim()}”.`}
                </p>
              ) : null}
              {!logado ? (
                <Button
                  variant="ghost"
                  className="mx-auto mt-4 flex h-11"
                  onClick={() => setPublico(false)}
                >
                  Voltar à escolha de acesso
                </Button>
              ) : null}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
