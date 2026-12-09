import { createHash, randomUUID } from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// ORC Clube (programa de indicação). A LP (~/orc-clube) envia o formulário para /api/public/clube/inscricao.
// Tabelas e clube_registrar(): sql-para-gravar/orc_clube.sql (ainda fora de types.ts: cliente sem tipos).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

export const MSG_NEUTRA =
  "Não conseguimos registrar este contato. Confira os dados ou fale com a gente.";
const MAX_INDICADOS = 5;
const LIMITE_IP_HORA = 12;
const LIMITE_TEL_HORA = 6;

// ---------- CORS (a LP fica em outro domínio)
const ORIGENS_PADRAO = [
  "https://orc-clube.pages.dev",
  "http://localhost:4321",
  "http://127.0.0.1:4321",
];
function origensPermitidas(): string[] {
  const extra = (process.env["CLUBE_ALLOWED_ORIGINS"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...ORIGENS_PADRAO, ...extra];
}
export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  const permitido =
    origensPermitidas().includes(origin) ||
    /^https:\/\/[a-z0-9-]+\.orc-clube\.pages\.dev$/.test(origin);
  return permitido
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "content-type",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      }
    : { Vary: "Origin" };
}

// ---------- Normalização e validação (o navegador já valida com libphonenumber-js; aqui confere de novo)
const DDDS = new Set(
  "11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99".split(
    " ",
  ),
);

/** Telefone em formato internacional, só dígitos (5511987654321), ou null se não parecer válido. */
export function normalizarTelefone(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const d = v.replace(/\D/g, "");
  if (d.startsWith("55")) {
    // Brasil: 55 + DDD + celular (9 + 8 dígitos) ou fixo (8 dígitos começando em 2-5)
    const ddd = d.slice(2, 4);
    const num = d.slice(4);
    if (!DDDS.has(ddd)) return null;
    if (num.length === 9 && num.startsWith("9")) return d;
    if (num.length === 8 && /^[2-5]/.test(num)) return d;
    return null;
  }
  if (d.startsWith("1")) return d.length === 11 && /^[2-9]/.test(d.slice(1)) ? d : null; // EUA/Canadá
  return d.length >= 8 && d.length <= 15 && !d.startsWith("0") ? d : null;
}

const limpar = (v: unknown, max = 160): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
const nomeCompleto = (v: unknown): string | null => {
  const s = limpar(v, 120);
  return s.split(" ").filter((p) => p.replace(/[^\p{L}]/gu, "").length >= 2).length >= 2 ? s : null;
};
const emailValido = (v: unknown): string | null => {
  const s = limpar(v, 160).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(s) ? s : null;
};

const CHAVES_TOQUE = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "gclid",
  "fbclid",
  "referrer",
  "landing",
  "canal",
  "ts",
] as const;
type Toque = Partial<Record<(typeof CHAVES_TOQUE)[number], string>>;
function toque(v: unknown): Toque | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const out: Toque = {};
  for (const k of CHAVES_TOQUE) {
    const s = limpar(o[k], 400);
    if (s) out[k] = s;
  }
  return Object.keys(out).length ? out : null;
}

export type Entrada = {
  nome: string;
  whatsapp: string;
  email: string | null;
  vinculo: "ja_alugou" | "reserva_futura";
  reserva_ref: string;
  novidades: boolean;
  indicados: { nome: string; telefone: string; periodo_viagem: string }[];
  first_touch: Toque | null;
  last_touch: Toque | null;
  event_id: string;
  fbp: string;
  fbc: string;
  consent_ads: boolean;
  page_url: string;
};
export type ErroCampo = { campo: string; msg: string };

