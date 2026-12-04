"use client";

// Quién tiene la sesión (foto o inicial, nombre y rol), enlace a /equipo
// para owners y "Salir". Al cargar, /api/auth/me renueva la cookie si un
// owner cambió el rol; si a la persona le quitaron el acceso, la manda a /login.

import Link from "next/link";
import { useEffect, useState } from "react";

interface Me {
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  roleLabel: string;
}

export default function UserMenu() {
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) {
          window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
          return;
        }
        const data = (await res.json().catch(() => null)) as { user?: Me } | null;
        if (alive && data?.user) setMe(data.user);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  function logout() {
    void fetch("/api/auth/logout", { method: "POST" }).finally(() => {
      window.location.href = "/login";
    });
  }

  const initial = (me?.name || me?.email || "?").trim().charAt(0).toUpperCase();

  return (
    <span className="flex items-center gap-3">
      {me && (
        <span className="flex items-center gap-2" title={me.email || me.name}>
          {me.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={me.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-full border border-stone-200 object-cover"
            />
          ) : (
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-900 text-xs font-semibold text-brand-50">
              {initial}
            </span>
          )}
          <span className="max-w-[10rem] truncate text-stone-800">{me.name}</span>
          <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
            {me.roleLabel}
          </span>
        </span>
      )}
      {me?.role === "owner" && (
        <Link href="/equipo" className="text-stone-600 hover:text-stone-900">
          Equipo
        </Link>
      )}
      <button type="button" onClick={logout} className="text-stone-600 hover:text-stone-900">
        Salir
      </button>
    </span>
  );
}
