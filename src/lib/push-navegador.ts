// Ajudas do navegador para inscrever o aparelho em notificações.
export const toKey = (base64: string) => {
  const raw = atob(
    base64
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(base64.length / 4) * 4, "="),
  );
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** iPhone só recebe push com o app instalado na Tela de Início. */
export const ehIosSemApp = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) &&
  !window.matchMedia("(display-mode: standalone)").matches &&
  (navigator as { standalone?: boolean }).standalone !== true;
