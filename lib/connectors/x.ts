// Conector X (Twitter) — OAuth 2.0 Authorization Code con PKCE + API v2.
// Límites reales, documentados:
// - Tier gratuito (Free) de la API de X: 1.500 publicaciones/mes por app y
//   100 lecturas/mes, con un solo entorno de app. Si se supera, la API
//   devuelve 429 y el post queda en failed para reintentarlo al mes
//   siguiente. Los planes Basic/Pro son de pago y no están en v1.
// - PKCE es obligatorio en el flujo OAuth 2.0 de X. El code_verifier se
//   genera al crear la URL de autorización y se guarda en la cookie de state
//   (ver app/api/oauth/[provider]/route.ts); se envía al intercambiar el
//   código. Sin él, el intercambio falla.
// - Publicación en v1: solo texto (POST /2/tweets, máx. 280 caracteres para
//   cuentas gratuitas). La subida de medios usa la API v1.1 (chunked upload)
//   y no está implementada en v1: un post con medios en X devuelve error
//   claro en lugar de publicar a medias.
// - El scope offline.access devuelve un refresh token para renovar el
//   access token (dura ~2 h). Cada refresh puede rotar el refresh token:
//   hay que guardar el nuevo par.

import { createHash, randomBytes } from "crypto";
import { getEnv, requireEnv } from "../env";
import type {
  AccountInfo,
  AuthorizeResult,
  Provider,
  PublishInput,
  PublishResult,
  TokenSet,
} from "./index";

const AUTH_URL = "https://twitter.com/i/oauth2/authorize";
const TOKEN_URL = "https://api.x.com/2/oauth2/token";
const API_BASE = "https://api.x.com/2";

export const X_SCOPES = ["tweet.read", "tweet.write", "users.read", "offline.access"];

function clientId(): string {
  return requireEnv("X_CLIENT_ID");
}

function clientSecret(): string {
  return requireEnv("X_CLIENT_SECRET");
}

function base64url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** Genera el par PKCE (verifier + challenge S256) para el flujo de X. */
export function generatePkce(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(
    createHash("sha256").update(verifier).digest()
  );
  return { verifier, challenge };
}

export function xAuthorizeUrl(
  state: string,
  redirectUri: string,
  codeVerifier?: string
): AuthorizeResult {
  // Si el llamador no pasó un verifier, se genera uno y se devuelve para
  // que la ruta lo guarde en la cookie de state.
  const pkce = codeVerifier
    ? { verifier: codeVerifier, challenge: base64url(createHash("sha256").update(codeVerifier).digest()) }
    : generatePkce();
  const qs = new URLSearchParams({
    response_type: "code",
    client_id: clientId(),
    redirect_uri: redirectUri,
    scope: X_SCOPES.join(" "),
    state,
    code_challenge: pkce.challenge,
    code_challenge_method: "S256",
  });
  return { url: `${AUTH_URL}?${qs.toString()}`, codeVerifier: pkce.verifier };
}

interface XTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
}

async function requestToken(params: Record<string, string>): Promise<TokenSet> {
  const basic = Buffer.from(`${clientId()}:${clientSecret()}`).toString("base64");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams(params),
  });
  if (!res.ok) {
    let msg = `X OAuth: HTTP ${res.status}`;
    try {
      const data = (await res.json()) as {
        error?: string;
        error_description?: string;
      };
      if (data.error_description || data.error) {
        msg = `X OAuth: ${data.error_description ?? data.error}`;
      }
    } catch {
      // Sin cuerpo JSON.
    }
    throw new Error(msg);
  }
  const data = (await res.json()) as XTokenResponse;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresInSeconds: data.expires_in,
    scopes: data.scope ? data.scope.split(" ") : X_SCOPES,
  };
}

export async function xExchangeCode(
  code: string,
  redirectUri: string,
  codeVerifier?: string
): Promise<TokenSet> {
  if (!codeVerifier) {
    throw new Error(
      "Falta el code_verifier PKCE de X. Vuelve a iniciar la conexión desde /cuentas."
    );
  }
  return requestToken({
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });
}

export async function xRefreshToken(refreshToken: string): Promise<TokenSet> {
  return requestToken({
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
}

export async function xAccountInfo(accessToken: string): Promise<AccountInfo> {
  const res = await fetch(`${API_BASE}/users/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    let msg = `X API: HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { detail?: string; title?: string };
      if (data.detail) msg = `X API: ${data.detail}`;
    } catch {
      // Sin cuerpo JSON.
    }
    throw new Error(msg);
  }
  const data = (await res.json()) as {
    data?: { id?: string; name?: string; username?: string };
  };
  const user = data.data;
  if (!user?.id) throw new Error("X no devolvió el usuario autenticado.");
  return {
    externalId: user.id,
    displayName: user.name ?? user.username ?? user.id,
    handle: user.username ? `@${user.username}` : user.id,
    scopes: X_SCOPES,
  };
}

async function publishX(input: PublishInput): Promise<PublishResult> {
  if (input.media.length > 0) {
    throw new Error(
      "X v1 publica solo texto: la subida de medios (API v1.1 chunked upload) no está implementada. Publica el texto solo o añade la imagen desde la app de X."
    );
  }
  // Cuentas gratuitas: 280 caracteres por tweet.
  if (input.text.length > 280) {
    throw new Error(
      `El texto tiene ${input.text.length} caracteres y X permite 280 por tweet en cuentas gratuitas. Acórtalo o divídelo en un hilo (hilos no están en v1).`
    );
  }
  if (input.text.trim() === "") {
    throw new Error("X exige texto no vacío para publicar un tweet.");
  }
  const res = await fetch(`${API_BASE}/tweets`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text: input.text }),
  });
  if (!res.ok) {
    let msg = `X API: HTTP ${res.status}`;
    try {
      const data = (await res.json()) as {
        detail?: string;
        title?: string;
        errors?: { message?: string }[];
      };
      const detail =
        data.errors?.[0]?.message ?? data.detail ?? data.title;
      if (detail) msg = `X API: ${detail}`;
      if (res.status === 429) {
        msg += " (límite del tier gratuito: 1.500 publicaciones/mes).";
      }
    } catch {
      // Sin cuerpo JSON.
    }
    throw new Error(msg);
  }
  const data = (await res.json()) as { data?: { id?: string } };
  const tweetId = data.data?.id;
  if (!tweetId) throw new Error("X no devolvió el id del tweet publicado.");
  return {
    externalId: tweetId,
    url: `https://x.com/i/status/${tweetId}`,
  };
}

export const xProvider: Provider = {
  platform: "x",
  authorizeUrl: (state: string, redirectUri: string) =>
    xAuthorizeUrl(state, redirectUri),
  exchangeCode: xExchangeCode,
  refreshToken: xRefreshToken,
  getAccountInfo: xAccountInfo,
  publish: publishX,
};

export function xConfigured(): boolean {
  return Boolean(getEnv("X_CLIENT_ID") && getEnv("X_CLIENT_SECRET"));
}
