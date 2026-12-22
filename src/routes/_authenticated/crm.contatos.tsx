import { createFileRoute } from "@tanstack/react-router";
import { Contatos } from "@/components/crm/Contatos";
import { useAbrirCard } from "@/components/crm/navegacao";

export const Route = createFileRoute("/_authenticated/crm/contatos")({
  component: function Pagina() {
    return <Contatos onAbrir={useAbrirCard()} />;
  },
});
