// Puerta de entrada de TODA la app (páginas y /api). El repo es público y la
// app vive en Vercel: sin sesión de una persona de la lista, sin MCP_TOKEN o
// sin CRON_SECRET nadie lee ni escribe nada. Las rutas sensibles vuelven a
// verificar quién llama, con su rol y marcas vigentes (lib/users.ts):
// esto es la primera capa, no la única.
//
// Corre en Edge: solo importa lib/session.ts (sin base de datos).

import { NextResponse, type NextRequest } from "next/server";
import {
  getBearerPrincipal,
  getPrincipal,
  getSessionClaims,
  isAgentAllowed,
  isCronAllowed,
  ownerAuthConfigured,
} from "./lib/session";

/** Pantallas y rutas para entrar: abiertas sin sesión. */
const PUBLIC_PATHS = new Set([
  "/login",
  "/login/correo",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/google",
  "/api/auth/google/callback",
  "/api/auth/apple",
  "/api/auth/apple/callback",
  "/api/auth/email",
  "/api/auth/email/verify",
]);

/** Apple regresa con un POST desde appleid.apple.com (form_post): otro origen. */
const CROSS_SITE_POST_OK = new Set(["/api/auth/apple/callback"]);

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
  const safe = SAFE_METHODS.has(req.method);

  // Nadie de afuera puede hacerse pasar por un principal.
  const headers = new Headers(req.headers);
  headers.delete("x-sh-principal");

  if (PUBLIC_PATHS.has(pathname)) {
    // Los agentes y el cron NUNCA obtienen una sesión humana.
    if (isApi && (await getBearerPrincipal(req.headers))) {
      return jsonError(
        403,
        "Los agentes no inician sesión. Entrar a Social Hub lo hace una persona (Gonzalo o Nat) desde /login."
      );
    }
    if (!safe && !CROSS_SITE_POST_OK.has(pathname) && !sameOrigin(req)) {
      return jsonError(403, "Origen no permitido (posible CSRF).");
    }
    return NextResponse.next({ request: { headers } });
  }

  const principal = await getPrincipal(req.headers);

  if (!principal) {
    if (isApi) {
      return ownerAuthConfigured()
        ? jsonError(401, "No autorizado: inicia sesión en /login o manda Authorization: Bearer <MCP_TOKEN>.")
        : jsonError(
            503,
            "Autenticación no configurada: define SESSION_SECRET (32+ caracteres) y una forma de entrar (Google, enlace por correo u OWNER_PASSWORD) en las variables de entorno."
          );
    }
    const login = new URL("/login", req.url);
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }

  if (principal === "agent" && !isAgentAllowed(req.method, pathname)) {
    return jsonError(
      403,
      "Los agentes solo pueden leer y crear/editar borradores. Aprobar, programar, publicar, responder y conectar cuentas lo hace una persona (owner o aprobador) desde la web."
    );
  }
  if (principal === "cron" && !isCronAllowed(req.method, pathname)) {
    return jsonError(403, "CRON_SECRET solo sirve para /api/queue/run y /api/cron/autopilot.");
  }
  if (principal === "owner" && !safe) {
    if (!sameOrigin(req)) return jsonError(403, "Origen no permitido (posible CSRF).");
    // Primera capa: el lector solo mira. (Las rutas revisan el rol vigente en la base.)
    if (isApi) {
      const claims = await getSessionClaims(req.headers);
      if (claims?.role === "lector") {
        return jsonError(403, "Tu rol es lector: puedes ver, pero no crear ni editar.");
      }
    }
  }

  headers.set("x-sh-principal", principal);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Los archivos de la app instalable (PWA) son públicos: no llevan datos.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|apple-touch-icon.png|icons/).*)"],
};
