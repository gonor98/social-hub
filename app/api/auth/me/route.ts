// GET /api/auth/me — quién soy (nombre, foto, rol, marcas) para el menú.
// Solo personas con sesión: los agentes reciben 403 en el middleware (no está
// en AGENT_RULES). Si un owner cambió el rol de esta persona, la cookie se
// renueva con el rol vigente (mismo vencimiento); si le quitó el acceso, la
// cookie se borra.

import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { ROLE_LABELS, canApprove, canEdit } from "@/lib/roles";
import {
  PSEUDO_OWNER_ID,
  SESSION_COOKIE,
  createTokenWithExp,
  getSessionClaims,
  sessionCookieOptions,
} from "@/lib/session";
import { PSEUDO_OWNER, findActiveUser } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const claims = await getSessionClaims(request.headers);
  if (!claims) return NextResponse.json({ error: "No autorizado." }, { status: 401 });

  let user = claims.userId === PSEUDO_OWNER_ID ? { ...PSEUDO_OWNER } : null;
  if (!user) {
    const sql = getSql();
    if (!sql) return NextResponse.json({ error: "Base de datos no configurada." }, { status: 503 });
    try {
      user = await findActiveUser(sql, claims.userId);
    } catch {
      return NextResponse.json({ error: "No se pudo leer tu usuario." }, { status: 503 });
    }
  }
  if (!user) {
    const res = NextResponse.json({ error: "Tu acceso ya no está activo." }, { status: 401 });
    res.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
    return res;
  }

  const res = NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl ?? null,
      role: user.role,
      roleLabel: ROLE_LABELS[user.role],
      brandIds: user.brandIds,
      canApprove: canApprove(user.role),
      canEdit: canEdit(user.role),
    },
  });
  res.headers.set("Cache-Control", "no-store");
  if (claims.role !== user.role) {
    const maxAge = claims.exp - Math.floor(Date.now() / 1000);
    if (maxAge > 0) {
      res.cookies.set(
        SESSION_COOKIE,
        await createTokenWithExp({ id: user.id, role: user.role }, claims.exp),
        sessionCookieOptions(maxAge)
      );
    }
  }
  return res;
}
