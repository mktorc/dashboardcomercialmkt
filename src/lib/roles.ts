import { redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export type PageKey =
  | "dashboard"
  | "comercial"
  | "comercial-operacional"
  | "comissoes"
  | "configuracoes"
  | "fila-leads"
  | "frota"
  | "kb-comercial"
  | "kb-cs"
  | "precificacao"
  | "orc-clube"
  | "sucesso-cliente"
  | "crm"
  // Página da Base de Conhecimento: liberada para quem tem qualquer uma das duas áreas.
  | "base-conhecimento";

/** Módulos que dá para marcar por usuário em Configurações (Configurações em si vem do Admin). */
export type ModuleKey = Exclude<PageKey, "configuracoes" | "base-conhecimento">;

export const MODULE_LABELS: Record<ModuleKey, string> = {
  dashboard: "Marketing (Dashboard)",
  comercial: "Comercial - Gerencial",
  "comercial-operacional": "Comercial - Operacional",
  comissoes: "Comissões",
  "fila-leads": "Fila de Leads",
  frota: "Gestão de Frota",
  "kb-comercial": "Base de Conhecimento - Comercial",
  "kb-cs": "Base de Conhecimento - CS",
  precificacao: "Gestão de Precificação Dinâmica",
  "orc-clube": "ORC Clube (indicações)",
  "sucesso-cliente": "Automação CS e Comercial",
  crm: "CRM",
};
export const MODULE_KEYS = Object.keys(MODULE_LABELS) as ModuleKey[];

/** Acesso de um usuário: módulos marcados + Admin (tudo, inclusive Configurações) + pagar comissões. */
export type Access = { modules: ModuleKey[]; admin: boolean; canPay: boolean };

export function canAccess(access: Access | null, page: PageKey) {
  if (!access) return false;
  // Precificação é sigilosa: nem o Admin entra sem o módulo marcado (o e-mail do estudo entra por canSeePricing).
  if (page === "precificacao") return access.modules.includes("precificacao");
  if (access.admin) return true;
  if (page === "configuracoes") return false;
  if (page === "base-conhecimento")
    return access.modules.includes("kb-comercial") || access.modules.includes("kb-cs");
  return access.modules.includes(page);
}

const HOME_ORDER: [ModuleKey, HomePath][] = [
  ["dashboard", "/app/dashboard"],
  ["comercial", "/comercial"],
  ["comercial-operacional", "/comercial-operacional"],
  ["fila-leads", "/fila-leads"],
  ["comissoes", "/app/comissoes/a-pagar"],
  ["frota", "/frota"],
  ["kb-comercial", "/base-conhecimento"],
  ["kb-cs", "/base-conhecimento"],
  ["precificacao", "/precificacao"],
  ["orc-clube", "/orc-clube"],
  ["sucesso-cliente", "/sucesso-cliente"],
  ["crm", "/crm"],
];
type HomePath =
  | "/app/dashboard"
  | "/comercial"
  | "/comercial-operacional"
  | "/fila-leads"
  | "/app/comissoes/a-pagar"
  | "/frota"
  | "/base-conhecimento"
  | "/precificacao"
  | "/orc-clube"
  | "/sucesso-cliente"
  | "/crm";

/** Página inicial: o primeiro módulo liberado; sem nenhum, o hub. */
export function homeOf(access: Access): HomePath | "/app" {
  if (access.admin) return "/app";
  return HOME_ORDER.find(([m]) => access.modules.includes(m))?.[1] ?? "/app";
}

// Sem a barra lateral, o hub é o único jeito de trocar de módulo: perfis com mais de um ficam nele.
const PAGINAS_HUB = [
  "dashboard",
  "comercial",
  "comercial-operacional",
  "comissoes",
  "fila-leads",
  "frota",
  "base-conhecimento",
  "precificacao",
  "orc-clube",
  "sucesso-cliente",
  "crm",
] as const;
export const temVariosModulos = (access: Access) =>
  PAGINAS_HUB.filter((p) => canAccess(access, p)).length > 1;

/** O hub (/app) manda este usuário direto para a própria página? Aí "Voltar aos módulos" só recarrega a mesma tela. */
export const semHub = (access: Access | null) =>
  !!access && !access.admin && !temVariosModulos(access) && homeOf(access) !== "/app";

/** Áreas da Base de Conhecimento que o usuário pode abrir. */
export type KbArea = "comercial" | "cs";
export function kbAreasOf(access: Access | null): KbArea[] {
  if (!access) return [];
  if (access.admin) return ["comercial", "cs"];
  return (["comercial", "cs"] as const).filter((a) => access.modules.includes(`kb-${a}`));
}

export async function getMyAccess(): Promise<Access | null> {
  const { data: u } = await supabase.auth.getUser();
  return u.user ? acessoDe(u.user.id) : null;
}

/** O acesso de um usuário já confirmado no servidor por quem chama. */
async function acessoDe(id: string): Promise<Access | null> {
  const { data } = await supabase
    .from("user_access")
    .select("modules, is_admin, can_pay")
    .eq("user_id", id)
    .maybeSingle();
  if (!data) return null;
  return {
    modules: (data.modules ?? []).filter((m): m is ModuleKey =>
      (MODULE_KEYS as string[]).includes(m),
    ),
    admin: data.is_admin,
    canPay: data.can_pay,
  };
}

/** Use em beforeLoad: redireciona se o usuário não tiver o módulo. */
export async function guardPage(page: PageKey) {
  const access = await getMyAccess();
  if (!access) {
    await supabase.auth.signOut();
    throw redirect({ to: "/auth", search: { next: undefined } });
  }
  if (!canAccess(access, page)) throw redirect({ to: homeOf(access) });
  return { access };
}

/**
 * Página "Precificação": aberta ao e-mail do estudo e a quem tiver o módulo "precificacao" marcado
 * em Configurações (o Admin não entra sozinho). A proteção real é a RLS das tabelas pricing_*,
 * que chama public.pode_ver_precificacao() (migração 0063); isto só esconde menu e rota.
 */
export const PRICING_STUDY_EMAIL = "marketing@orlandorentcar.com";

export function canSeePricing(email: string | null | undefined, access: Access | null = null) {
  if ((email ?? "").trim().toLowerCase() === PRICING_STUDY_EMAIL) return true;
  return canAccess(access, "precificacao");
}

export async function getMyEmail(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.email ?? null;
}

/**
 * Use em beforeLoad da rota /precificacao: quem não tiver acesso volta para a sua home.
 * `user` vem do contexto de /_authenticated, que acabou de confirmar o login no servidor: perguntar de novo só atrasava a tela.
 */
export async function guardPricingPage(user: { id: string; email?: string | undefined }) {
  const access = await acessoDe(user.id);
  if (canSeePricing(user.email, access)) return;
  throw redirect(access ? { to: homeOf(access) } : { to: "/auth", search: { next: undefined } });
}
