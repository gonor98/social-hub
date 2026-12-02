const LABELS: Record<string, string> = {
  draft: "Borrador",
  scheduled: "Programado",
  publishing: "Publicando",
  published: "Publicado",
  failed: "Fallido",
  connected: "Conectada",
  expired: "Token vencido",
  disconnected: "Desconectada",
  error: "Error",
  ready: "Listo",
  done: "Hecho",
};

const COLORS: Record<string, string> = {
  draft: "bg-stone-200 text-stone-800",
  scheduled: "bg-amber-100 text-amber-900",
  publishing: "bg-sky-100 text-sky-900",
  published: "bg-emerald-100 text-emerald-900",
  failed: "bg-red-100 text-red-900",
  connected: "bg-emerald-100 text-emerald-900",
  expired: "bg-amber-100 text-amber-900",
  disconnected: "bg-stone-200 text-stone-800",
  error: "bg-red-100 text-red-900",
  ready: "bg-sky-100 text-sky-900",
  done: "bg-emerald-100 text-emerald-900",
};

export default function StatusBadge({ status }: { status: string }) {
  const color = COLORS[status] ?? "bg-stone-200 text-stone-800";
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${color}`}
    >
      {LABELS[status] ?? status}
    </span>
  );
}
