// GET /api/auth/apple?next=/cola — "Continuar con Apple".
// Solo se enciende con APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID y
// APPLE_PRIVATE_KEY. Ojo: Apple exige el Apple Developer Program
// (US$99/año), que rompe la regla de $0: lo decide Gonzalo (docs/SETUP.md).

import { NextRequest, NextResponse } from "next/server";
import { redirectToLoginError } from "@/lib/login";
import {
  OIDC_COOKIE,
  appleConfig,
  buildAppleAuthUrl,
  createFlow,
  encodeFlow,
  flowCookieOptions,
  oidcRedirectUri,
} from "@/lib/oidc";
import { loginMethods, ownerAuthConfigured } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const cfg = appleConfig();
  const redirectUri = oidcRedirectUri("apple");
  if (!cfg || !redirectUri || !loginMethods().apple || !ownerAuthConfigured()) {
    return redirectToLoginError(request.url, "apple_no_configurado");
  }
  const { flow } = await createFlow("apple", request.nextUrl.searchParams.get("next"));
  const res = NextResponse.redirect(
    buildAppleAuthUrl({ clientId: cfg.clientId, redirectUri, state: flow.state, nonce: flow.nonce })
  );
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(OIDC_COOKIE, await encodeFlow(flow), flowCookieOptions());
  return res;
}
