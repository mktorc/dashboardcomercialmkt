// Aba "Como funciona": explica, em linguagem de operação, como o painel decide cada ação.
// Os números vêm das regras em vigor (fleet_settings) e das constantes do motor: o texto nunca
// fica desatualizado quando alguém muda uma regra.
import type { ReactNode } from "react";
import {
  ArrowLeftRight,
  ArrowUpCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  PhoneCall,
  Repeat,
  Scale,
  Truck,
  UserCheck,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { TRANSFER_HOURS, TURNAROUND_HOURS } from "@/lib/frota";
import { CATEGORY_RANK, type FrotaRegras } from "@/lib/frota-config";
import { COST, LATE_H } from "@/lib/frota-otimizador";

function Secao({
  title,
  icon,
  children,
  open = false,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details open={open} className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
        {icon}
        {title}
      </summary>
      <div className="max-w-[72ch] space-y-2 px-4 pb-4 pl-10 text-sm leading-relaxed text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">
        {children}
      </div>
    </details>
  );
}

const usd = (n: number) => `US$ ${Math.round(n).toLocaleString("pt-BR")}`;

export function ComoFunciona({
  regras,
  diarias,
  horizonDays,
}: {
  regras: FrotaRegras;
  diarias: Map<string, number>;
  horizonDays: number;
}) {
  const bloqueadas = regras.categoriasSemUpgrade.length
    ? regras.categoriasSemUpgrade.join(", ")
    : "nenhuma";
  const temDiaria = diarias.size > 0;

  return (
    <div className="space-y-2">
      <Card className="p-4 text-sm leading-relaxed">
        <p className="max-w-[72ch]">
          O painel olha <b>todas as reservas dos próximos {horizonDays} dias de uma vez</b> e monta
          a escala de menor custo para a frota inteira. Por isso uma sugestão pode mexer em uma
          reserva que estava ok: às vezes trocar o carro de uma libera o carro certo para outra. Os
          números abaixo são os que estão valendo agora; para mudar, use o botão <b>Regras</b> no
          topo.
        </p>
      </Card>

      <div className="columns-1 gap-2 lg:columns-2 [&>details]:mb-2 [&>details]:break-inside-avoid">
        <Secao
          title="Ordem de preferência"
          icon={<Scale className="size-4 text-foreground" />}
          open
        >
          <p>Para cada reserva, o sistema tenta, nesta ordem:</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>Manter</b> o carro que já está no HQ, se ele chega a tempo.
            </li>
            <li>
              <b>Trocar ou atribuir</b> um carro da mesma categoria que já está na cidade.
            </li>
            <li>
              <b>Upgrade grátis</b> para a categoria logo acima, se todas as regras do upgrade
              valerem (veja abaixo).
            </li>
            <li>
              <b>Transferir</b> um carro da outra cidade (Orlando ↔ Miami).
            </li>
            <li>
              <b>Sem solução</b>: nenhum arranjo atende; ligar para o cliente e renegociar.
            </li>
          </ol>
          <p>
            Por trás, cada escolha tem um peso: transferência {COST.transfer}, upgrade{" "}
            {COST.upgrade} (mais o que ele deixa de faturar), trocar o carro do HQ {COST.change},
            deixar sem carro {COST.unassigned.toLocaleString("pt-BR")}. O plano escolhido é o de
            menor soma.
          </p>
        </Secao>

        <Secao
          title="O que cada cor quer dizer"
          icon={<CheckCircle2 className="size-4 text-foreground" />}
        >
          <ul className="space-y-1.5">
            <li className="flex gap-2">
              <Truck className="mt-0.5 size-4 shrink-0 text-sky-400" />
              <span>
                <b>Transferir</b> (azul): levar o carro de uma cidade para a outra antes da
                retirada.
              </span>
            </li>
            <li className="flex gap-2">
              <Repeat className="mt-0.5 size-4 shrink-0 text-emerald-400" />
              <span>
                <b>Trocar carro</b> (verde): a reserva já tem carro e ele é substituído por outro
                que já está na cidade.
              </span>
            </li>
            <li className="flex gap-2">
              <UserCheck className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <span>
                <b>Atribuir carro</b> (âmbar): a reserva está sem carro; colocar um que já está na
                cidade.
              </span>
            </li>
            <li className="flex gap-2">
              <ArrowUpCircle className="mt-0.5 size-4 shrink-0 text-violet-400" />
              <span>
                <b>Dar upgrade</b> (roxo): entregar um carro da categoria de cima pelo preço da
                reservada.
              </span>
            </li>
            <li className="flex gap-2">
              <PhoneCall className="mt-0.5 size-4 shrink-0 text-red-400" />
              <span>
                <b>Sem solução</b> (vermelho): nenhum carro consegue atender; falar com o cliente.
              </span>
            </li>
          </ul>
        </Secao>

        <Secao
          title="Quando o upgrade é sugerido"
          icon={<ArrowUpCircle className="size-4 text-violet-400" />}
          open
        >
          <p>
            O upgrade só aparece se <b>todas</b> as condições valerem. Se uma falhar, o cartão diz
            qual foi em “Upgrade não sugerido”.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Só para a <b>categoria imediatamente acima</b> (nunca dois níveis). A ordem é:{" "}
              {CATEGORY_RANK.map((c) => c.label).join(" → ")}. Van 12 Seats fica fora.
            </li>
            <li>
              A categoria de destino não pode ser uma das bloqueadas: <b>{bloqueadas}</b>.
            </li>
            <li>
              A reserva precisa ter <b>menos de {regras.maxDiariasUpgrade} diárias</b>.
            </li>
            <li>
              Precisa haver <b>pelo menos {regras.minLivresUpgrade} carros livres</b> da categoria
              de destino <b>na cidade da retirada</b>, durante toda a reserva.
            </li>
            <li>
              Não pode haver um carro da categoria certa chegando{" "}
              <b>na volta de uma transferência</b> (veja abaixo).
            </li>
            <li>
              <b>Preço:</b> o sistema calcula quanto o upgrade deixa de faturar (diferença da diária
              média × diárias). Quanto mais perto do custo de uma transferência (
              {usd(regras.custoTransferenciaUsd)}), mais ele prefere transferir.{" "}
              {temDiaria
                ? "Diária média: reservas confirmadas com retirada nos últimos 30 dias."
                : "Hoje sem diárias carregadas: o preço não está pesando."}
            </li>
          </ul>
        </Secao>

        <Secao
          title="Aproveitar a volta da transferência"
          icon={<ArrowLeftRight className="size-4 text-sky-400" />}
        >
          <p>
            Se um carro vai sair de uma cidade para a outra e, até <b>{regras.janelaVoltaHoras}h</b>{" "}
            depois da chegada dele, a cidade de origem precisa de um carro que está na outra, o
            sistema <b>não dá upgrade</b>: o motorista leva um e traz o outro na volta.
          </p>
          <p>
            Os dois cartões ficam marcados como <b>Ida (com volta)</b> e <b>Volta</b>, e a mensagem
            de WhatsApp da ida já diz o que trazer. Se tirar o upgrade deixasse alguma reserva sem
            carro, o sistema mantém o upgrade.
          </p>
        </Secao>

        <Secao
          title="Tempos que o sistema respeita"
          icon={<Clock className="size-4 text-foreground" />}
        >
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
              Reserva sem carro com retirada até <b>{LATE_H}h atrás</b> ainda entra na fila
              (retirada atrasada).
            </li>
            <li>Horários sempre de Orlando.</li>
          </ul>
        </Secao>

        <Secao
          title="O que o Feito faz no HQ"
          icon={<CheckCircle2 className="size-4 text-emerald-400" />}
        >
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>Trocar, atribuir ou transferir com carro novo:</b> “Aplicar no HQ” coloca o carro
              na reserva (substitui o anterior). “Já fiz no HQ” só marca como feito.
            </li>
            <li>
              <b>Upgrade:</b> primeiro registra o <b>upgrade grátis</b> no HQ (mantém categoria e
              preço contratados), depois coloca o carro. Se o HQ não aceitar a categoria, nada muda.
            </li>
            <li>
              Se o upgrade entrar mas o carro não, a reserva fica <b>sem carro no HQ</b> e aparece
              um alerta vermelho fixo no topo até alguém atribuir.
            </li>
            <li>
              Toda aplicação fica no <b>Registro do HQ</b> (quem, quando, o que o HQ respondeu),
              abaixo do placar da semana.
            </li>
            <li>
              Transferência com o carro que já é da reserva e “Sem solução” não mudam nada no HQ.
            </li>
          </ul>
        </Secao>
      </div>
    </div>
  );
}
