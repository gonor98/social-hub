"use client";

// Registra el service worker (solo cascarón estático + página sin conexión)
// y muestra "Instalar app" cuando el navegador ofrece instalarla
// (Chrome/Edge/Android). En iPhone/iPad no existe ese aviso: se instala con
// Compartir > Agregar a pantalla de inicio (ver /configuracion).

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function PwaInstall() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Sin service worker la app sigue funcionando; solo no habrá página offline.
      });
    }

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!prompt) return null;

  return (
    <button
      type="button"
      onClick={async () => {
        await prompt.prompt();
        await prompt.userChoice.catch(() => undefined);
        setPrompt(null);
      }}
      className="fixed bottom-4 right-4 z-50 rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-stone-50 shadow-lg hover:bg-stone-700"
    >
      Instalar app
    </button>
  );
}
