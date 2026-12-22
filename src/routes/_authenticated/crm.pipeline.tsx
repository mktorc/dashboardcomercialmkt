import { createFileRoute } from "@tanstack/react-router";
import { Funil } from "@/components/crm/Funil";
import { useAbrirCard } from "@/components/crm/navegacao";

export const Route = createFileRoute("/_authenticated/crm/pipeline")({
  component: function Pagina() {
    return <Funil onAbrir={useAbrirCard()} />;
  },
});
