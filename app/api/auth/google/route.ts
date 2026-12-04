// GET /api/auth/google?next=/cola — "Continuar con Google".
// Genera state, nonce y PKCE (S256), los guarda en la cookie firmada del
// flujo y manda a Google. El regreso es /api/auth/google/callback.

import { NextRequest, NextResponse } from "next/server";
import { redirectToLoginError } from "@/lib/login";
import {
  OIDC_COOKIE,
  buildGoogleAuthUrl,
  createFlow,
  encodeFlow,
  flowCookieOptions,
  googleConfig,
  oidcRedirectUri,
} from "@/lib/oidc";
import { loginMethods, ownerAuthConfigured } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const cfg = googleConfig();
  const redirectUri = oidcRedirectUri("google");
  if (!cfg || !redirectUri || !loginMethods().google || !ownerAuthConfigured()) {
    return redirectToLoginError(request.url, "google_no_configurado");
  }
  const { flow, challenge } = await createFlow("google", request.nextUrl.searchParams.get("next"));
  const res = NextResponse.redirect(
    buildGoogleAuthUrl({
      clientId: cfg.clientId,
      redirectUri,
      state: flow.state,
      nonce: flow.nonce,
      codeChallenge: challenge ?? "",
    })
  );
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(OIDC_COOKIE, await encodeFlow(flow), flowCookieOptions());
  return res;
}
