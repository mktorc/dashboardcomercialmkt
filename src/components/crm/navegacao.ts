import { useNavigate } from "@tanstack/react-router";

/** Abre a ficha do card por cima de qualquer página do CRM (?card=). */
export function useAbrirCard() {
  const navigate = useNavigate();
  return (id: string) =>
    navigate({
      to: ".",
      search: ((s: Record<string, unknown>) => ({ ...s, card: id })) as never,
    });
}
