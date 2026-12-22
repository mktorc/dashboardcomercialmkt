import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db, ok } from "./dados";
import { Erro } from "./Funil";

type Msg = {
  ticket_id: string;
  vendedor: string | null;
  em: string;
  de_nos: boolean;
  texto: string | null;
  tipo: string | null;
  midia_url: string | null;
};

const dia = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Histórico do WhatsApp do contato (atendimentos já finalizados no ClickMassa). Só leitura. */
export function Conversa({ telefone, alto }: { telefone: string | null; alto?: boolean }) {
  const q = useQuery({
    queryKey: ["crm", "conversa", telefone],
    enabled: !!telefone,
    queryFn: async () => {
      const l = ok(await db.rpc("crm_v2_conversa_tel", { p_telefone: telefone })) as Msg[];
      return l.sort((a, b) => a.em.localeCompare(b.em));
    },
  });
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => fim.current?.scrollIntoView({ block: "end" }), [q.data]);

  const whats = telefone && (
    <Button asChild size="sm" variant="outline">
      <a href={`https://wa.me/${telefone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">
        <MessageCircle className="mr-1 size-4" /> Responder no WhatsApp
      </a>
    </Button>
  );

  if (!telefone)
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        Sem telefone para buscar a conversa.
      </p>
    );
  if (q.isLoading) return <Skeleton className="h-96 w-full" />;
  if (q.error) return <Erro e={q.error} />;
  if (!q.data?.length)
    return (
      <div className="space-y-3 py-6 text-center text-sm text-muted-foreground">
        <p>Nenhuma conversa finalizada com este telefone.</p>
        {whats}
      </div>
    );

  let ultimoDia = "";
  let ultimoTicket = "";
  return (
    <div className="space-y-2">
      {!alto && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {q.data.length} mensagens de atendimentos finalizados. A conversa em andamento aparece
            quando o atendimento é encerrado no ClickMassa.
          </span>
          {whats}
        </div>
      )}
      <div
        className={`space-y-1.5 overflow-y-auto rounded-md border bg-[#efeae2] p-3 ${alto ? "h-[calc(100vh-210px)]" : "max-h-[60vh]"}`}
      >
        {q.data.map((m, i) => {
          const d = dia(m.em);
          const novoDia = d !== ultimoDia;
          const novoTicket = m.ticket_id !== ultimoTicket;
          ultimoDia = d;
          ultimoTicket = m.ticket_id;
          return (
            <div key={i}>
              {novoDia && (
                <div className="my-3 text-center text-xs font-medium text-muted-foreground">
                  {d}
                </div>
              )}
              {novoTicket && m.vendedor && (
                <div className="my-2 text-center text-xs text-muted-foreground">
                  Atendimento com {m.vendedor}
                </div>
              )}
              <div className={`flex ${m.de_nos ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[80%] rounded-lg px-3 py-2 text-sm shadow-sm ${
                    m.de_nos ? "bg-[#d9fdd3]" : "bg-white"
                  }`}
                >
                  <Midia m={m} />
                  {m.texto && <div className="whitespace-pre-wrap break-words">{m.texto}</div>}
                  <div className="mt-1 text-right text-[11px] tabular-nums text-muted-foreground">
                    {hora(m.em)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={fim} />
      </div>
    </div>
  );
}

function Midia({ m }: { m: Msg }) {
  if (!m.midia_url) return null;
  if (m.tipo === "image")
    return (
      <a href={m.midia_url} target="_blank" rel="noreferrer">
        <img
          src={m.midia_url}
          alt="Imagem enviada na conversa"
          className="mb-1 max-h-60 rounded"
          loading="lazy"
        />
      </a>
    );
  return (
    <a
      href={m.midia_url}
      target="_blank"
      rel="noreferrer"
      className="mb-1 inline-flex items-center gap-1 text-primary hover:underline"
    >
      <FileText className="size-4" /> Abrir {m.tipo === "audio" ? "áudio" : "arquivo"}
    </a>
  );
}
