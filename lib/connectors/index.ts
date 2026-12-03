// Registro de proveedores OAuth de Social Hub.
// Cada plataforma tiene un proveedor con el mismo contrato: generar la URL
// de autorización, intercambiar el código por tokens, refrescar el token,
// leer la cuenta y publicar. Los tokens NUNCA pasan por aquí en claro en
// reposo: quien llama cifra con lib/crypto.ts antes de guardar en
// social_accounts y descifra solo en memoria al publicar.

import { requireEnv } from "../env";
import type { Platform, PostKind } from "../types";
import { facebookProvider, instagramProvider } from "./meta";
import { tiktokProvider } from "./tiktok";
import { youtubeProvider } from "./youtube";
import { xProvider } from "./x";
import { linkedinProvider } from "./linkedin";

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  /** Segundos hasta que caduque el access token (si la plataforma lo dice). */
  expiresInSeconds?: number;
  scopes?: string[];
}

export interface AccountInfo {
  /** Id externo en la plataforma (IG user id, page id, open_id, etc.). */
  externalId: string;
  displayName: string;
  handle: string;
  scopes: string[];
}

export interface PublishMedia {
  url: string;
  type: "image" | "video";
}

export interface PublishInput {
  text: string;
  kind: PostKind;
  media: PublishMedia[];
  /** Access token descifrado, solo en memoria durante la publicación. */
  accessToken: string;
  /** Id externo de la cuenta guardada (para elegir Página, autor, etc.). */
  accountExternalId: string;
}

export interface PublishResult {
  /** Id del post/video publicado en la plataforma. Vacío si es manual. */
  externalId: string;
  url?: string;
  /** true cuando la plataforma no permite publicar eso por API (stories). */
  manual?: boolean;
  manualSteps?: string[];
}

export interface AuthorizeResult {
  url: string;
  /** Solo X (PKCE): el verifier que la ruta guarda en la cookie de state. */
  codeVerifier?: string;
}

export interface Provider {
  platform: Platform;
  authorizeUrl(state: string, redirectUri: string): AuthorizeResult;
  exchangeCode(
    code: string,
    redirectUri: string,
    codeVerifier?: string
  ): Promise<TokenSet>;
  refreshToken(refreshToken: string): Promise<TokenSet>;
  getAccountInfo(accessToken: string): Promise<AccountInfo>;
  publish(input: PublishInput): Promise<PublishResult>;
}

/** Mapa plataforma -> proveedor. Instagram y Facebook comparten la app Meta. */
export const PROVIDERS: Record<Platform, Provider> = {
  instagram: instagramProvider,
  facebook: facebookProvider,
  tiktok: tiktokProvider,
  youtube: youtubeProvider,
  x: xProvider,
  linkedin: linkedinProvider,
};

export function isSupportedProvider(value: string): value is Platform {
  // hasOwnProperty, no "in": "constructor" o "toString" no son proveedores.
  return Object.prototype.hasOwnProperty.call(PROVIDERS, value);
}

export function getProvider(platform: Platform): Provider {
  return PROVIDERS[platform];
}

/** Redirect URI canónica de cada proveedor: APP_URL + /api/oauth/[provider]/callback. */
export function redirectUriFor(provider: Platform): string {
  const base = requireEnv("NEXT_PUBLIC_APP_URL").replace(/\/$/, "");
  return `${base}/api/oauth/${provider}/callback`;
}
