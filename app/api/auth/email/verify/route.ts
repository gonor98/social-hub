// POST /api/auth/email/verify — { "token": "...", "next": "/cola" }.
// Gasta el enlace (una sola vez, 15 min) y deja la cookie de sesión.
// Lo llama el botón "Entrar" de /login/correo, nunca el simple hecho de
// abrir el correo.

import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { setSessionCookie } from "@/lib/login";
import { MAGIC_LINK_INVALID_MESSAGE, consumeMagicLink } from "@/lib/magic-link";
import { clientIp, loginLimits } from "@/lib/rate-limit";
import { ownerAuthConfigured, safeNextPath } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const sql = getSql();
  if (!sql || !ownerAuthConfigured()) {
    return NextResponse.json({ error: "El acceso no está configurado." }, { status: 503 });
  }
  if (!loginLimits.verifyByIp.hit(clientIp(request.headers))) {
    return NextResponse.json(
      { error: "Demasiados intentos. Espera unos minutos y vuelve a intentar." },
      { status: 429 }
    );
  }
  const body = (await request.json().catch(() => null)) as { token?: unknown; next?: unknown } | null;
  let user = null;
  try {
    user = await consumeMagicLink(body?.token, { sql });
  } catch {
    console.error("[social-hub] No se pudo validar el enlace de acceso.");
  }
  if (!user) {
    return NextResponse.json({ error: MAGIC_LINK_INVALID_MESSAGE }, { status: 400 });
  }
  const res = NextResponse.json({ ok: true, next: safeNextPath(body?.next) });
  res.headers.set("Cache-Control", "no-store");
  return setSessionCookie(res, user);
}
