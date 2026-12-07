// POST /api/users/login-link — { email }. Solo un owner con su sesión.
// Crea un enlace de entrada de un solo uso (15 min) para alguien que ya está
// en la lista de acceso, para mandárselo por fuera (WhatsApp, en persona).
// Sirve cuando el correo todavía no llega a todo el equipo. No crea cuentas
// fuera de la lista ni contraseñas, y los agentes no pueden usarlo.
// Un owner puede crearlo para cualquier persona de la lista (otro owner
// incluido) pero no para sí mismo. Queda guardado quién lo creó y cuándo
// (login_tokens.created_by; /equipo lo muestra) y el log lleva solo ids.

import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { createLoginLinkFor, MAGIC_LINK_TTL_MS } from "@/lib/magic-link";
import { appBaseUrl } from "@/lib/oidc";
import { requireRole } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const actor = await requireRole(request, ["owner"]);
  if (actor instanceof Response) return actor;
  const sql = getSql();
  const baseUrl = appBaseUrl();
  if (!sql || !baseUrl) {
    return NextResponse.json({ error: "Falta la base de datos o NEXT_PUBLIC_APP_URL." }, { status: 503 });
  }
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const link = await createLoginLinkFor(body?.email, { sql, baseUrl, actor: { id: actor.id, email: actor.email } });
  if (!link.ok) {
    if (link.reason === "self") {
      return NextResponse.json(
        { error: "No puedes crear un enlace de entrada para ti mismo. Entra con tu cuenta o pídeselo a otro owner." },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { error: "Ese correo no está en la lista de acceso (OWNER_EMAILS o ALLOWED_EMAILS) o la persona está dada de baja." },
      { status: 400 }
    );
  }
  // Solo ids (nunca correos ni el token): quién lo creó y para quién.
  console.info(
    `[social-hub] enlace de entrada creado por=${actor.id} para=${link.recipientId ?? "(sin cuenta todavía)"}`
  );
  const res = NextResponse.json({
    url: link.url,
    email: link.email,
    expires_at: link.expiresAt,
    minutes: Math.round(MAGIC_LINK_TTL_MS / 60_000),
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
