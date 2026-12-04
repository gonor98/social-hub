// POST /api/auth/login — { "password": "..." }. Respaldo con OWNER_PASSWORD
// (la forma normal de entrar es Google o el enlace por correo).
// Quien entra así queda como el primer correo de OWNER_EMAILS (rol owner) o,
// si todavía no hay usuarios ni base, como el dueño "de respaldo".
// Solo Gonzalo (o Nat) hacen este login; ningún agente.

import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { setSessionCookie } from "@/lib/login";
import { clientIp, loginLimits } from "@/lib/rate-limit";
import { checkOwnerPassword, loginMethods, ownerAuthConfigured } from "@/lib/session";
import { resolvePasswordLogin } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!ownerAuthConfigured() || !loginMethods().password) {
    return NextResponse.json(
      {
        error:
          "Entrar con contraseña no está configurado: define OWNER_PASSWORD (12+ caracteres) y SESSION_SECRET (32+) en las variables de entorno.",
      },
      { status: 503 }
    );
  }
  if (!loginLimits.passwordByIp.hit(clientIp(request.headers))) {
    return NextResponse.json(
      { error: "Demasiados intentos. Espera unos minutos y vuelve a intentar." },
      { status: 429 }
    );
  }
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  if (!(await checkOwnerPassword(body?.password))) {
    // Pequeña espera para frenar intentos por fuerza bruta.
    await new Promise((r) => setTimeout(r, 600));
    return NextResponse.json({ error: "Contraseña incorrecta." }, { status: 401 });
  }
  const user = await resolvePasswordLogin(getSql());
  const res = NextResponse.json({ ok: true });
  res.headers.set("Cache-Control", "no-store");
  return setSessionCookie(res, user);
}
