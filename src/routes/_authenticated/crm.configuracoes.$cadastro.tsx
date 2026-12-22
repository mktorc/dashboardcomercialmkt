import { createFileRoute, notFound } from "@tanstack/react-router";
import { defDe } from "@/components/crm/cadastros-def";
import { ListaCadastro } from "@/components/crm/ListaCadastro";

export const Route = createFileRoute("/_authenticated/crm/configuracoes/$cadastro")({
  beforeLoad: ({ params }) => {
    if (!defDe(params.cadastro)) throw notFound();
  },
  component: function Pagina() {
    const { cadastro } = Route.useParams();
    return <ListaCadastro key={cadastro} def={defDe(cadastro)!} />;
  },
});
