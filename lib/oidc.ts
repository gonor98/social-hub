// Entrar con Google o Apple (OpenID Connect), hecho a mano y sin librerías
// de login: solo `jose` para verificar el id_token con las llaves públicas
// (JWKS) del proveedor y para firmar el client_secret de Apple.
//
// Flujo (Authorization Code):
//   1. /api/auth/<proveedor> genera state, nonce y (Google) PKCE S256; los
//      guarda en la cookie "sh_oidc" (httpOnly, SameSite=Lax, Secure en
//      producción, firmada con SESSION_SECRET, 10 min) y manda al proveedor.
//   2. El proveedor regresa a /api/auth/<proveedor>/callback con code+state.
//      Se compara state con la cookie, se cambia el code por tokens (con el
//      code_verifier PKCE en Google y el client_secret JWT ES256 en Apple) y
//      se verifica el id_token: firma (JWKS), emisor, audiencia, vigencia,
//      nonce y email_verified. Solo entonces se busca el correo en la lista
//      blanca (lib/users.ts).
// Apple no documenta PKCE para web: ahí protegen state + nonce + client_secret.
// Ningún token del proveedor se guarda ni se imprime.

import {
  SignJWT,
  createRemoteJWKSet,
  importPKCS8,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";
import {
  base64url,
  base64urlDecode,
  safeNextPath,
  secretsEqual,
  signValue,
  verifySignedValue,
} from "./session";

export type OidcProvider = "google" | "apple";

export const OIDC_COOKIE = "sh_oidc";
/** La cookie del flujo solo viaja a las rutas de login. */
export const OIDC_COOKIE_PATH = "/api/auth";
export const OIDC_FLOW_TTL_SECONDS = 600;

export const GOOGLE = {
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  jwksUrl: "https://www.googleapis.com/oauth2/v3/certs",
  issuers: ["https://accounts.google.com", "accounts.google.com"],
} as const;

export const APPLE = {
  authorizeUrl: "https://appleid.apple.com/auth/authorize",
  tokenUrl: "https://appleid.apple.com/auth/token",
  jwksUrl: "https://appleid.apple.com/auth/keys",
  issuer: "https://appleid.apple.com",
} as const;

/** Error de login con un código corto que /login traduce a un mensaje. */
export class OidcError extends Error {
  constructor(public readonly code: string, message?: string) {
    super(message ?? code);
    this.name = "OidcError";
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Texto aleatorio en base64url (32 bytes = 43 caracteres). */
export function randomToken(bytes = 32): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return base64url(b);
}

/** code_challenge PKCE S256 = base64url(SHA-256(verifier)) (RFC 7636). */
export async function pkceChallenge(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
}

export async function createPkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomToken(32);
  return { verifier, challenge: await pkceChallenge(verifier) };
}

// ---------------------------------------------------------------------------
// Configuración

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

/** URL pública de la app (NEXT_PUBLIC_APP_URL). En desarrollo, localhost:3000. */
export function appBaseUrl(): string | null {
  const v = env("NEXT_PUBLIC_APP_URL");
  if (v) return v.replace(/\/+$/, "");
  return process.env.NODE_ENV === "production" ? null : "http://localhost:3000";
}

export function oidcRedirectUri(provider: OidcProvider): string | null {
  const base = appBaseUrl();
  return base ? `${base}/api/auth/${provider}/callback` : null;
}

export function googleConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = env("GOOGLE_CLIENT_ID");
  const clientSecret = env("GOOGLE_CLIENT_SECRET");
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export interface AppleConfig {
  clientId: string;
  teamId: string;
  keyId: string;
  privateKey: string;
}

/** Apple solo se enciende con las 4 variables (requiere Apple Developer Program, de pago). */
export function appleConfig(): AppleConfig | null {
  const clientId = env("APPLE_CLIENT_ID");
  const teamId = env("APPLE_TEAM_ID");
  const keyId = env("APPLE_KEY_ID");
  const privateKey = env("APPLE_PRIVATE_KEY");
  return clientId && teamId && keyId && privateKey
    ? { clientId, teamId, keyId, privateKey: privateKey.replace(/\\n/g, "\n") }
    : null;
}

// ---------------------------------------------------------------------------
// Cookie del flujo (state, nonce, PKCE, a dónde volver)

export interface OidcFlow {
  provider: OidcProvider;
  state: string;
  nonce: string;
  verifier: string | null;
  next: string;
  exp: number;
}

export async function createFlow(
  provider: OidcProvider,
  next: unknown,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<{ flow: OidcFlow; challenge: string | null }> {
  const pkce = provider === "google" ? await createPkce() : null;
  return {
    flow: {
      provider,
      state: randomToken(32),
      nonce: randomToken(32),
      verifier: pkce?.verifier ?? null,
      next: safeNextPath(next),
      exp: nowSeconds + OIDC_FLOW_TTL_SECONDS,
    },
    challenge: pkce?.challenge ?? null,
  };
}

export async function encodeFlow(flow: OidcFlow): Promise<string> {
  return signValue("oidc", base64url(encoder.encode(JSON.stringify(flow))));
}

export async function decodeFlow(
  value: string | undefined | null,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<OidcFlow | null> {
  const payload = await verifySignedValue("oidc", value);
  if (!payload) return null;
  const raw = base64urlDecode(payload);
  if (!raw) return null;
  try {
    const f = JSON.parse(decoder.decode(raw)) as OidcFlow;
    if (f.provider !== "google" && f.provider !== "apple") return null;
    if (typeof f.state !== "string" || typeof f.nonce !== "string") return null;
    if (typeof f.exp !== "number" || f.exp <= nowSeconds) return null;
    return { ...f, next: safeNextPath(f.next) };
  } catch {
    return null;
  }
}

export function flowCookieOptions(maxAge = OIDC_FLOW_TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: OIDC_COOKIE_PATH,
    maxAge,
  };
}

/**
 * Revisa lo que trae el regreso del proveedor contra la cookie del flujo.
 * Devuelve el code o lanza OidcError (estado_invalido, proveedor, sin_codigo).
 */
export async function checkCallback(
  provider: OidcProvider,
  flow: OidcFlow | null,
  params: { state?: string | null; code?: string | null; error?: string | null }
): Promise<string> {
  if (!flow || flow.provider !== provider) throw new OidcError("estado_invalido");
  if (!params.state || !(await secretsEqual(params.state, flow.state))) {
    throw new OidcError("estado_invalido");
  }
  if (params.error) throw new OidcError(params.error === "access_denied" ? "cancelado" : "proveedor");
  if (!params.code) throw new OidcError("sin_codigo");
  return params.code;
}

// ---------------------------------------------------------------------------
// URLs de autorización

export function buildGoogleAuthUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  const url = new URL(GOOGLE.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: input.state,
    nonce: input.nonce,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
    prompt: "select_account",
    access_type: "online",
  }).toString();
  return url.toString();
}

