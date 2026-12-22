import { createFileRoute } from "@tanstack/react-router";
import { Tarefas } from "@/components/crm/Tarefas";
import { useAbrirCard } from "@/components/crm/navegacao";

export const Route = createFileRoute("/_authenticated/crm/tarefas")({
  component: function Pagina() {
    return <Tarefas onAbrir={useAbrirCard()} />;
  },
});
