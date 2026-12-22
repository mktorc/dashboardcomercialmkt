// Preenche crm_v2_cadastros (Configurações do CRM próprio) com os cadastros do ClickMassa.
// Só GET no ClickMassa; grava só campos de exibição (nada de session/qrcode/apiConfig/senha).
// Rodar à mão quando precisar (cada execução é um login no ClickMassa):
//   bun --env-file=.env.local scripts/crm-importar-cadastros.ts
// Não sobrescreve o que já existe (ON CONFLICT DO NOTHING): edições feitas no CRM ficam.
import { clickMassaBase, getClickMassaToken } from "@/lib/clickmassa-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

type Obj = Record<string, unknown>;
type Linha = {
  tipo: string;
  nome: string;
  texto?: string | null;
  cor?: string | null;
  ativo?: boolean;
  ordem?: number;
  extra?: Obj;
  clickmassa_id: string;
};

const s = (v: unknown) => (v == null || String(v).trim() === "" ? null : String(v).trim());
const lista = (j: unknown, chave?: string): Obj[] =>
  (Array.isArray(j) ? j : chave ? ((j as Obj)?.[chave] as Obj[]) : []) ?? [];

const token = await getClickMassaToken();
const base = clickMassaBase();
const get = async (p: string) => {
  const r = await fetch(base + p, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
  return r.json();
};

const MAPAS: [
  string,
  string,
  string | undefined,
  (x: Obj) => Omit<Linha, "tipo" | "clickmassa_id">,
][] = [
  [
    "canais",
    "/whatsapp/?hideInactive=false",
    undefined,
    (x) => ({
      nome: s(x["name"]) ?? "Canal",
      texto: s(x["type"]),
      ativo: x["isActive"] !== false && x["isDeleted"] !== true,
      extra: { status: s(x["status"]) },
    }),
  ],
  [
    "departamentos",
    "/queue/",
    undefined,
    (x) => ({ nome: s(x["queue"]) ?? "?", ativo: x["isActive"] !== false }),
  ],
  [
    "motivos",
    "/closing-reason/",
    undefined,
    (x) => ({
      nome: s(x["reason"]) ?? "?",
      texto: s(x["farewellMessage"]),
      ativo: x["active"] !== false,
    }),
  ],
  [
    "etiquetas",
    "/tags/",
    undefined,
    (x) => ({
      nome: s(x["tag"]) ?? "?",
      cor: s(x["color"]),
      ativo: x["isActive"] !== false,
    }),
  ],
  [
    "mensagens",
    "/fastreply/",
    undefined,
    (x) => ({ nome: s(x["key"]) ?? "?", texto: s(x["message"]) }),
  ],
  [
    "usuarios",
    "/users",
    "users",
    (x) => ({
      nome: s(x["name"]) ?? "?",
      texto: s(x["email"]),
      ativo: x["isActive"] !== false,
      extra: { perfil: s(x["profile"]) },
    }),
  ],
  [
    "perfis",
    "/profile",
    "profiles",
    (x) => ({
      nome: s(x["name"]) ?? "?",
      extra: { usuarios: Number(x["usersCount"]) || 0 },
    }),
  ],
  [
    "origens",
    "/lead-origin",
    undefined,
    (x) => ({ nome: s(x["name"]) ?? "?", ativo: x["active"] !== false }),
  ],
  [
    "campos",
    "/custom-field",
    undefined,
    (x) => ({
      nome: s(x["field"]) ?? "?",
      texto: s(x["type"]),
      ativo: x["active"] !== false,
    }),
  ],
  [
    "feriados",
    "/holidays",
    "holidays",
    (x) => ({
      nome: s(x["name"]) ?? "?",
      texto: s(x["date"])?.slice(0, 10) ?? null,
      ativo: x["isActive"] !== false,
      extra: { mensagem: s(x["customMessage"]) },
    }),
  ],
];

const resumo: Record<string, number> = {};
for (const [tipo, caminho, chave, mapa] of MAPAS) {
  const itens = lista(await get(caminho), chave);
  const linhas: Linha[] = itens.map((x, i) => ({
    tipo,
    clickmassa_id: String(x["id"]),
    ordem: i,
    ...mapa(x),
  }));
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await supabaseAdmin
      .from("crm_v2_cadastros" as never)
      .upsert(linhas.slice(i, i + 500) as never, {
        onConflict: "tipo,clickmassa_id",
        ignoreDuplicates: true,
      });
    if (error) throw new Error(`${tipo}: ${error.message}`);
  }
  resumo[tipo] = linhas.length;
}

// Avaliação: as perguntas da pesquisa de satisfação (uma linha por pergunta).
const survey = ((await get("/survey")) ?? {}) as Obj; // null quando não há pesquisa configurada
const perguntas = lista(survey["questions"] ?? (survey as Obj)["perguntas"] ?? []);
const linhasAval: Linha[] = perguntas.map((p, i) => ({
  tipo: "avaliacao",
  clickmassa_id: String(p["id"] ?? i),
  nome: s(p["question"]) ?? s(p["title"]) ?? s(p["text"]) ?? `Pergunta ${i + 1}`,
  texto: s(p["type"]),
  ordem: i,
  extra: { opcoes: Array.isArray(p["options"]) ? p["options"] : [] },
}));
if (linhasAval.length) {
  const { error } = await supabaseAdmin
    .from("crm_v2_cadastros" as never)
    .upsert(linhasAval as never, { onConflict: "tipo,clickmassa_id", ignoreDuplicates: true });
  if (error) throw new Error(`avaliacao: ${error.message}`);
}
resumo["avaliacao"] = linhasAval.length;
if (!linhasAval.length) console.log("survey: chaves", Object.keys(survey));

console.log(resumo);
