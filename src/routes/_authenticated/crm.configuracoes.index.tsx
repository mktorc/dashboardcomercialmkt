import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ChevronRight, Database, Headphones, Search, Settings, ShoppingCart } from "lucide-react";
import { Input } from "@/components/ui/input";
import { norm } from "@/lib/crm";
import { CADASTROS, type Grupo } from "@/components/crm/cadastros-def";
import { Contador } from "@/components/crm/ListaCadastro";

export const Route = createFileRoute("/_authenticated/crm/configuracoes/")({
  component: Configuracoes,
});

const GRUPOS: { nome: Grupo; icone: typeof Database }[] = [
  { nome: "Cadastros", icone: Database },
  { nome: "Atendimento", icone: Headphones },
  { nome: "Vendas", icone: ShoppingCart },
];

function Configuracoes() {
  const [busca, setBusca] = useState("");
  const b = norm(busca);
  const itens = CADASTROS.filter(
    (c) => !b || norm(c.titulo).includes(b) || norm(c.descricao).includes(b),
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-full bg-[#1976d2] text-white">
          <Settings className="size-5" />
        </span>
        <div>
          <h1 className="text-lg font-semibold leading-tight text-slate-800">Configurações</h1>
          <p className="text-xs text-slate-500">
            Gerencie todas as configurações da sua conta e canais
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="relative w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar configuração"
              className="bg-white pl-9"
            />
          </div>
          <Contador>{CADASTROS.length}</Contador>
        </div>
      </div>

      {GRUPOS.map((g) => {
        const doGrupo = itens.filter((c) => c.grupo === g.nome);
        if (!doGrupo.length) return null;
        return (
          <section key={g.nome} className="space-y-3">
            <h2 className="flex items-center gap-2 border-b pb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <g.icone className="size-4" /> {g.nome}
              <span className="rounded-full bg-slate-200 px-1.5 text-[11px] font-medium text-slate-600">
                {doGrupo.length}
              </span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {doGrupo.map((c) => (
                <Link
                  key={c.tipo}
                  to={(c.rota ?? "/crm/configuracoes/$cadastro") as "/crm/configuracoes/$cadastro"}
                  params={{ cadastro: c.tipo }}
                  className="group flex items-center gap-3 rounded-lg border bg-white p-4 transition-colors hover:border-[#1976d2]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700">
                    <c.icone className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-slate-800">{c.titulo}</span>
                    <span className="block text-xs text-slate-500">{c.descricao}</span>
                  </span>
                  <ChevronRight className="size-4 text-slate-400 group-hover:text-slate-600" />
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
