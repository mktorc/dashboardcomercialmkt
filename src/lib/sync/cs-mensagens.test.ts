import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
import { enviarAoContato } from "./cs-mensagens.server";

const c = { base: "https://cm", token: "a.e30.b", headers: { Authorization: "Bearer x" } };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });

/** Simula o ClickMassa e devolve os POSTs feitos. */
function simular(o: { ticket: string; fotoStatus?: number; semFoto?: boolean }) {
  const posts: { url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    if (init.method === "POST") {
      posts.push({ url, body: init.body });
      if (init.body instanceof FormData) return json({}, o.fotoStatus ?? 200);
      return json({ id: 99 });
    }
    if (url.endsWith("/lastTicket")) return json({ id: 7, whatsappId: 1, status: o.ticket });
    return o.semFoto
      ? new Response("", { status: 404 })
      : new Response("img", { headers: { "content-type": "image/jpeg" } });
  });
  return posts;
}
const enviar = (foto?: string) =>
  enviarAoContato(c, 1, "Ana Silva", { texto: "Oi", ...(foto ? { foto } : {}) });

describe("foto na mensagem da nota 5", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  it("atendimento aberto: uma mensagem só, foto com o texto na legenda", async () => {
    const posts = simular({ ticket: "open" });
    expect(await enviar("https://f")).toBeNull();
    expect(posts).toHaveLength(1);
    const f = posts[0]!.body as FormData;
    expect(f.get("body")).toBe("Oi");
    expect(f.get("medias")).toBeInstanceOf(Blob);
  });
  it("foto recusada: sai o texto", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const posts = simular({ ticket: "open", fotoStatus: 400 });
    expect(await enviar("https://f")).toBeNull();
    expect(posts).toHaveLength(2);
    expect(JSON.parse(posts[1]!.body as string).body).toBe("Oi");
  });
  it("foto fora do ar ou não pedida: só o texto", async () => {
    let posts = simular({ ticket: "open", semFoto: true });
    await enviar("https://f");
    expect(posts.map((p) => typeof p.body)).toEqual(["string"]);
    posts = simular({ ticket: "open" });
    await enviar();
    expect(posts.map((p) => typeof p.body)).toEqual(["string"]);
  });
  it("atendimento fechado: abre com o texto e manda a foto no novo, sem legenda", async () => {
    const posts = simular({ ticket: "closed" });
    expect(await enviar("https://f")).toBeNull();
    expect(posts.map((p) => p.url)).toEqual(["https://cm/tickets", "https://cm/messages/99"]);
    expect((posts[1]!.body as FormData).get("body")).toBe("");
  });
  it("atendimento fechado: falha na foto não vira erro (o texto já saiu)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    simular({ ticket: "closed", fotoStatus: 500 });
    expect(await enviar("https://f")).toBeNull();
  });
});
