// Conector LinkedIn — OAuth 2.0 + UGC Posts API.
// Límites reales, documentados:
// - El scope w_member_social (publicar en nombre del miembro) exige
//   REVISIÓN DE APP de LinkedIn (LinkedIn Developer Program / Marketing
//   Developer Platform). Sin aprobación, solo funciona para el creador de
//   la app y con límites. La solicitud de acceso puede tardar días/semanas.
// - Scopes según el encargo: w_member_social y r_liteprofile. Nota: LinkedIn
//   migró el perfil básico a OpenID Connect (openid, profile, email); en
//   apps nuevas r_liteprofile puede no estar disponible y hay que pedir
//   openid+profile. getAccountInfo intenta primero /v2/userinfo (OpenID) y
//   si falla, /v2/me (r_liteprofile).
// - Publicación: UGC Posts con autor urn:li:person:{id}. Solo texto en v1
//   simple; con imagen se usa el flujo de subida de assets (registerUpload
//   + PUT + ugcPost con media). El video no está en v1.
// - El access token dura 60 días; el refresh token dura 365 días y se rota
//   en cada refresh: hay que guardar el nuevo par.
// - Límite de texto de un post: 3.000 caracteres.

import { getEnv, requireEnv } from "../env";
import { safeFetchBytes } from "../safe-fetch";
import type {
  AccountInfo,
  AuthorizeResult,
  Provider,
  PublishInput,
  PublishResult,
  TokenSet,
} from "./index";

/** Tope de la imagen que se descarga para subirla a LinkedIn (su límite oficial es 10 MB). */
const LINKEDIN_MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const AUTH_URL = "https://www.linkedin.com/oauth/v2/authorization";
const TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken";
const API_BASE = "https://api.linkedin.com/v2";

export const LINKEDIN_SCOPES = ["w_member_social", "r_liteprofile"];

function clientId(): string {
  return requireEnv("LINKEDIN_CLIENT_ID");
}

function clientSecret(): string {
  return requireEnv("LINKEDIN_CLIENT_SECRET");
}

async function tokenError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {
      error?: string;
      error_description?: string;
    };
    if (data.error_description || data.error) {
      return `LinkedIn OAuth: ${data.error_description ?? data.error}`;
    }
  } catch {
    // Sin cuerpo JSON.
  }
  return `LinkedIn OAuth: HTTP ${res.status}`;
}

async function apiError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string };
    if (data.message) return `LinkedIn API: ${data.message}`;
  } catch {
    // Sin cuerpo JSON.
  }
  return `LinkedIn API: HTTP ${res.status}`;
}

export function linkedinAuthorizeUrl(
  state: string,
  redirectUri: string
): AuthorizeResult {
  const qs = new URLSearchParams({
    response_type: "code",
    client_id: clientId(),
    redirect_uri: redirectUri,
    state,
    scope: LINKEDIN_SCOPES.join(" "),
  });
  return { url: `${AUTH_URL}?${qs.toString()}` };
}

interface LinkedInTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

async function requestToken(params: Record<string, string>): Promise<TokenSet> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  if (!res.ok) throw new Error(await tokenError(res));
  const data = (await res.json()) as LinkedInTokenResponse;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresInSeconds: data.expires_in,
    scopes: data.scope ? data.scope.split(" ") : LINKEDIN_SCOPES,
  };
}

export async function linkedinExchangeCode(
  code: string,
  redirectUri: string
): Promise<TokenSet> {
  return requestToken({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: clientId(),
    client_secret: clientSecret(),
  });
}

export async function linkedinRefreshToken(
  refreshToken: string
): Promise<TokenSet> {
  return requestToken({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId(),
    client_secret: clientSecret(),
  });
}

export async function linkedinAccountInfo(
  accessToken: string
): Promise<AccountInfo> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  // 1) OpenID Connect userinfo (apps nuevas).
  const userinfoRes = await fetch(`${API_BASE}/userinfo`, { headers });
  if (userinfoRes.ok) {
    const data = (await userinfoRes.json()) as {
      sub?: string;
      name?: string;
      email?: string;
    };
    if (data.sub) {
      return {
        externalId: data.sub,
        displayName: data.name ?? data.sub,
        handle: data.name ?? data.sub,
        scopes: LINKEDIN_SCOPES,
      };
    }
  }
  // 2) Fallback r_liteprofile: /v2/me.
  const meRes = await fetch(`${API_BASE}/me`, { headers });
  if (!meRes.ok) throw new Error(await apiError(meRes));
  const me = (await meRes.json()) as {
    id?: string;
    localizedFirstName?: string;
    localizedLastName?: string;
  };
  if (!me.id) {
    throw new Error("LinkedIn no devolvió el perfil del usuario.");
  }
  const name = [me.localizedFirstName, me.localizedLastName]
    .filter(Boolean)
    .join(" ");
  return {
    externalId: me.id,
    displayName: name || me.id,
    handle: name || me.id,
    scopes: LINKEDIN_SCOPES,
  };
}

