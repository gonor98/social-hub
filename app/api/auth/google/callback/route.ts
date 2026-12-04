// GET /api/auth/google/callback — regreso de Google.
// Compara state con la cookie del flujo, cambia el code por el id_token (con
// el code_verifier PKCE), verifica el id_token con las llaves públicas de
// Google (firma, emisor, audiencia, vigencia, nonce, email_verified) y solo
// deja entrar si el correo está en la lista blanca. El token de Google no se
// guarda ni se imprime.

import { NextRequest } from "next/server";
import { getSql } from "@/lib/db";
import { redirectToLoginError, redirectWithSession } from "@/lib/login";
import {
  OIDC_COOKIE,
  OidcError,
  checkCallback,
  decodeFlow,
  exchangeGoogleCode,
  googleConfig,
  oidcRedirectUri,
  verifyIdToken,
} from "@/lib/oidc";
import { upsertUserOnLogin } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const cfg = googleConfig();
  const redirectUri = oidcRedirectUri("google");
  if (!cfg || !redirectUri) return redirectToLoginError(request.url, "google_no_configurado");
  const params = request.nextUrl.searchParams;
  try {
    const flow = await decodeFlow(request.cookies.get(OIDC_COOKIE)?.value);
    const code = await checkCallback("google", flow, {
      state: params.get("state"),
      code: params.get("code"),
      error: params.get("error"),
    });
    if (!flow?.verifier) throw new OidcError("estado_invalido");
    const sql = getSql();
    if (!sql) throw new OidcError("bd");
    const idToken = await exchangeGoogleCode(code, flow.verifier, cfg, redirectUri);
    const identity = await verifyIdToken(idToken, {
      provider: "google",
      clientId: cfg.clientId,
      nonce: flow.nonce,
    });
    const user = await upsertUserOnLogin(sql, {
      email: identity.email,
      name: identity.name,
      avatarUrl: identity.avatarUrl,
    });
    if (!user) throw new OidcError("sin_acceso");
    return redirectWithSession(request.url, user, flow.next);
  } catch (e) {
    if (!(e instanceof OidcError)) {
      console.error(`[social-hub] Falló el login con Google (${e instanceof Error ? e.name : "error"}).`);
    }
    return redirectToLoginError(request.url, e instanceof OidcError ? e.code : "error");
  }
}
