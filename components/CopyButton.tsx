"use client";

import { useState } from "react";

/** Botón para copiar un texto público (URLs de callback, URL del MCP, comandos). */
export default function CopyButton({ value, label = "Copiar" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          window.prompt("Copia este texto:", value);
        }
      }}
      className="shrink-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
    >
      {copied ? "Copiado" : label}
    </button>
  );
}
