// "Aplicar no HQ" da Precificação: muda a diária de uma categoria em dias do Rate Calendar do HQ Rentals, a partir de um
// bloco da Fila de decisões. Só pelo botão do painel, com a confirmação do usuário (lista de dias, de → para).
// Antes de escrever: confere o acesso à Precificação, lê as tarifas da categoria na hora e monta o plano (src/lib/hq-precos.ts):
// dia sem tarifa, tarifa do HQ diferente da que a confirmação mostrou (lerDiariasHq, lida ao abrir) ou mudança acima de 30% ficam de fora, com o motivo.
// Cada PUT é conferido (mesmo id, valor gravado). Tudo vai para pricing_hq_log (quem, o quê, o que o HQ respondeu).

import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { PRICING_STUDY_EMAIL } from "@/lib/roles";
import { nomesHq } from "@/lib/categoria";
import { horaNY } from "@/lib/demanda-preco";
import {
  diariasDoDia,
  juntarDiarias,
  juntarPlanos,
  lerDiarias,
  planejar,
  tarifasDaResposta,
  validarItens,
  type AplicacaoHq,
  type DiariaHq,
  type ItemPreco,
  type LeituraTarifa,
  type PassoPlano,
  type TarifaHq,
  type TemporadaHq,
} from "@/lib/hq-precos";

type HqResp = Record<string, unknown> & {
  success?: boolean;
  status_code?: number;
  errors?: unknown;
  message?: string;
};

export type ResultadoPreco = {
  ok: boolean;
  message: string;
  aplicados: { date: string; de: number; para: number }[];
  falhas: { date: string; motivo: string }[];
};

