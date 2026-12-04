import { createFileRoute, redirect } from "@tanstack/react-router";
import { ModuleSelection } from "@/components/ModuleSelection";
import {
  canAccess,
  type Access,
  canSeePricing,
  getMyEmail,
  getMyAccess,
  homeOf,
  temVariosModulos,
} from "@/lib/roles";

// Sem a barra lateral, o hub é o único jeito de trocar de módulo: perfis com mais de um (o Controle de Reservas também conta) ficam nele.

// Hub público: sem login o visitante escolhe entre entrar e o acesso público.
export const Route = createFileRoute("/app/")({
  beforeLoad: async () => {
    // Logado e não Admin: vai direto para a própria página (só o Admin vê todos os módulos; o e-mail do estudo de precificação também entra, para ver o módulo oculto).
    const access = await getMyAccess();
    if (
      access &&
      !access.admin &&
      !temVariosModulos(access) &&
      homeOf(access) !== "/app" &&
      !canSeePricing(await getMyEmail(), access)
    )
      throw redirect({ to: homeOf(access) });
  },
  head: () => ({ meta: [{ title: "Módulos | Orlando Rent Car Analytics" }] }),
  component: ModuleSelection,
});
