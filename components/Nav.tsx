"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Panel" },
  { href: "/marcas", label: "Marcas" },
  { href: "/cuentas", label: "Cuentas" },
  { href: "/compositor", label: "Compositor" },
  { href: "/biblioteca", label: "Biblioteca" },
  { href: "/cola", label: "Cola" },
  { href: "/calendario", label: "Calendario" },
  { href: "/autopiloto", label: "Autopiloto" },
  { href: "/inbox", label: "Inbox" },
  { href: "/analitica", label: "Analítica" },
  { href: "/reportes", label: "Reportes" },
  { href: "/laboratorio", label: "Laboratorio" },
  { href: "/repurposing", label: "Repurposing" },
];

export default function Nav() {
  const pathname = usePathname();
  return (
    <header className="border-b border-stone-300 bg-white/80">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="text-lg font-bold text-stone-900">
          Social Hub
        </Link>
        <span className="text-xs text-stone-500">
          Centro de mando · nada se publica sin tu aprobación
        </span>
        <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {LINKS.map((l) => {
            const active =
              l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={
                  active
                    ? "font-semibold text-stone-900 underline"
                    : "text-stone-600 hover:text-stone-900"
                }
              >
                {l.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() =>
              void fetch("/api/auth/logout", { method: "POST" }).finally(() => {
                window.location.href = "/login";
              })
            }
            className="text-stone-600 hover:text-stone-900"
          >
            Salir
          </button>
        </nav>
      </div>
    </header>
  );
}