export function buildAppleAuthUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
}): string {
  const url = new URL(APPLE.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    // Con scope name/email, Apple exige response_mode=form_post (regresa por POST).
    response_mode: "form_post",
    scope: "name email",
    state: input.state,
    nonce: input.nonce,
  }).toString();
  return url.toString();
}

// ---------------------------------------------------------------------------
// Cambio de code por tokens

/** client_secret de Apple: JWT ES256 firmado con la llave .p8 (vence en 5 min). */
export async function appleClientSecret(
  cfg: AppleConfig,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<string> {
  const key = await importPKCS8(cfg.privateKey, "ES256");
  return new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: cfg.keyId })
    .setIssuer(cfg.teamId)
    .setIssuedAt(nowSeconds)
    .setExpirationTime(nowSeconds + 300)
    .setAudience(APPLE.issuer)
    .setSubject(cfg.clientId)
    .sign(key);
}

/** POST al token endpoint; devuelve solo el id_token (lo demás se descarta). */
export async function exchangeCodeForIdToken(
  tokenUrl: string,
  params: Record<string, string>,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams(params).toString(),
      cache: "no-store",
    });
  } catch {
    throw new OidcError("proveedor", "No se pudo contactar al proveedor.");
  }
  const data = (await res.json().catch(() => null)) as { id_token?: unknown } | null;
  if (!res.ok || !data || typeof data.id_token !== "string") {
    throw new OidcError("proveedor", `El proveedor rechazó el código (${res.status}).`);
  }
  return data.id_token;
}

