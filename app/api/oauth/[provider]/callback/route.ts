// GET /api/oauth/[provider]/callback
// Valida el state contra la cookie, intercambia el código por tokens, lee
// la cuenta en la plataforma y guarda los tokens CIFRADOS en
// social_accounts. Nunca guarda ni registra tokens en claro.
// Redirige a /cuentas con el resultado. Exige la sesión de una persona owner
// o aprobador con acceso a la marca además del state: así nadie más puede
// colgar una cuenta suya de una marca.

import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { APPROVER_ROLES, brandAllowed, requireRole } from "@/lib/auth";
import { encryptToken } from "@/lib/crypto";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import {
  getProvider,
  isSupportedProvider,
  redirectUriFor,
} from "@/lib/connectors/index";

interface OAuthState {
  state: string;
  brandId: string;
  provider: string;
  codeVerifier: string | null;
}

function redirectWithError(
  request: NextRequest,
  brandId: string | null,
  message: string
): NextResponse {
  const url = new URL("/cuentas", request.url);
  if (brandId) url.searchParams.set("brand", brandId);
  url.searchParams.set("error", message);
  const res = NextResponse.redirect(url);
  res.cookies.delete("social_hub_oauth");
  return res;
}

export async function GET(
  request: NextRequest,
  { params }: { params: { provider: string } }
) {
  const user = await requireRole(request, APPROVER_ROLES);
  if (user instanceof Response) return user;
  const provider = params.provider;
  const search = request.nextUrl.searchParams;

  if (!isSupportedProvider(provider)) {
    return NextResponse.json(
      { error: `Proveedor no soportado: ${provider}` },
      { status: 400 }
    );
  }

  const rawState = cookies().get("social_hub_oauth")?.value;
  let saved: OAuthState | null = null;
  try {
    saved = rawState ? (JSON.parse(rawState) as OAuthState) : null;
  } catch {
    saved = null;
  }
  if (!saved || saved.provider !== provider) {
    return redirectWithError(
      request,
      null,
      "Sesión OAuth expirada o inválida. Vuelve a iniciar la conexión desde /cuentas."
    );
  }
  if (!brandAllowed(user, saved.brandId)) {
    return redirectWithError(request, null, "No tienes acceso a esta marca.");
  }
  if (search.get("state") !== saved.state) {
    return redirectWithError(
      request,
      saved.brandId,
      "El state OAuth no coincide (posible CSRF). Vuelve a intentarlo."
    );
  }
  const oauthError = search.get("error");
  if (oauthError) {
    return redirectWithError(
      request,
      saved.brandId,
      `El proveedor rechazó la autorización: ${oauthError} ${search.get("error_description") ?? ""}`.trim()
    );
  }
  const code = search.get("code");
  if (!code) {
    return redirectWithError(
      request,
      saved.brandId,
      "El proveedor no devolvió un código de autorización."
    );
  }

  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  try {
    const prov = getProvider(provider);
    const tokens = await prov.exchangeCode(
      code,
      redirectUriFor(provider),
      saved.codeVerifier ?? undefined
    );
    const info = await prov.getAccountInfo(tokens.accessToken);

    const expiresAt = tokens.expiresInSeconds
      ? new Date(Date.now() + tokens.expiresInSeconds * 1000).toISOString()
      : null;

    await sql`INSERT INTO social_accounts
      (id, brand_id, platform, display_name, handle, external_id, status, scopes, encrypted_access_token, encrypted_refresh_token, token_expires_at, connected_at)
      VALUES (${randomUUID()}, ${saved.brandId}, ${provider}, ${info.displayName}, ${info.handle}, ${info.externalId}, 'connected', ${JSON.stringify(info.scopes)}::jsonb, ${encryptToken(tokens.accessToken)}, ${tokens.refreshToken ? encryptToken(tokens.refreshToken) : null}, ${expiresAt}, now())
      ON CONFLICT (brand_id, platform, handle) DO UPDATE SET
        display_name = EXCLUDED.display_name,
        external_id = EXCLUDED.external_id,
        status = 'connected',
        scopes = EXCLUDED.scopes,
        encrypted_access_token = EXCLUDED.encrypted_access_token,
        encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
        token_expires_at = EXCLUDED.token_expires_at,
        connected_at = now()`;

    const url = new URL("/cuentas", request.url);
    url.searchParams.set("brand", saved.brandId);
    url.searchParams.set("connected", provider);
    const res = NextResponse.redirect(url);
    res.cookies.delete("social_hub_oauth");
    return res;
  } catch (e) {
    return redirectWithError(
      request,
      saved.brandId,
      e instanceof Error ? e.message : "Error desconocido al conectar la cuenta."
    );
  }
}
