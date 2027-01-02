// Aba "Como funciona": explica, em linguagem de operação, como o painel decide cada ação.
// Lista de tópicos à esquerda, conteúdo do tópico à direita (no celular, tópicos em linha).
// Os números vêm das regras em vigor (fleet_settings) e das constantes do motor: o texto nunca
// fica desatualizado quando alguém muda uma regra.
import { useState, type ReactNode } from "react";
import {
  ArrowLeftRight,
  ArrowUpCircle,
  CheckCircle2,
  Clock,
  Palette,
  CalendarCheck,
  PhoneCall,
  Repeat,
  Scale,
  Truck,
  UserCheck,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { TRANSFER_HOURS, TURNAROUND_HOURS } from "@/lib/frota";
import { CATEGORY_RANK, type FrotaRegras } from "@/lib/frota-config";
import { ALOCACAO_APLICAR_DIAS, REMANEJAR_ATE_H } from "@/lib/frota-alocacao";
import { COST, LATE_H } from "@/lib/frota-otimizador";

const usd = (n: number) => `US$ ${Math.round(n).toLocaleString("pt-BR")}`;

/** Uma condição do upgrade: o que precisa valer e o valor em vigor. */
function Condicao({
  titulo,
  valor,
  children,
}: {
  titulo: string;
  valor: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3 rounded-lg border px-3 py-2.5">
      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-violet-400" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="font-medium text-foreground">{titulo}</span>
          <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-xs font-medium tabular-nums text-violet-300">
            {valor}
          </span>
        </div>
        <p className="mt-0.5 text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}

function Cor({
  icon,
  cor,
  nome,
  children,
}: {
  icon: ReactNode;
  cor: string;
  nome: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3 rounded-lg border px-3 py-2.5">
      <span className={`mt-0.5 shrink-0 ${cor}`}>{icon}</span>
      <div>
        <span className={`font-medium ${cor}`}>{nome}</span>
        <p className="text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}

export function ComoFunciona({
  regras,
  diarias,
  horizonDays,
}: {
  regras: FrotaRegras;
  diarias: Map<string, number>;
  horizonDays: number;
}) {
  const sobra = regras.minLivresUpgrade - 1;
  const bloqueadas = regras.categoriasSemUpgrade.length
    ? regras.categoriasSemUpgrade.join(" e ")
    : "nenhuma";

  const topicos: { id: string; titulo: string; icon: ReactNode; corpo: ReactNode }[] = [
    {
      id: "upgrade",
      titulo: "Quando o upgrade é sugerido",
      icon: <ArrowUpCircle className="size-4 text-violet-400" />,
      corpo: (
        <>
          <p>
            O upgrade grátis só aparece se <b>todas</b> as condições abaixo valerem. Se uma falhar,
            o cartão da reserva mostra qual foi, em “Upgrade não sugerido”.
          </p>
          <ul className="space-y-2">
            <Condicao titulo="Só um nível acima" valor="1 nível">
              Nunca dois. Ordem: {CATEGORY_RANK.map((c) => c.label).join(" → ")}. Van 12 Seats fica
              fora.
            </Condicao>
            <Condicao titulo="Categoria de destino liberada" valor={`sem ${bloqueadas}`}>
              Essas categorias nunca recebem upgrade.
            </Condicao>
            <Condicao titulo="Reserva curta" valor={`menos de ${regras.maxDiariasUpgrade} diárias`}>
              Reserva com {regras.maxDiariasUpgrade} diárias ou mais não recebe upgrade.
            </Condicao>
            <Condicao
              titulo="Sobra carro na categoria de cima"
              valor={`${regras.minLivresUpgrade} livres → sobra ${sobra}`}
            >
              Na cidade da retirada, durante a reserva. Com {regras.minLivresUpgrade} livres, um vai
              no upgrade e {sobra === 1 ? "sobra 1" : `sobram ${sobra}`} para quem reservou naquela
              categoria. Com 1 livre só, o upgrade deixaria a categoria sem carro, então não é
              sugerido.
            </Condicao>
            <Condicao titulo="Não vem carro na volta" valor={`janela ${regras.janelaVoltaHoras}h`}>
              Se um motorista já vai até a outra cidade, ele traz o carro certo na volta em vez do
              upgrade (veja “Aproveitar a volta”).
            </Condicao>
            <Condicao
              titulo="Compensa no preço"
              valor={`transferência ${usd(regras.custoTransferenciaUsd)}`}
            >
              O sistema calcula quanto o upgrade deixa de faturar (diferença da diária média ×
              diárias). Quanto mais perto do custo de uma transferência, mais ele prefere
              transferir.{" "}
              {diarias.size
                ? "Diária média das reservas confirmadas com retirada nos últimos 30 dias."
                : "Sem diárias carregadas agora: o preço não está pesando."}
            </Condicao>
          </ul>
        </>
      ),
    },
    {
      id: "ordem",
      titulo: "Ordem de preferência",
      icon: <Scale className="size-4" />,
      corpo: (
        <>
          <p>
            O painel olha <b>todas as reservas dos próximos {horizonDays} dias de uma vez</b> e
            monta a escala de menor custo para a frota inteira. Por isso uma sugestão pode mexer em
            uma reserva que estava ok: às vezes trocar o carro de uma libera o carro certo para
            outra.
          </p>
          <p>Para cada reserva, tenta nesta ordem:</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>Manter</b> o carro que já está no HQ, se ele chega a tempo.
            </li>
            <li>
              <b>Trocar ou atribuir</b> um carro da mesma categoria que já está na cidade.
            </li>
            <li>
              <b>Upgrade grátis</b>, se todas as condições do upgrade valerem.
            </li>
            <li>
              <b>Transferir</b> um carro da outra cidade.
            </li>
            <li>
              <b>Sem solução</b>: ligar para o cliente e renegociar.
            </li>
          </ol>
          <p>
            Pesos usados na conta: transferência {COST.transfer}, upgrade {COST.upgrade} (mais o que
            deixa de faturar), trocar o carro do HQ {COST.change}, deixar sem carro{" "}
            {COST.unassigned.toLocaleString("pt-BR")}. Ganha o plano de menor soma.
          </p>
        </>
      ),
    },
    {
      id: "alocar",
      titulo: "Alocação automática",
      icon: <CalendarCheck className="size-4 text-amber-400" />,
      corpo: (
        <>
          <p>
            Com a chave ligada em <b>Regras</b>, o sistema coloca sozinho o carro das reservas que
            estão sem carro no HQ, com retirada nos próximos <b>{ALOCACAO_APLICAR_DIAS} dias</b>.
            Roda de manhã, à tarde e à noite.
          </p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>Calendário:</b> encaixar a reserva logo depois da anterior, com o carro parado o
              menor tempo possível.
            </li>
            <li>
              <b>Logística:</b> entre encaixes parecidos, usar o carro que já está na cidade.
            </li>
          </ol>
          <p>
            Exemplo: um carro livre em Orlando no dia 30 vai para a reserva de Miami no dia 31, e
            não para a de Orlando no dia 3, mesmo precisando de transferência.
          </p>
          <p>
            Se uma reserva nova encaixa melhor, ele remaneja as que <b>ele mesmo</b> colocou, até{" "}
            <b>{REMANEJAR_ATE_H}h</b> antes da retirada, e nunca deixa uma delas sem carro. Carro
            escolhido pela equipe não muda.
          </p>
          <p>
            Na aba Ações, a troca de um carro escolhido pela equipe aparece com o aviso{" "}
            <b>troca opcional</b> e quantas viagens ela evita. Para manter o carro, use o lápis (
            <b>Feito com ajuste</b>) e escolha “Mantive o carro atual”.
          </p>
          <p>
            Reserva em que nenhum carro da categoria serve fica para a aba Ações, onde pode sair um
            upgrade. O que foi gravado aparece no <b>Registro do HQ</b> como “automático”.
          </p>
          <p>
            Pesos: 1 dia parado {COST.idle}, 4 dias parados {COST.idle * 2}, transferência{" "}
            {COST.transfer}. Na aba Ações, o carro parado não entra na conta.
          </p>
        </>
      ),
    },
    {
      id: "volta",
      titulo: "Aproveitar a volta",
      icon: <ArrowLeftRight className="size-4 text-sky-400" />,
      corpo: (
        <>
          <p>
            Se um carro vai sair de uma cidade para a outra e, até <b>{regras.janelaVoltaHoras}h</b>{" "}
            depois da chegada dele, a cidade de origem precisa de um carro que está na outra, o
            sistema <b>não dá upgrade</b>: o motorista leva um e traz o outro na volta.
          </p>
          <p>
            Os dois cartões ficam marcados como <b>Ida (com volta)</b> e <b>Volta</b>, e a mensagem
            de WhatsApp da ida já diz o que trazer. Se tirar o upgrade deixasse alguma reserva sem
            carro, o upgrade continua.
          </p>
        </>
      ),
    },
    {
      id: "cores",
      titulo: "O que cada cor quer dizer",
      icon: <Palette className="size-4" />,
      corpo: (
        <ul className="space-y-2">
          <Cor icon={<Truck className="size-4" />} cor="text-sky-400" nome="Transferir">
            Levar o carro de uma cidade para a outra antes da retirada.
          </Cor>
          <Cor icon={<Repeat className="size-4" />} cor="text-emerald-400" nome="Trocar carro">
            A reserva já tem carro e ele é substituído por outro que já está na cidade.
          </Cor>
          <Cor icon={<UserCheck className="size-4" />} cor="text-amber-400" nome="Atribuir carro">
            A reserva está sem carro: colocar um que já está na cidade.
          </Cor>
          <Cor icon={<ArrowUpCircle className="size-4" />} cor="text-violet-400" nome="Dar upgrade">
            Entregar um carro da categoria de cima pelo preço da reservada.
          </Cor>
          <Cor icon={<PhoneCall className="size-4" />} cor="text-red-400" nome="Sem solução">
            Nenhum carro consegue atender: falar com o cliente.
          </Cor>
        </ul>
      ),
    },
    {
      id: "tempos",
      titulo: "Tempos respeitados",
      icon: <Clock className="size-4" />,
      corpo: (
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Viagem Orlando ↔ Miami: <b>{TRANSFER_HOURS}h</b>. O prazo de saída é a retirada menos{" "}
            {TRANSFER_HOURS}h.
          </li>
          <li>
            Na mesma cidade: <b>{TURNAROUND_HOURS}h</b> no mínimo entre a devolução e a próxima
            retirada.
          </li>
          <li>
            Reserva sem carro com retirada até <b>{LATE_H}h atrás</b> ainda entra na fila (retirada
            atrasada).
          </li>
          <li>Horários sempre de Orlando.</li>
        </ul>
      ),
    },
    {
      id: "hq",
      titulo: "O que o Feito faz no HQ",
      icon: <CheckCircle2 className="size-4 text-emerald-400" />,
      corpo: (
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <b>Trocar, atribuir ou transferir com carro novo:</b> “Aplicar no HQ” coloca o carro na
            reserva (substitui o anterior). “Já fiz no HQ” só marca como feito.
          </li>
          <li>
            <b>Upgrade:</b> primeiro registra o <b>upgrade grátis</b> no HQ (mantém categoria e
            preço contratados), depois coloca o carro. Se o HQ não aceitar a categoria, nada muda.
          </li>
          <li>
            Se o upgrade entrar mas o carro não, a reserva fica <b>sem carro no HQ</b> e aparece um
            alerta vermelho fixo no topo até alguém atribuir.
          </li>
          <li>
            Toda aplicação fica no <b>Registro do HQ</b> (quem, quando, o que o HQ respondeu).
          </li>
          <li>Transferência com o carro que já é da reserva e “Sem solução” não mudam o HQ.</li>
        </ul>
      ),
    },
  ];

  const [sel, setSel] = useState(topicos[0]!.id);
  const atual = topicos.find((t) => t.id === sel) ?? topicos[0]!;

  return (
    <div className="grid gap-3 lg:grid-cols-[15rem_1fr]">
      <nav
        aria-label="Tópicos"
        className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:p-0"
      >
        {topicos.map((t) => (
          <button
            key={t.id}
            onClick={() => setSel(t.id)}
            aria-current={t.id === sel ? "true" : undefined}
            className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
              t.id === sel
                ? "bg-muted font-medium text-foreground"
                : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            }`}
          >
            {t.icon}
            {t.titulo}
          </button>
        ))}
        <p className="mt-2 hidden px-3 text-xs leading-relaxed text-muted-foreground lg:block">
          Valores em vigor agora. Para mudar, use o botão{" "}
          <b className="font-medium text-foreground">Regras</b> no topo.
        </p>
      </nav>
      <Card className="p-5">
        <h3 className="mb-3 flex items-center gap-2 text-base font-semibold">
          {atual.icon}
          {atual.titulo}
        </h3>
        <div className="space-y-3 text-sm leading-relaxed text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">
          {atual.corpo}
        </div>
      </Card>
    </div>
  );
}