export function validar(
  b: Record<string, unknown>,
): { ok: true; dados: Entrada } | { ok: false; erros: ErroCampo[] } {
  const erros: ErroCampo[] = [];
  const nome = nomeCompleto(b["nome"]);
  if (!nome) erros.push({ campo: "nome", msg: "Escreva seu nome e sobrenome." });
  const whatsapp = normalizarTelefone(b["whatsapp"]);
  if (!whatsapp) erros.push({ campo: "whatsapp", msg: "Confira o número do seu WhatsApp." });
  // E-mail saiu do formulário em 09/12/2026; se vier, guarda.
  const email = emailValido(b["email"]);
  const vinculo =
    b["vinculo"] === "ja_alugou" || b["vinculo"] === "reserva_futura" ? b["vinculo"] : null;
  if (!vinculo) erros.push({ campo: "vinculo", msg: "Conte qual é o seu vínculo com a ORC." });
  if (b["aceite_regulamento"] !== true)
    erros.push({ campo: "aceite_regulamento", msg: "É preciso aceitar o regulamento." });
  if (b["aceite_privacidade"] !== true)
    erros.push({
      campo: "aceite_privacidade",
      msg: "É preciso confirmar a ciência da privacidade.",
    });

  const lista = Array.isArray(b["indicados"]) ? (b["indicados"] as unknown[]) : [];
  if (lista.length === 0) erros.push({ campo: "indicados", msg: "Indique pelo menos uma pessoa." });
  if (lista.length > MAX_INDICADOS)
    erros.push({ campo: "indicados", msg: `Envie até ${MAX_INDICADOS} indicações por vez.` });
  const vistos = new Set<string>();
  const indicados = lista.slice(0, MAX_INDICADOS).map((raw, i) => {
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const n = nomeCompleto(o["nome"]);
    if (!n)
      erros.push({
        campo: `indicados.${i}.nome`,
        msg: "Escreva o nome e o sobrenome de quem você indica.",
      });
    const t = normalizarTelefone(o["telefone"]);
    if (!t)
      erros.push({
        campo: `indicados.${i}.telefone`,
        msg: "Confira o telefone de quem você indica.",
      });
    else if (t === whatsapp)
      erros.push({
        campo: `indicados.${i}.telefone`,
        msg: "O telefone de quem você indica precisa ser diferente do seu.",
      });
    else if (vistos.has(t))
      erros.push({
        campo: `indicados.${i}.telefone`,
        msg: "Este telefone já está em outra indicação deste envio.",
      });
    if (t) vistos.add(t);
    const p = limpar(o["periodo_viagem"], 7);
    return {
      nome: n ?? "",
      telefone: t ?? "",
      periodo_viagem: /^\d{4}-(0[1-9]|1[0-2])$/.test(p) ? p : "",
    };
  });

  if (erros.length) return { ok: false, erros };
  const ev = limpar(b["event_id"], 64);
  return {
    ok: true,
    dados: {
      nome: nome!,
      whatsapp: whatsapp!,
      email,
      vinculo: vinculo as Entrada["vinculo"],
      reserva_ref: limpar(b["reserva_ref"], 80),
      novidades: b["novidades"] === true,
      indicados,
      first_touch: toque(b["first_touch"]),
      last_touch: toque(b["last_touch"]),
      event_id: /^[A-Za-z0-9-]{8,64}$/.test(ev) ? ev : randomUUID(),
      fbp: limpar(b["fbp"], 120),
      fbc: limpar(b["fbc"], 400),
      consent_ads: b["consent_ads"] === true,
      page_url: limpar(b["page_url"], 400),
    },
  };
}

// ---------- Limite de envios
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function ipDe(request: Request): string {
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "sem-ip"
  );
}

/** Registra a tentativa e diz se passou do limite (por IP e por telefone, janela de 1 hora). */
export async function limiteExcedido(ip: string, telefone: string | null): Promise<boolean> {
  const sal = process.env["CLUBE_IP_SALT"] ?? "orc-clube";
  const chaves = [`ip:${sha256(sal + ip)}`];
  if (telefone) chaves.push(`tel:${telefone}`);
  const desde = new Date(Date.now() - 3600_000).toISOString();
  const contagens = await Promise.all(
    chaves.map((c) =>
      db
        .from("clube_rate_limit")
        .select("id", { count: "exact", head: true })
        .eq("chave", c)
        .gte("created_at", desde),
    ),
  );
  await db.from("clube_rate_limit").insert(chaves.map((chave) => ({ chave })));
  // Limpeza ocasional (1 em 20 envios): só guarda 2 dias.
  if (Math.random() < 0.05)
    await db
      .from("clube_rate_limit")
      .delete()
      .lt("created_at", new Date(Date.now() - 2 * 86400_000).toISOString());
  const ip_n = contagens[0]?.count ?? 0;
  const tel_n = contagens[1]?.count ?? 0;
  return ip_n >= LIMITE_IP_HORA || tel_n >= LIMITE_TEL_HORA;
}

// ---------- Gravação
export type Registro =
  | {
      ok: true;
      codigo: string;
      participant_id: string;
      novo: boolean;
      indicados: { id: string; nome: string; periodo_viagem: string | null }[];
    }
  | { ok: false; indices: number[] };

const canal = (t: Toque | null) => (t?.canal ? t.canal.slice(0, 80) : "direto");