async function uploadImageAsset(
  accessToken: string,
  authorUrn: string,
  imageUrl: string
): Promise<string> {
  // Paso 1: registrar la subida.
  const regRes = await fetch(
    `${API_BASE}/assets?action=registerUpload`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        registerUploadRequest: {
          recipes: ["urn:li:digitalmediaRecipe:feedshare-image"],
          owner: authorUrn,
          serviceRelationships: [
            {
              relationshipType: "OWNER",
              identifier: "urn:li:userGeneratedContent",
            },
          ],
        },
      }),
    }
  );
  if (!regRes.ok) throw new Error(await apiError(regRes));
  const reg = (await regRes.json()) as {
    value?: {
      asset?: string;
      uploadMechanism?: {
        "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"?: {
          uploadUrl?: string;
        };
      };
    };
  };
  const asset = reg.value?.asset;
  const uploadUrl =
    reg.value?.uploadMechanism?.[
      "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"
    ]?.uploadUrl;
  if (!asset || !uploadUrl) {
    throw new Error("LinkedIn no devolvió la URL de subida del asset.");
  }
  // Paso 2: subir los bytes de la imagen.
  // La URL de la imagen la registró una persona o un agente: se descarga con
  // safeFetchBytes (solo https público, redirecciones validadas, tope de
  // tamaño y de tiempo). Nunca con fetch directo (SSRF).
  const img = await safeFetchBytes(imageUrl, { maxBytes: LINKEDIN_MAX_IMAGE_BYTES });
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: new Uint8Array(img.bytes),
  });
  if (!putRes.ok) {
    throw new Error(`LinkedIn rechazó la subida de la imagen (HTTP ${putRes.status}).`);
  }
  return asset;
}

async function publishLinkedin(input: PublishInput): Promise<PublishResult> {
  if (input.text.length > 3000) {
    throw new Error(
      `El texto tiene ${input.text.length} caracteres y LinkedIn permite 3.000 por post.`
    );
  }
  const videos = input.media.filter((m) => m.type === "video");
  if (videos.length > 0) {
    throw new Error(
      "LinkedIn v1 no publica videos (el flujo de video UGC no está implementado). Publica solo texto o con imagen."
    );
  }
  const authorUrn = `urn:li:person:${input.accountExternalId}`;
  const images = input.media.filter((m) => m.type === "image");
  if (images.length > 1) {
    throw new Error(
      "LinkedIn v1 publica como máximo una imagen por post (multi-imagen no implementada)."
    );
  }

  let shareMediaCategory: "NONE" | "IMAGE" = "NONE";
  let media: { status: "READY"; media: string }[] | undefined;
  if (images.length === 1) {
    const asset = await uploadImageAsset(
      input.accessToken,
      authorUrn,
      images[0].url
    );
    shareMediaCategory = "IMAGE";
    media = [{ status: "READY", media: asset }];
  }

  const res = await fetch(`${API_BASE}/ugcPosts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
      "X-Restli-Protocol-Version": "2.0.0",
    },
    body: JSON.stringify({
      author: authorUrn,
      lifecycleState: "PUBLISHED",
      specificContent: {
        "com.linkedin.ugc.ShareContent": {
          shareCommentary: { text: input.text },
          shareMediaCategory,
          ...(media ? { media } : {}),
        },
      },
      visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
    }),
  });
  if (!res.ok) throw new Error(await apiError(res));
  const data = (await res.json()) as { id?: string };
  const postId = data.id;
  if (!postId) {
    throw new Error("LinkedIn no devolvió el id del post publicado.");
  }
  return { externalId: postId };
}

export const linkedinProvider: Provider = {
  platform: "linkedin",
  authorizeUrl: linkedinAuthorizeUrl,
  exchangeCode: linkedinExchangeCode,
  refreshToken: linkedinRefreshToken,
  getAccountInfo: linkedinAccountInfo,
  publish: publishLinkedin,
};

export function linkedinConfigured(): boolean {
  return Boolean(getEnv("LINKEDIN_CLIENT_ID") && getEnv("LINKEDIN_CLIENT_SECRET"));
}
