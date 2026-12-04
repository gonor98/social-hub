// /api/auth/apple/callback — regreso de Apple (response_mode=form_post).
//
// Apple regresa con un POST desde appleid.apple.com. En ese POST el navegador
// NO manda la cookie del flujo (SameSite=Lax), así que el POST solo guarda lo
// recibido (code, state y el nombre que Apple manda la primera vez) en una
// cookie firmada de 2 minutos y redirige (303) a GET en esta misma ruta. El
// GET sí trae la cookie del flujo: ahí se compara state, se cambia el code
// por el id_token y se verifica igual que con Google. El code nunca viaja en
// la URL ni se imprime.

import { NextRequest, NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { redirectToLoginError, redirectWithSession } from "@/lib/login";
import {
  OIDC_COOKIE,
  OidcError,
  appleConfig,
  appleNameFromUserField,
  checkCallback,
  decodeFlow,
  exchangeAppleCode,
  oidcRedirectUri,
  verifyIdToken,
} from "@/lib/oidc";
import { base64url, base64urlDecode, signValue, verifySignedValue } from "@/lib/session";
import { upsertUserOnLogin } from "@/lib/users";

export const dynamic = "force-dynamic";

const CALLBACK_COOKIE = "sh_apple_cb";
const CALLBACK_PATH = "/api/auth/apple/callback";
const CALLBACK_TTL_SECONDS = 120;

interface AppleCallbackData {
  code: string | null;
  state: string | null;
  error: string | null;
  name: string;
  exp: number;
}

function field(form: FormData, key: string, max = 4096): string | null {
  const v = form.get(key);
  return typeof v === "string" && v.length > 0 && v.length <= max ? v : null;
}

function callbackCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: CALLBACK_PATH,
    maxAge,
  };
}

async function readCallbackCookie(value: string | undefined): Promise<AppleCallbackData | null> {
  const payload = await verifySignedValue("apple_cb", value);
  const raw = payload ? base64urlDecode(payload) : null;
  if (!raw) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(raw)) as AppleCallbackData;
    if (typeof data.exp !== "number" || data.exp <= Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  if (!appleConfig()) return redirectToLoginError(request.url, "apple_no_configurado");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return redirectToLoginError(request.url, "estado_invalido");
  }
  const data: AppleCallbackData = {
    code: field(form, "code"),
    state: field(form, "state", 200),
    error: field(form, "error", 200),
    name: appleNameFromUserField(form.get("user")),
    exp: Math.floor(Date.now() / 1000) + CALLBACK_TTL_SECONDS,
  };
  const res = NextResponse.redirect(new URL(CALLBACK_PATH, request.url), 303);
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(
    CALLBACK_COOKIE,
    await signValue("apple_cb", base64url(new TextEncoder().encode(JSON.stringify(data)))),
    callbackCookieOptions(CALLBACK_TTL_SECONDS)
  );
  return res;
}

export async function GET(request: NextRequest) {
  const cfg = appleConfig();
  const redirectUri = oidcRedirectUri("apple");
  let res: NextResponse;
  if (!cfg || !redirectUri) {
    res = redirectToLoginError(request.url, "apple_no_configurado");
  } else {
    try {
      const data = await readCallbackCookie(request.cookies.get(CALLBACK_COOKIE)?.value);
      const flow = await decodeFlow(request.cookies.get(OIDC_COOKIE)?.value);
      if (!data) throw new OidcError("estado_invalido");
      const code = await checkCallback("apple", flow, data);
      const sql = getSql();
      if (!sql) throw new OidcError("bd");
      const idToken = await exchangeAppleCode(code, cfg, redirectUri);
      const identity = await verifyIdToken(idToken, {
        provider: "apple",
        clientId: cfg.clientId,
        nonce: flow!.nonce,
      });
      const user = await upsertUserOnLogin(sql, {
        email: identity.email,
        name: data.name || identity.name,
      });
      if (!user) throw new OidcError("sin_acceso");
      res = await redirectWithSession(request.url, user, flow!.next);
    } catch (e) {
      if (!(e instanceof OidcError)) {
        console.error(`[social-hub] Falló el login con Apple (${e instanceof Error ? e.name : "error"}).`);
      }
      res = redirectToLoginError(request.url, e instanceof OidcError ? e.code : "error");
    }
  }
  res.cookies.set(CALLBACK_COOKIE, "", callbackCookieOptions(0));
  return res;
}