export async function registrar(d: Entrada): Promise<Registro> {
  const { data, error } = await db.rpc("clube_registrar", {
    p: {
      nome: d.nome,
      whatsapp: d.whatsapp,
      email: d.email,
      vinculo: d.vinculo,
      reserva_ref: d.reserva_ref,
      novidades: d.novidades,
      origem: canal(d.first_touch ?? d.last_touch),
      origem_last: canal(d.last_touch ?? d.first_touch),
      first_touch: d.first_touch,
      last_touch: d.last_touch,
      event_id: d.event_id,
      indicados: d.indicados,
    },
  });
  if (error) {
    const m = /clube_dup:(\d+)/.exec(error.message ?? "");
    if (m) return { ok: false, indices: [Number(m[1])] };
    throw new Error(error.message);
  }
  if (!data?.ok)
    return { ok: false, indices: (data?.erros ?? []).map((e: { index: number }) => e.index) };
  return data as Registro;
}

export async function gravarEvento(d: Entrada, participantId: string, userAgent: string) {
  const t = d.last_touch ?? d.first_touch ?? {};
  await db.from("clube_tracking_events").insert({
    event_id: d.event_id,
    participant_id: participantId,
    evento: "generate_lead",
    n_indicados: d.indicados.length,
    utm_source: t.utm_source ?? null,
    utm_medium: t.utm_medium ?? null,
    utm_campaign: t.utm_campaign ?? null,
    utm_content: t.utm_content ?? null,
    utm_term: t.utm_term ?? null,
    gclid: t.gclid ?? null,
    fbclid: t.fbclid ?? null,
    fbp: d.fbp || null,
    fbc: d.fbc || null,
    referrer: t.referrer ?? null,
    landing_url: t.landing ?? null,
    first_touch: d.first_touch,
    last_touch: d.last_touch,
    user_agent: userAgent.slice(0, 300),
  });
}

export async function marcarEvento(
  eventId: string,
  campos: { meta_capi_status?: string; webhook_status?: string },
) {
  await db.from("clube_tracking_events").update(campos).eq("event_id", eventId);
}

const comTempo = (ms: number) => AbortSignal.timeout(ms);

/** Webhook configurável (CRM do ClickMassa, Zapier, n8n...). Sem CLUBE_WEBHOOK_URL, não envia nada. */
export async function enviarWebhook(
  d: Entrada,
  r: Extract<Registro, { ok: true }>,
): Promise<string> {
  const url = process.env["CLUBE_WEBHOOK_URL"];
  if (!url) return "desligado";
  const secret = process.env["CLUBE_WEBHOOK_SECRET"];
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(secret ? { authorization: `Bearer ${secret}` } : {}),
      },
      body: JSON.stringify({
        evento: "orc_clube_inscricao",
        event_id: d.event_id,
        criado_em: new Date().toISOString(),
        participante: {
          codigo: r.codigo,
          novo: r.novo,
          nome: d.nome,
          whatsapp: `+${d.whatsapp}`,
          email: d.email,
          vinculo: d.vinculo,
          reserva_ref: d.reserva_ref || null,
          origem: canal(d.first_touch ?? d.last_touch),
        },
        indicados: d.indicados.map((i, k) => ({
          id: r.indicados[k]?.id,
          nome: i.nome,
          telefone: `+${i.telefone}`,
          periodo_viagem: i.periodo_viagem || null,
        })),
        utm: d.last_touch,
      }),
      signal: comTempo(4000),
    });
    return res.ok ? "enviado" : `erro ${res.status}`;
  } catch {
    return "erro";
  }
}

/** API de Conversões do Meta (Lead), com o mesmo event_id do navegador. Só com aceite de marketing e as variáveis. */
export async function enviarMetaCapi(d: Entrada, ip: string, userAgent: string): Promise<string> {
  const token = process.env["META_CAPI_TOKEN"];
  const pixel = process.env["META_PIXEL_ID"];
  if (!token || !pixel) return "desligado";
  if (!d.consent_ads) return "sem consentimento";
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${pixel}/events?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          data: [
            {
              event_name: "Lead",
              event_time: Math.floor(Date.now() / 1000),
              event_id: d.event_id,
              action_source: "website",
              event_source_url: d.page_url || undefined,
              user_data: {
                em: d.email ? [sha256(d.email)] : undefined,
                ph: [sha256(d.whatsapp)],
                fbp: d.fbp || undefined,
                fbc: d.fbc || undefined,
                client_ip_address: ip !== "sem-ip" ? ip : undefined,
                client_user_agent: userAgent || undefined,
              },
              custom_data: { content_name: "ORC Clube", num_indicados: d.indicados.length },
            },
          ],
          ...(process.env["META_TEST_EVENT_CODE"]
            ? { test_event_code: process.env["META_TEST_EVENT_CODE"] }
            : {}),
        }),
        signal: comTempo(4000),
      },
    );
    return res.ok ? "enviado" : `erro ${res.status}`;
  } catch {
    return "erro";
  }
}
