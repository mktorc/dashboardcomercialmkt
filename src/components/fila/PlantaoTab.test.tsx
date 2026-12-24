import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DiaLinha, PlantaoTab } from "./PlantaoTab";

const semana = (ini: string, fim: string) =>
  Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, { ini, fim }]));
const v = (id: number, nome: string, ini: string, fim: string) => ({
  id,
  nome,
  ativo: true,
  usar_horario: true,
  horarios: semana(ini, fim),
});
const vendedores = [v(1, "Gessica", "16:00", "22:30"), v(2, "Mauro", "08:00", "18:00")];
const p = (id: number, vendedor_id: number, data: string | null, ini: string, fim: string) => ({
  id,
  vendedor_id,
  data,
  dia: data ? null : 4,
  ini,
  fim,
  alternar_ref: null,
});
const resposta = {
  plantoes: [
    p(1, 2, null, "22:30", "08:00"),
    p(2, 1, "2026-12-24", "00:00", "12:59"),
    p(3, 2, "2026-12-24", "13:00", "16:59"),
  ],
  agora: [1],
  receptores: [{ id: 1, motivo: "data_especial" }],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T12:17:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

const api = (async () => resposta) as never;
const nada = () => undefined;
function render(el: React.ReactNode) {
  const qc = new QueryClient();
  qc.setQueryData(["fila-plantoes"], resposta);
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{el}</QueryClientProvider>)
    .replace(/<li/g, "|<li")
    .replace(/<[^>]+>/g, "");
}

it("visão geral: a data especial substitui o expediente e o sobreaviso", () => {
  const txt = render(<PlantaoTab vendedores={vendedores} api={api} />);
  expect(txt).toContain("Agora vale a data especial");
  expect(txt.split("|").slice(1)).toEqual([
    "00:00–13:00Gessicadata especial",
    "13:00–17:00Maurodata especial",
    "17:00–18:00Gessica e Mauroexpediente",
    "18:00–22:30Gessicaexpediente",
    "22:30–24:00Maurosobreaviso",
  ]);
});

it("por dia: mostra a data especial só no dia dela", () => {
  const dia = (d: number) =>
    render(
      <DiaLinha
        dia={d}
        vendedores={vendedores}
        plantoes={resposta.plantoes}
        nome={new Map(vendedores.map((x) => [x.id, x.nome]))}
        cobreAntigo={[]}
        api={api}
        onSalvo={nada}
        onRemover={nada}
        removendo={false}
      />,
    );
  expect(dia(4)).toContain("00:00–13:00EspecialGessica");
  expect(dia(4)).toContain("13:00–17:00EspecialMauro");
  expect(dia(4)).toContain("17:00–22:30Expediente");
  expect(dia(5)).toContain("Sexta 25/12");
  expect(dia(5)).not.toContain("Especial");
});