export async function exchangeGoogleCode(
  code: string,
  verifier: string,
  cfg: { clientId: string; clientSecret: string },
  redirectUri: string,
  fetchImpl?: typeof fetch
): Promise<string> {
  return exchangeCodeForIdToken(
    GOOGLE.tokenUrl,
    {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: redirectUri,
    },
    fetchImpl
  );
}

export async function exchangeAppleCode(
  code: string,
  cfg: AppleConfig,
  redirectUri: string,
  fetchImpl?: typeof fetch
): Promise<string> {
  return exchangeCodeForIdToken(
    APPLE.tokenUrl,
    {
      grant_type: "authorization_code",
      code,
      client_id: cfg.clientId,
      client_secret: await appleClientSecret(cfg),
      redirect_uri: redirectUri,
    },
    fetchImpl
  );
}

// ---------------------------------------------------------------------------
// Verificación del id_token

const remoteJwks: Partial<Record<OidcProvider, JWTVerifyGetKey>> = {};
const testJwks: Partial<Record<OidcProvider, JWTVerifyGetKey>> = {};

/** JWKS del proveedor (con caché de jose). En pruebas se cambia por una local. */
export function getJwks(provider: OidcProvider): JWTVerifyGetKey {
  const override = testJwks[provider];
  if (override) return override;
  remoteJwks[provider] ??= createRemoteJWKSet(
    new URL(provider === "google" ? GOOGLE.jwksUrl : APPLE.jwksUrl)
  );
  return remoteJwks[provider]!;
}

/** Solo para pruebas: usa una JWKS local (sin red). null la quita. */
export function setJwksForTests(provider: OidcProvider, jwks: JWTVerifyGetKey | null): void {
  if (jwks) testJwks[provider] = jwks;
  else delete testJwks[provider];
}

export interface VerifiedIdentity {
  provider: OidcProvider;
  subject: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

/**
 * Verifica el id_token: firma con la JWKS, emisor, audiencia (= client id),
 * vencimiento, nonce y email_verified. Lanza OidcError si algo falla.
 */
export async function verifyIdToken(
  idToken: string,
  opts: {
    provider: OidcProvider;
    clientId: string;
    nonce: string;
    jwks?: JWTVerifyGetKey;
    now?: Date;
  }
): Promise<VerifiedIdentity> {
  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(idToken, opts.jwks ?? getJwks(opts.provider), {
      issuer: opts.provider === "google" ? [...GOOGLE.issuers] : APPLE.issuer,
      audience: opts.clientId,
      algorithms: ["RS256"],
      clockTolerance: 60,
      currentDate: opts.now,
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new OidcError("token_invalido");
  }
  if (typeof payload.nonce !== "string" || !(await secretsEqual(payload.nonce, opts.nonce))) {
    throw new OidcError("token_invalido");
  }
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!email) throw new OidcError("sin_correo");
  // Apple manda email_verified como booleano o como el texto "true".
  if (payload.email_verified !== true && payload.email_verified !== "true") {
    throw new OidcError("correo_no_verificado");
  }
  return {
    provider: opts.provider,
    subject: typeof payload.sub === "string" ? payload.sub : "",
    email,
    name: typeof payload.name === "string" ? payload.name : "",
    avatarUrl: typeof payload.picture === "string" ? payload.picture : null,
  };
}

/** Nombre que Apple manda (solo la primera vez) en el campo `user` del form_post. */
export function appleNameFromUserField(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 2000) return "";
  try {
    const data = JSON.parse(raw) as { name?: { firstName?: unknown; lastName?: unknown } };
    const parts = [data.name?.firstName, data.name?.lastName].filter(
      (p): p is string => typeof p === "string" && p.trim() !== ""
    );
    return parts.join(" ").trim().slice(0, 120);
  } catch {
    return "";
  }
}
