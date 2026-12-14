/**
 * Registro diário das sugestões da Fila de decisões, sem depender de alguém abrir a aba Prioridades no navegador.
 * Mesma conta da tela (src/lib/decisor-dados.ts → criarDecisor), configuração padrão, sem filtros. Grava em
 * pricing_suggestion_log (uma linha por dia × data × categoria; o que já existe no dia fica como está) e escreve no resumo do
 * GitHub Actions as 10 decisões de "Decidir hoje". Nada aqui altera tarifa.
 *
 * Uso: npx tsx scripts/registrar-sugestoes-precificacao.ts [--dry-run]
 * Precisa de SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.
 */
import { appendFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { carregarColetas, carregarNossas } from "@/lib/competitive-data";
import { rateKey } from "@/lib/categoria";
import { carregarDemanda } from "@/components/precificacao/useDemandaPreco";
import { carregarRegras, versaoRegras } from "@/lib/regras-precificacao";
import { horaNY, pickup, prepararReservas } from "@/lib/demanda-preco";
import { montarDecisorPadrao, pickupPorCategoriaMes } from "@/lib/decisor-dados";
import { sugestoesDoDia } from "@/lib/decisao-pipeline";
import { perfisPreco } from "@/lib/meta-faturamento";
import {
  agruparBlocos,
  decidirHoje,
  sugestaoTxt,
  GRUPO_TXT,
  grupoDe,
  type Decisao,
} from "@/lib/decisao";
import { priorityRows, DEFAULT_CRIT } from "@/lib/prioridades";
import { addDays, carregarRitmoPublicado } from "@/lib/occupancy-pace";
import { ritmoAoVivo } from "@/lib/occupancy-live";

const TABELA = "pricing_suggestion_log";
const LOTE = 500;
const MAX_ATRASO_DIAS = 3;
const seco = process.argv.includes("--dry-run");

const url = process.env["SUPABASE_URL"];
const chave = process.env["SUPABASE_SERVICE_ROLE_KEY"];
if (!url || !chave) {
  console.error("Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
const db = createClient(url, chave, { auth: { persistSession: false } });

const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

async function main() {
  const publicado = await carregarRitmoPublicado(db);
  if (!publicado) throw new Error("Sem ritmo de reservas publicado.");
  const { payload, vivoEm } = await ritmoAoVivo(db, publicado);
  const hoje = horaNY(new Date()).slice(0, 10);
  // As reservas são lidas na hora; só o histórico e as canceladas vêm da publicação (previsao-ocupacao.yml), que atrasa horas.
  if (!vivoEm || publicado.payload.hoje < addDays(hoje, -MAX_ATRASO_DIAS)) {
    console.error(
      `Ritmo publicado em ${publicado.payload.hoje}${vivoEm ? "" : ", sem leitura ao vivo"}; hoje é ${hoje}: nada registrado.`,
    );
    process.exit(1);
  }
  const [snaps, rates, dem, regras] = await Promise.all([
    carregarColetas(db),
    carregarNossas(db),
    carregarDemanda(db),
    carregarRegras(db),
  ]);
  const pk = pickup(prepararReservas(dem.reservas), hoje);
  const { model, decide, moeda } = montarDecisorPadrao({
    payload,
    rates,
    snaps,
    pickupPorCatMes: pickupPorCategoriaMes(pk),
    perfis: perfisPreco(prepararReservas(dem.reservas)),
    regras,
  });
  const fonte = new Map(
    rates.map((r) => [
      rateKey(r.pickupDate, r.category),
      { source: r.source ?? null, collectedAt: r.collectedAt ?? null },
    ]),
  );
  const linhas = sugestoesDoDia({
    model,
    base: payload.hoje,
    decide,
    fonteTarifa: (d, c) => fonte.get(rateKey(d, c)) ?? null,
    versao: versaoRegras(regras),
  });

  let gravadas = 0;
  if (!seco)
    for (let i = 0; i < linhas.length; i += LOTE) {
      const { error, count } = await db.from(TABELA).upsert(linhas.slice(i, i + LOTE), {
        onConflict: "snapshot_date,pickup_date,category",
        ignoreDuplicates: true,
        count: "exact",
      });
      if (error) throw error;
      gravadas += count ?? 0;
    }

  // "Decidir hoje" no período padrão da tela (de hoje até o fim da base), na mesma ordem dos cartões.
  const rows = priorityRows(
    model,
    payload.hoje,
    {
      from: payload.hoje,
      to: payload.ate,
      category: null,
      minLead: 0,
      maxLead: 400,
    },
    DEFAULT_CRIT,
  );
  const ds = rows.map(decide).filter((d): d is Decisao => d != null);
  const top = decidirHoje(agruparBlocos(ds), 10);
  const linhasTop = top.map((b, i) => {
    const periodo = b.de === b.ate ? dataBR(b.de) : `${dataBR(b.de)}–${dataBR(b.ate)}`;
    const sug = sugestaoTxt(b, moeda);
    return `| ${i + 1} | ${b.urgencia === "alta" ? "Crítica" : "Atenção"} | US$ ${Math.round(b.emJogo)} | ${b.category} | ${periodo} | ${GRUPO_TXT[grupoDe(b.acao)]}${sug ? ` ${sug}` : ""} | D-${b.lead} |`;
  });
  const resumo = [
    `## Fila de decisões de ${dataBR(payload.hoje)}`,
    "",
    `${linhas.length} sugestões na janela de ação${seco ? " (teste: nada gravado)" : `, ${gravadas} novas gravadas no registro`}.`,
    "",
    "| # | Nível | Em jogo (14 dias) | Categoria | Retirada | Ação | Antecedência |",
    "|---|---|---|---|---|---|---|",
    ...linhasTop,
    "",
  ].join("\n");
  console.log(resumo);
  const arq = process.env["GITHUB_STEP_SUMMARY"];
  if (arq) appendFileSync(arq, resumo);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
