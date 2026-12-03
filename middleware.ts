// Puerta de entrada de TODA la app (páginas y /api). El repo es público y la
// app vive en Vercel: sin sesión del dueño, sin MCP_TOKEN o sin CRON_SECRET
// nadie lee ni escribe nada. Las rutas sensibles vuelven a verificar la
// sesión por su cuenta (lib/auth.ts requireOwner): esto es la primera capa,
// no la única.

import { NextResponse, type NextRequest } from "next/server";
import {
  getPrincipal,
  isAgentAllowed,
  isCronAllowed,
  ownerAuthConfigured,
} from "./lib/auth";

const PUBLIC_PATHS = new Set(["/login", "/api/auth/login", "/api/auth/logout"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function jsonError(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status });
}

/** Defensa CSRF extra: un navegador que manda Origin debe ser de este mismo sitio. */
function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === req.nextUrl.host;
  } catch {
    return false;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname === "/api" || pathname.startsWith("/api/");

  // Nadie de afuera puede hacerse pasar por un principal.
  const headers = new Headers(req.headers);
  headers.delete("x-sh-principal");

  if (PUBLIC_PATHS.has(pathname)) {
    return NextResponse.next({ request: { headers } });
  }

  const principal = await getPrincipal(req.headers);

  if (!principal) {
    if (isApi) {
      return ownerAuthConfigured()
        ? jsonError(401, "No autorizado: inicia sesión en /login o manda Authorization: Bearer <MCP_TOKEN>.")
        : jsonError(503, "Autenticación no configurada: define OWNER_PASSWORD (12+ caracteres) y SESSION_SECRET (32+) en las variables de entorno.");
    }
    const login = new URL("/login", req.url);
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }

  if (principal === "agent" && !isAgentAllowed(req.method, pathname)) {
    return jsonError(
      403,
      "Los agentes solo pueden leer y crear/editar borradores. Aprobar, programar, publicar, responder y conectar cuentas lo hace Gonzalo desde la web."
    );
  }
  if (principal === "cron" && !isCronAllowed(req.method, pathname)) {
    return jsonError(403, "CRON_SECRET solo sirve para /api/queue/run.");
  }
  if (principal === "owner" && !SAFE_METHODS.has(req.method) && !sameOrigin(req)) {
    return jsonError(403, "Origen no permitido (posible CSRF).");
  }

  headers.set("x-sh-principal", principal);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
