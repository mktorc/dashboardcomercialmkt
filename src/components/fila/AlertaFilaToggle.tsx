import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { VAPID_PUBLIC_KEY } from "@/lib/push-config";
import { ehIosSemApp, toKey } from "@/lib/push-navegador";

type Api = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;

// Registro próprio do service worker: a inscrição da fila não se mistura com a do Controle de
// Reservas (ligar ou desligar uma não mexe na outra).
const ESCOPO = "/fila-leads";

async function registro(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: ESCOPO });
  const sw = reg.installing ?? reg.waiting;
  if (!reg.active && sw)
    await new Promise<void>((pronto, falhou) => {
      const ver = () => {
        if (sw.state === "activated") pronto();
        else if (sw.state === "redundant") falhou(new Error("Não foi possível ligar o aviso."));
      };
      sw.addEventListener("statechange", ver);
      ver();
    });
  return reg;
}

/** Liga/desliga, neste aparelho, o aviso de lead esperando com a fila vazia. */
export function AlertaFilaToggle({ api }: { api: Api }) {
  const [ligado, setLigado] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window))
      return;
    navigator.serviceWorker
      .getRegistrations()
      .then((rs) => rs.find((r) => new URL(r.scope).pathname === ESCOPO))
      .then((r) => r?.pushManager.getSubscription())
      .then((s) => setLigado(!!s && Notification.permission === "granted"))
      .catch(() => {});
  }, []);

  const ligar = async () => {
    if (ehIosSemApp()) {
      toast.info(
        "No iPhone, instale o app primeiro: Compartilhar → Adicionar à Tela de Início. Depois ative aqui.",
      );
      return;
    }
    if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window))
      throw new Error("Este navegador não suporta notificações.");
    if ((await Notification.requestPermission()) !== "granted")
      throw new Error("Permissão de notificação negada. Libere nas configurações do aparelho.");
    const reg = await registro();
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: toKey(VAPID_PUBLIC_KEY),
      }));
    const { endpoint, keys } = sub.toJSON();
    try {
      const r = await api<{ enviado: boolean }>("alerta", {
        method: "POST",
        body: { endpoint, keys },
      });
      setLigado(true);
      if (r.enviado) toast.success("Aviso ligado. Enviamos uma notificação de teste.");
      else toast.warning("Aviso ligado, mas a notificação de teste não saiu.");
    } catch (e) {
      await sub.unsubscribe().catch(() => {});
      throw e;
    }
  };

  const desligar = async () => {
    const sub = await (await registro()).pushManager.getSubscription();
    if (sub) {
      await api("alerta", { method: "DELETE", body: { endpoint: sub.endpoint } });
      await sub.unsubscribe();
    }
    setLigado(false);
    toast.success("Aviso desligado neste aparelho.");
  };

  const alternar = async () => {
    setOcupado(true);
    try {
      await (ligado ? desligar() : ligar());
    } catch (e) {
      toast.error((e as Error).message || "Não foi possível alterar o aviso.");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={alternar}
      disabled={ocupado}
      title="Avisa neste aparelho quando chegar lead e não houver ninguém recebendo"
    >
      {ligado ? <Bell className="mr-1 size-4" /> : <BellOff className="mr-1 size-4" />}
      {ligado ? "Aviso de fila vazia ligado" : "Avisar se a fila ficar vazia"}
    </Button>
  );
}
