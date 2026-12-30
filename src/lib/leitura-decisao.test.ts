import { describe, expect, it } from "vitest";
import { agruparBlocos, decidir, type DecisaoEntrada } from "./decisao";
import { lerDecisao } from "./leitura-decisao";

// Caso real de 12/12/2026: Midsize Sedan, retirada 19/12 (13 de 18 vendidos, 2025 tinha 16 a esta altura).
const entrada = (o: Partial<DecisaoEntrada> = {}): DecisaoEntrada => ({
  date: "2026-12-19",
  category: "Midsize Sedan",
  lead: 7,
  frota: 18,
  vagos: 5,
  tarifa: 78.65,
  occ: "abaixo",
  gapPp: -19.4,
  gapCarros: -3,
  ritmo: "abaixo",
  ritmoAtual: 1,
  ritmoRef: 2.9,
  ritmoAno: "2025",
  hist: { faixa: { de: 75, ate: 81, datas: 21, revVeic: 61 }, fonte: "mes", rotulo: "dezembro" },
  evento: false,
  mercado: { n: 2, idadeDias: 2, pct: 13.2, mediana: 69.5 },
  captura: null,
  meta: {
    occLivre: 0.739,
    frota: 18,
    elasticidade: null,
    tetoTarifa: 87,
    anoMeta: "2025",
    revMeta: 63.16,
    anoParecido: "2025",
    entra: 0.0168,
    occAtual: 0.7222,
    occPrevista: 0.739,
    revJa: 48.15,
    diariaPaga: 67.85,
    revPrevista: 49.29,
    occNecessaria: 0.943,
    razao: 0.78,
    sinal: "abaixo",
  },
  ...o,
});
const ler = (o: Partial<DecisaoEntrada> = {}) =>
  lerDecisao(agruparBlocos([decidir(entrada(o))!])[0]!);

describe("leitura da decisão", () => {
  it("Baixar: decisão, dinheiro × dinheiro, o que cada sinal pede e a conta", () => {
    const l = ler();
    expect([l.titulo, l.de, l.para]).toEqual(["Baixar 10%", "US$ 79", "US$ 71"]);
    expect(l.meta).toMatchObject({ ano: "2025", bate: false });
    expect(Math.round(l.meta!.pct)).toBe(78);
    expect(l.sinais.map((s) => s.voto)).toEqual(["baixar", "baixar", "manter"]);
    expect(l.sinais[0]!.texto).toContain("13 de 18 carros vendidos: 3 a menos");
    expect(l.conclusao).toBe(
      "O desconto se paga com 1 carro além do previsto. Para bater 2025, precisa vender os 5 carros livres.",
    );
  });
  it("frota de antes muito menor: não compara com o melhor ano", () => {
    const l = ler({ frotaPequena: true, meta: null });
    expect(l.sinais[0]).toMatchObject({ voto: "sem-dado" });
    expect(l.sinais[0]!.texto).toContain("sem ano para comparar");
    expect(l.conclusao).toContain("menor que um terço");
    expect(JSON.stringify(l)).not.toContain("a menos que o melhor ano");
  });
  it("hoje, previsto e meta na mesma régua; o que falta no bloco e a parte dos próximos 14 dias", () => {
    const l = ler();
    expect([l.meta!.hoje, l.meta!.previsto, l.meta!.alvo]).toEqual([48.15, 49.29, 63.16]);
    // (63,16 − 49,29) × 18 carros; a retirada (19/12) chega antes de 14 dias
    expect(l.jogo!.titulo).toBe("Faltam US$ 250 para a meta");
    expect(l.jogo!.parte).toMatch(/^US\$ \d+ dependem das vendas até 19\/12$/);
    expect(ler({ occ: "acima", gapPp: 16, gapCarros: 3, vagos: 2 }).jogo!.titulo).toContain(
      "a mais com o aumento",
    );
    expect(ler({ meta: null }).jogo?.titulo ?? "").not.toContain("Faltam");
  });
  it("limite do desconto: os detalhes falam o mesmo % do título e dizem por que parou", () => {
    // 35 p.p. atrás pede 15%; com meta de US$ 65 e 5 livres, só até 10% ainda dá.
    const l = ler({ gapPp: -35, meta: { ...entrada().meta!, revMeta: 65 } });
    const det = (n: string) => l.detalhes.find((x) => x.nome === n)?.texto ?? "";
    expect(l.titulo).toBe("Baixar 10%");
    expect(det("Por que este %")).toContain("a regra pediria 15%");
    expect(det("Por que este %")).toContain(`Parou em ${l.titulo.replace("Baixar ", "")}`);
    expect(det("Sem mudar o preço")).toContain("US$ 49 por carro/dia");
    expect(det("Se baixar")).toMatch(/mesmos carros do previsto, US\$ 49/);
  });
  it("sem carros livres para alcançar a meta, diz até onde chega em vez de prometer", () => {
    expect(ler({ vagos: 3 }).conclusao).toContain("não bate 2025");
  });
  it("Revisar canais e dia isolado viram Manter o preço, com o motivo", () => {
    const c = ler({
      gapPp: -8,
      gapCarros: -2,
      mercado: { n: 4, idadeDias: 1, pct: -10, mediana: 87 },
    });
    expect([c.escolha, c.titulo, c.alem]).toEqual([
      "manter",
      "Manter o preço",
      "revisar canais e demanda",
    ]);
    expect(c.para).toBeNull();
    const i = ler({ viz: { raio: 2, n: 4, abaixo: 1, ruim: false, datas: [] } });
    expect(i.titulo).toBe("Manter o preço");
    expect(i.conclusao).toMatch(/^Dia isolado/);
  });
  it("Subir: mostra o ganho por carro livre", () => {
    const l = ler({ occ: "acima", gapPp: 16, gapCarros: 3, vagos: 2 });
    expect(l.escolha).toBe("subir");
    expect(l.conclusao).toMatch(/os 2 carros livres que restam pagam US\$ \d+ a mais por dia cada/);
    expect(l.conclusao).toContain("mais caros que o mercado");
  });
  it("sem meta nem cotação não quebra nem inventa número", () => {
    const l = ler({
      meta: null,
      mercado: { n: 0, idadeDias: null, pct: null, mediana: null },
      hist: { faixa: null, fonte: null },
    });
    expect(l.meta).toBeNull();
    expect(l.sinais[1]!.voto).toBe("sem-dado");
    expect(JSON.stringify(l)).not.toMatch(/NaN|undefined/);
  });
});
