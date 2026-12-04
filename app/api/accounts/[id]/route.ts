// GET /api/accounts/[id] — una cuenta (sin tokens).
// PATCH /api/accounts/[id] — refresca el token de la cuenta y guarda el
//   nuevo par cifrado. Meta no usa refresh token: se re-intercambia el
//   token de larga duración vigente (ver lib/connectors/meta.ts).
//   Solo owner o aprobador con acceso a la marca de la cuenta.
// Quien no ve la marca de la cuenta recibe 404.

import { NextRequest, NextResponse } from "next/server";
import { APPROVER_ROLES, brandAllowed, callerCanSeeBrand, requireCaller, requireRole } from "@/lib/auth";
import { decryptToken, encryptToken } from "@/lib/crypto";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { refreshLongLivedToken } from "@/lib/connectors/meta";
import { getProvider, isSupportedProvider } from "@/lib/connectors/index";

interface AccountRow {
  id: string;
  brand_id: string;
  platform: string;
  encrypted_access_token: string | null;
  encrypted_refresh_token: string | null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const caller = await requireCaller(request);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const rows = (await sql`SELECT id, brand_id, platform, display_name, handle, external_id, status, scopes, connected_at, token_expires_at FROM social_accounts WHERE id = ${params.id}`) as Record<
    string,
    unknown
  >[];
  if (rows.length === 0 || !callerCanSeeBrand(caller, String(rows[0].brand_id))) {
    return NextResponse.json(
      { error: "Cuenta no encontrada." },
      { status: 404 }
    );
  }
  return NextResponse.json({ account: rows[0] });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const user = await requireRole(request, APPROVER_ROLES);
  if (user instanceof Response) return user;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const rows = (await sql`SELECT id, brand_id, platform, encrypted_access_token, encrypted_refresh_token FROM social_accounts WHERE id = ${params.id}`) as AccountRow[];
  const account = rows[0];
  if (!account || !brandAllowed(user, String(account.brand_id))) {
    return NextResponse.json(
      { error: "Cuenta no encontrada." },
      { status: 404 }
    );
  }
  if (!isSupportedProvider(account.platform)) {
    return NextResponse.json(
      { error: `Plataforma no soportada: ${account.platform}` },
      { status: 400 }
    );
  }
  if (!account.encrypted_access_token) {
    return NextResponse.json(
      { error: "La cuenta está desconectada. Vuelve a conectarla desde /cuentas." },
      { status: 409 }
    );
  }

  try {
    const provider = getProvider(account.platform);
    let accessToken: string;
    let refreshToken: string | null = null;
    let expiresInSeconds: number | undefined;

    if (
      (account.platform === "instagram" || account.platform === "facebook") &&
      !account.encrypted_refresh_token
    ) {
      // Meta: re-intercambio del token de larga duración vigente.
      const refreshed = await refreshLongLivedToken(
        decryptToken(account.encrypted_access_token)
      );
      accessToken = refreshed.accessToken;
      expiresInSeconds = refreshed.expiresInSeconds;
    } else if (account.encrypted_refresh_token) {
      const refreshed = await provider.refreshToken(
        decryptToken(account.encrypted_refresh_token)
      );
      accessToken = refreshed.accessToken;
      // Si el proveedor no devuelve refresh token nuevo, se conserva el anterior.
      refreshToken = refreshed.refreshToken ?? null;
      expiresInSeconds = refreshed.expiresInSeconds;
    } else {
      return NextResponse.json(
        { error: "Esta cuenta no tiene refresh token. Reconéctala desde /cuentas." },
        { status: 409 }
      );
    }

    const expiresAt = expiresInSeconds
      ? new Date(Date.now() + expiresInSeconds * 1000).toISOString()
      : null;
    const updated = (await sql`UPDATE social_accounts SET
      encrypted_access_token = ${encryptToken(accessToken)},
      encrypted_refresh_token = ${refreshToken ? encryptToken(refreshToken) : account.encrypted_refresh_token},
      token_expires_at = ${expiresAt},
      status = 'connected'
      WHERE id = ${params.id}
      RETURNING id, brand_id, platform, display_name, handle, external_id, status, scopes, connected_at, token_expires_at`) as Record<string, unknown>[];
    return NextResponse.json({ account: updated[0] });
  } catch (e) {
    await sql`UPDATE social_accounts SET status = 'expired' WHERE id = ${params.id}`;
    return NextResponse.json(
      {
        error:
          e instanceof Error
            ? e.message
            : "No se pudo refrescar el token. Reconecta la cuenta.",
      },
      { status: 502 }
    );
  }
}
