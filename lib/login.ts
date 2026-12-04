// Cierre común de todos los logins (Google, Apple, correo y contraseña):
// deja la cookie de sesión firmada y manda a donde iba la persona.
// Solo estas rutas crean sesiones humanas; ningún agente llega aquí (el
// middleware rechaza el bearer de MCP_TOKEN/CRON_SECRET en /api/auth/*).

import { NextResponse } from "next/server";
import type { SessionUser } from "./roles";
import {
  SESSION_COOKIE,
  createUserSessionToken,
  safeNextPath,
  sessionCookieOptions,
} from "./session";
import { OIDC_COOKIE, flowCookieOptions } from "./oidc";

/** Pone la cookie de sesión de esa persona en la respuesta. */
export async function setSessionCookie(res: NextResponse, user: Pick<SessionUser, "id" | "role">) {
  res.cookies.set(SESSION_COOKIE, await createUserSessionToken({ id: user.id, role: user.role }), sessionCookieOptions());
  return res;
}

/** Redirección (303) a `next` ya con sesión, borrando la cookie del flujo OIDC. */
export async function redirectWithSession(
  requestUrl: string,
  user: Pick<SessionUser, "id" | "role">,
  next: unknown
): Promise<NextResponse> {
  const res = NextResponse.redirect(new URL(safeNextPath(next), requestUrl), 303);
  res.headers.set("Cache-Control", "no-store");
  clearFlowCookie(res);
  return setSessionCookie(res, user);
}

/** Regresa a /login con un código de error que la página traduce (nunca texto libre). */
export function redirectToLoginError(requestUrl: string, code: string): NextResponse {
  const url = new URL("/login", requestUrl);
  url.searchParams.set("error", /^[a-z_]{1,40}$/.test(code) ? code : "error");
  const res = NextResponse.redirect(url, 303);
  res.headers.set("Cache-Control", "no-store");
  clearFlowCookie(res);
  return res;
}

export function clearFlowCookie(res: NextResponse): NextResponse {
  res.cookies.set(OIDC_COOKIE, "", flowCookieOptions(0));
  return res;
}