function hq() {
  const base = process.env["HQ_BASE_URL"]?.replace(/\/$/, "");
  const tenant = process.env["HQ_TENANT_TOKEN"];
  const user = process.env["HQ_USER_TOKEN"];
  if (!base || !tenant || !user) throw new Error("Credenciais do HQ não configuradas no servidor.");
  const auth = `Basic ${Buffer.from(`${tenant}:${user}`).toString("base64")}`;
  return async (path: string, init?: { method?: "GET" | "PUT"; body?: unknown }) => {
    const r = await fetch(`${base}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        Authorization: auth,
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
      },
      ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
    });
    let j: unknown = null;
    try {
      j = await r.json();
    } catch {
      /* corpo vazio */
    }
    return { http: r.status, ok: r.ok, j };
  };
}

/** Texto do erro do HQ (erros de negócio vêm com HTTP 200 e success: false). */
function errText(j: unknown, http: number): string {
  const o = (j ?? {}) as HqResp;
  const e = o.errors as Record<string, unknown> | unknown[] | undefined;
  if (e && !Array.isArray(e) && typeof e["error_message"] === "string") return e["error_message"];
  if (typeof o.message === "string" && o.message) return o.message;
  const sc = o.status_code ?? http;
  if (sc === 403) return "o usuário da integração não tem permissão para isso no HQ";
  if (sc === 401) return "credenciais do HQ recusadas";
  return `erro ${sc} do HQ`;
}

/** Mesmo acesso da página: módulo Precificação (nem o admin entra sem ele) ou o e-mail do estudo. */
async function podePrecificar(context: {
  supabase: SupabaseClient<Database>;
  userId: string;
  claims: unknown;
}) {
  const email = (context.claims as { email?: string } | undefined)?.email ?? "";
  if (email.trim().toLowerCase() === PRICING_STUDY_EMAIL) return true;
  const { data } = await context.supabase
    .from("user_access")
    .select("modules")
    .eq("user_id", context.userId)
    .maybeSingle();
  return (data?.modules ?? []).includes("precificacao");
}

/** Diária de cada data no HQ, lida na hora (só leitura): é sobre ela que a confirmação aplica o % da sugestão. */
export const lerDiariasHq = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { category: string; itens: { date: string; tarifa: number }[] }) => {
    if (typeof d?.category !== "string" || !d.category.trim())
      throw new Error("Categoria inválida");
    const itens = validarItens(
      (d.itens ?? []).map((x) => ({ date: x.date, atual: x.tarifa, novo: x.tarifa })),
      horaNY(new Date()).slice(0, 10),
    );
    return {
      category: d.category.trim(),
      itens: itens.map((x) => ({ date: x.date, tarifa: x.atual })),
    };
  })
  .handler(async ({ data, context }): Promise<DiariaHq[]> => {
    if (!(await podePrecificar(context))) throw new Error("Sem acesso ao módulo Precificação.");
    const datas = data.itens.map((x) => x.date);
    const [lidas, snaps, log] = await Promise.all([
      lerTarifas(hq(), data.category),
      // Mais novo primeiro; 1.000 linhas cobrem as 31 datas (2 leituras por dia no máximo, 14 dias).
      supabaseAdmin
        .from("our_rate_snapshots" as never)
        .select("pickup_date,source,season,collected_at")
        .in("category", nomesHq(data.category))
        .in("pickup_date", datas)
        .order("collected_at", { ascending: false })
        .limit(1000),
      supabaseAdmin
        .from("pricing_hq_log" as never)
        .select("at,applied")
        .in("category", [data.category, ...nomesHq(data.category)])
        .order("at", { ascending: false })
        .limit(200),
    ]);
    if ("erro" in lidas) throw new Error(lidas.erro);
    // Sem o registro ou as leituras não dá para saber se a data já mudou: não arrisca descontar duas vezes.
    if (snaps.error || log.error)
      throw new Error("não deu para conferir as mudanças anteriores; tente de novo");
    const leituras = new Map<string, LeituraTarifa>();
    const linhas = (snaps.data ?? []) as unknown as {
      pickup_date: string;
      source: string;
      season: string | null;
      collected_at: string;
    }[];
    // Mesma preferência do painel (carregarNossas): cotação do site; sem ela, o calendário do HQ.
    for (const doSite of [true, false])
      for (const r of linhas)
        if ((r.source === "site_cotacao") === doSite && !leituras.has(r.pickup_date))
          leituras.set(r.pickup_date, {
            em: r.collected_at,
            dias: doSite ? Number(/(\d+) diárias/.exec(r.season ?? "")?.[1] ?? 7) : 1,
          });
    const aplicacoes = (log.data ?? []) as unknown as AplicacaoHq[];
    return juntarDiarias(
      lidas.classes.map((c) => lerDiarias(data.itens, c.tarifas, c.classId, leituras, aplicacoes)),
    );
  });

/** Diária de cada dia no HQ para mostrar no cartão, ao lado da média de 7 diárias (só leitura; inclui as temporadas). */
export const diariasDoCartao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { category: string; datas: string[] }) => {
    if (typeof d?.category !== "string" || !d.category.trim())
      throw new Error("Categoria inválida");
    if (
      !Array.isArray(d.datas) ||
      d.datas.length > 366 ||
      d.datas.some((x) => !/^\d{4}-\d{2}-\d{2}$/.test(String(x)))
    )
      throw new Error("Datas inválidas");
    return { category: d.category.trim(), datas: d.datas };
  })
  .handler(async ({ data, context }) => {
    if (!(await podePrecificar(context))) throw new Error("Sem acesso ao módulo Precificação.");
    const call = hq();
    const [lidas, sea] = await Promise.all([
      lerTarifas(call, data.category),
      call("/car-rental/seasons?limit=100"),
    ]);
    if ("erro" in lidas) throw new Error(lidas.erro);
    if (!sea.ok)
      throw new Error(`Não deu para ler as temporadas do HQ: ${errText(sea.j, sea.http)}.`);
    const temporadas = (
      Array.isArray(sea.j) ? sea.j : ((sea.j as { data?: unknown[] } | null)?.data ?? [])
    ) as TemporadaHq[];
    const [primeira, ...outras] = lidas.classes.map((c) =>
      diariasDoDia(data.datas, c.tarifas, temporadas, c.classId),
    );
    // Classes da mesma categoria com diárias diferentes: não mostra um valor só como se fosse o das duas.
    return primeira!.map((x, i) =>
      outras.every((o) => o[i]!.hq === x.hq) ? x : { date: x.date, hq: null },
    );
  });

export const aplicarPrecoNoHq = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { category: string; itens: ItemPreco[] }) => {
    if (typeof d?.category !== "string" || !d.category.trim())
      throw new Error("Categoria inválida");
    return {
      category: d.category.trim(),
      itens: validarItens(d.itens, horaNY(new Date()).slice(0, 10)),
    };
  })
  .handler(async ({ data, context }): Promise<ResultadoPreco> => {
    const email = (context.claims as { email?: string } | undefined)?.email ?? null;
    if (!(await podePrecificar(context)))
      return {
        ok: false,
        message: "Sem acesso ao módulo Precificação.",
        aplicados: [],
        falhas: [],
      };

    const res = await aplicar(data);
    // Registro (auditoria). Sem a tabela (SQL ainda não rodado), só segue.
    await supabaseAdmin
      .from("pricing_hq_log" as never)
      .insert({
        user_id: context.userId,
        user_email: email,
        category: data.category,
        requested: data.itens,
        applied: res.aplicados,
        failed: res.falhas,
        ok: res.ok,
        message: res.message,
      } as never)
      .then(
        () => undefined,
        () => undefined,
      );
    return res;
  });

type ClasseHq = { nome: string; classId: number; tarifas: TarifaHq[] };

/** Classes de veículo da categoria no HQ (a SUV Executive tem duas) e as tarifas de cada uma, com os dias do calendário. */
async function lerTarifas(
  call: ReturnType<typeof hq>,
  category: string,
): Promise<{ classes: ClasseHq[] } | { erro: string }> {
  // 1) Categoria do painel → classes do HQ (mesmo nome que o sync do calendário grava).
  const cls = await call("/fleets/vehicle-classes?limit=100");
  if (!cls.ok)
    return { erro: `Não deu para ler as categorias do HQ: ${errText(cls.j, cls.http)}.` };
  const lista = ((cls.j as { fleets_vehicle_classes?: unknown[] } | null)?.fleets_vehicle_classes ??
    []) as { id: number; name: string; active: boolean }[];
  const norm = (s: string) => s.trim().toLowerCase();
  const classes: ClasseHq[] = [];
  for (const nome of nomesHq(category)) {
    const achadas = lista.filter((c) => c.active && norm(c.name) === norm(nome));
    if (achadas.length !== 1)
      return { erro: `Categoria "${nome}" não encontrada (ou repetida) no HQ.` };
    const classId = Number(achadas[0]!.id);
    // 2) Tarifas da classe, com os dias do calendário, lidas agora (o id da tarifa sempre vem daqui).
    const tr = await call(`/car-rental/rates?include_rate_calendar=1&vehicle_class_id=${classId}`);
    const tarifas = tarifasDaResposta(tr.j);
    if (!tr.ok || (tr.j as HqResp | null)?.success === false || tarifas.length === 0)
      return { erro: `Não deu para ler as tarifas do HQ: ${errText(tr.j, tr.http)}.` };
    classes.push({ nome, classId, tarifas });
  }
  return { classes };
}

/** Um PUT, conferido. `motivo` null = gravado; `parar`: nada mais vai passar (credencial) ou é preciso conferir no HQ. */
async function gravar(
  call: ReturnType<typeof hq>,
  classId: number,
  p: Extract<PassoPlano, { ok: true }>,
): Promise<{ motivo: string | null; parar?: boolean }> {
  const r = await call(`/car-rental/rates/${p.rateId}`, {
    method: "PUT",
    body: { season_id: p.seasonId, vehicle_class_id: classId, daily_rate: p.novo },
  });
  const j = (r.j ?? {}) as HqResp;
  const volta = (j["car_rental_rate"] ?? null) as { id?: number; daily_rate?: string } | null;
  if (!r.ok || j.success === false || !volta)
    return {
      motivo: `HQ recusou: ${errText(r.j, r.http)}`,
      parar: r.http === 401 || r.http === 403,
    };
  // Não deveria acontecer (o id veio da leitura): o HQ criou outra tarifa. Para tudo e avisa.
  if (Number(volta.id) !== p.rateId)
    return {
      motivo: `o HQ criou uma tarifa nova (id ${volta.id}) em vez de alterar a ${p.rateId}: conferir no HQ`,
      parar: true,
    };
  const gravado = Number(volta.daily_rate);
  if (Math.abs(gravado - p.novo) > 0.005)
    return {
      motivo: `o HQ gravou US$ ${gravado.toFixed(2)}, não US$ ${p.novo.toFixed(2)}: conferir no HQ`,
    };
  return { motivo: null };
}

async function aplicar(data: { category: string; itens: ItemPreco[] }): Promise<ResultadoPreco> {
  const call = hq();
  const vazio = (message: string, falhas: ResultadoPreco["falhas"] = []): ResultadoPreco => ({
    ok: false,
    message,
    aplicados: [],
    falhas,
  });

  // 1 e 2) Classe da categoria e tarifas, lidas agora (o id da tarifa sempre vem daqui).
  const lidas = await lerTarifas(call, data.category);
  if ("erro" in lidas) return vazio(`${lidas.erro} Nada foi alterado.`);
  const { classes } = lidas;

  // 3) Plano: só os dias que passam em todas as travas, em todas as classes da categoria.
  const plano = juntarPlanos(classes.map((c) => planejar(data.itens, c.tarifas, c.classId)));
  const falhas = plano.flatMap((p) => (p.ok ? [] : [{ date: p.date, motivo: p.motivo }]));
  const aplicados: ResultadoPreco["aplicados"] = [];

  // 4) Um PUT por dia e classe, conferido.
  dias: for (const p of plano) {
    if (!p.ok) continue;
    for (const [i, passo] of p.passos.entries()) {
      const r = await gravar(call, classes[i]!.classId, passo);
      if (r.motivo == null) continue;
      const mudaram = classes.slice(0, i).map((c) => c.nome);
      falhas.push({
        date: p.date,
        motivo: mudaram.length
          ? `mudou só em ${mudaram.join(", ")}; em ${classes[i]!.nome}, ${r.motivo}. Iguale no HQ`
          : r.motivo,
      });
      if (r.parar) break dias;
      continue dias;
    }
    aplicados.push({ date: p.date, de: p.passos[0]!.hqAtual, para: p.passos[0]!.novo });
  }

  const n = aplicados.length;
  const message = n
    ? `${data.category}: tarifa alterada no HQ em ${n} data${n === 1 ? "" : "s"}${falhas.length ? `; ${falhas.length} ficaram de fora` : ""}.`
    : `Nenhuma tarifa alterada no HQ${falhas.length ? `: ${falhas[0]!.motivo}` : ""}.`;
  return { ok: n > 0 && falhas.length === 0, message, aplicados, falhas };
}
