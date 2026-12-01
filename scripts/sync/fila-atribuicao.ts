// SIMULAÇÃO da atribuição de atendimentos pendentes pela fila (nunca escreve no ClickMassa).
// Roda no GitHub Actions a cada 5 min (.github/workflows/fila-atribuicao-simulacao.yml).
// Uso:
//   bun --env-file=.env.local scripts/sync/fila-atribuicao.ts            (janela de 2 h)
//   bun --env-file=.env.local scripts/sync/fila-atribuicao.ts 6          (janela em horas)
//   bun --env-file=.env.local scripts/sync/fila-atribuicao.ts relatorio  (resumo do que já foi simulado)
import { ehLead, simularAtribuicao } from "@/lib/sync/fila-atribuicao.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

type Linha = {
  criado_em: string;
  sugerido_nome: string | null;
  dono_nome: string | null;
  espera_min: number | null;
};

async function relatorio(): Promise<number> {
  const { data, error } = await db
    .from("fila_simulacao")
    .select("criado_em, sugerido_nome, dono_nome, espera_min, nome, sinais")
    .order("criado_em", { ascending: true });
  if (error) {
    console.error(error.message);
    return 1;
  }
  // Fora do relatório: clientes de reserva ("#1234 Fulano") gravados antes do filtro existir.
  const l = (
    data as (Linha & { nome: string | null; sinais: { queueId?: number | null } | null })[]
  ).filter((x) => ehLead(x.nome, x.sinais?.queueId));
  const comDono = l.filter((x) => x.dono_nome);
  const iguais = comDono.filter((x) => x.dono_nome === x.sugerido_nome).length;
  const esperas = comDono.map((x) => x.espera_min ?? 0).sort((a, b) => a - b);
  const mediana = esperas.length ? esperas[Math.floor(esperas.length / 2)] : null;
  const por = (campo: "sugerido_nome" | "dono_nome") => {
    const m: Record<string, number> = {};
    for (const x of l) if (x[campo]) m[x[campo]!] = (m[x[campo]!] ?? 0) + 1;
    return m;
  };
  console.log(
    JSON.stringify(
      {
        simulados: l.length,
        primeiro: l[0]?.criado_em ?? null,
        ultimo: l.at(-1)?.criado_em ?? null,
        semDonoAinda: l.length - comDono.length,
        coincidiramComOClickMassa: iguais,
        esperaMedianaAteDonoMin: mediana,
        esperaMaximaMin: esperas.at(-1) ?? null,
        fila_escolheria: por("sugerido_nome"),
        clickmassa_entregou: por("dono_nome"),
      },
      null,
      2,
    ),
  );
  return 0;
}

async function main(): Promise<number> {
  if (process.argv[2] === "relatorio") return relatorio();
  const janelaHoras = Number(process.argv[2]) || 2;
  const r = await simularAtribuicao({ janelaHoras });
  console.log(JSON.stringify(r, null, 2));
  return r.erros.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
