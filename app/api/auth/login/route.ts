// POST /api/auth/login — { "password": "..." }. Si coincide con
// OWNER_PASSWORD, deja la cookie de sesión firmada (httpOnly, 12 h).
// Solo Gonzalo (o Nat, si él le da la contraseña) hace este login.

import { NextResponse } from "next/server";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  checkOwnerPassword,
  createSessionToken,
  ownerAuthConfigured,
} from "@/lib/auth";

export async function POST(request: Request) {
  if (!ownerAuthConfigured()) {
    return NextResponse.json(
      {
        error:
          "Login no configurado: define OWNER_PASSWORD (12+ caracteres) y SESSION_SECRET (32+) en las variables de entorno.",
      },
      { status: 503 }
    );
  }
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  if (!(await checkOwnerPassword(body?.password))) {
    // Pequeña espera para frenar intentos por fuerza bruta.
    await new Promise((r) => setTimeout(r, 600));
    return NextResponse.json({ error: "Contraseña incorrecta." }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return res;
}
