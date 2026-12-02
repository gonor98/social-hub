// Conector TikTok — TikTok for Developers, Content Posting API.
// Límites reales, documentados:
// - La app necesita APROBACIÓN de TikTok para el scope video.upload
//   (Content Posting API). Sin aprobación, la app solo funciona en modo
//   Sandbox: las publicaciones quedan como borradores/privadas y solo para
//   la cuenta del desarrollador. En Sandbox, privacy_level solo admite
//   SELF_ONLY.
// - Acceso por video: la API solo publica videos (no fotos ni texto solo).
// - Subida en v1: PULL_FROM_URL (TikTok descarga el video desde una URL
//   pública). La subida por chunks (FILE_UPLOAD) no está implementada en v1.
// - El token de acceso dura ~24 h; el refresh token dura 365 días y se usa
//   para renovarlo. Cada refresh devuelve un refresh token NUEVO: hay que
//   guardar el nuevo par, no solo el access token.
// - Cuotas: la Content Posting API no publica cuota numérica fija; TikTok
//   puede limitar por app/cuenta. El video debe ser MP4/WebM/MOV, < 10 min
//   en la mayoría de cuentas, y la URL debe ser pública (https).
// - El video se publica en la cuenta del usuario que autorizó con OAuth.

import { getEnv, requireEnv } from "../env";
import type {
  AccountInfo,
  AuthorizeResult,
  Provider,
  PublishInput,
  PublishResult,
  TokenSet,
} from "./index";

const AUTH_BASE = "https://www.tiktok.com/v2/auth/authorize";
const TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";
const API_BASE = "https://open.tiktokapis.com/v2";

export const TIKTOK_SCOPES = ["user.info.basic", "video.upload", "video.list"];

function clientKey(): string {
  return requireEnv("TIKTOK_CLIENT_KEY");
}

function clientSecret(): string {
  return requireEnv("TIKTOK_CLIENT_SECRET");
}

async function tokenError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {
      error?: string;
      error_description?: string;
      message?: string;
    };
    const msg = data.error_description ?? data.error ?? data.message;
    if (msg) return `TikTok OAuth: ${msg}`;
  } catch {
    // Sin cuerpo JSON.
  }
  return `TikTok OAuth: HTTP ${res.status}`;
}

async function apiError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {
      error?: { code?: string; message?: string };
      data?: { error_code?: number; description?: string };
    };
    if (data.error?.message) {
      return `TikTok API (${data.error.code ?? "?"}): ${data.error.message}`;
    }
    if (data.data?.description) {
      return `TikTok API (${data.data.error_code ?? "?"}): ${data.data.description}`;
    }
  } catch {
    // Sin cuerpo JSON.
  }
  return `TikTok API: HTTP ${res.status}`;
}

export function tiktokAuthorizeUrl(
  state: string,
  redirectUri: string
): AuthorizeResult {
  const qs = new URLSearchParams({
    client_key: clientKey(),
    response_type: "code",
    scope: TIKTOK_SCOPES.join(","),
    redirect_uri: redirectUri,
    state,
  });
  return { url: `${AUTH_BASE}?${qs.toString()}` };
}

interface TikTokTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  scope?: string;
  token_type?: string;
}

async function requestToken(
  params: Record<string, string>
): Promise<TokenSet> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  if (!res.ok) throw new Error(await tokenError(res));
  const data = (await res.json()) as TikTokTokenResponse;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresInSeconds: data.expires_in,
    scopes: data.scope ? data.scope.split(",") : TIKTOK_SCOPES,
  };
}

export async function tiktokExchangeCode(
  code: string,
  redirectUri: string
): Promise<TokenSet> {
  return requestToken({
    client_key: clientKey(),
    client_secret: clientSecret(),
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });
}

export async function tiktokRefreshToken(
  refreshToken: string
): Promise<TokenSet> {
  return requestToken({
    client_key: clientKey(),
    client_secret: clientSecret(),
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
}

export async function tiktokAccountInfo(
  accessToken: string
): Promise<AccountInfo> {
  const qs = new URLSearchParams({ fields: "open_id,display_name,avatar_url" });
  const res = await fetch(`${API_BASE}/user/info/?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(await apiError(res));
  const data = (await res.json()) as {
    data?: {
      user?: { open_id?: string; display_name?: string; avatar_url?: string };
    };
  };
  const user = data.data?.user;
  if (!user?.open_id) {
    throw new Error("TikTok no devolvió la cuenta del usuario (open_id).");
  }
  return {
    externalId: user.open_id,
    displayName: user.display_name ?? user.open_id,
    handle: user.display_name ? `@${user.display_name}` : user.open_id,
    scopes: TIKTOK_SCOPES,
  };
}

async function publishTikTok(input: PublishInput): Promise<PublishResult> {
  const video = input.media.find((m) => m.type === "video");
  if (!video) {
    throw new Error(
      "TikTok solo publica videos (Content Posting API). Este post no tiene video."
    );
  }
  if (input.media.length > 1) {
    throw new Error(
      "TikTok v1 publica un solo video por post. Quita los demás medios."
    );
  }

  // Título: TikTok lo llama "title" en post_info (máx. 2.200 caracteres).
  // privacy_level PUBLIC en producción; en Sandbox TikTok solo admite
  // SELF_ONLY y la publicación queda privada/borrador.
  const initRes = await fetch(`${API_BASE}/post/publish/video/init/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify({
      post_info: {
        title: input.text.slice(0, 2200),
        privacy_level: "PUBLIC",
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
        video_cover_timestamp_ms: 1000,
      },
      source_info: {
        source: "PULL_FROM_URL",
        video_url: video.url,
      },
    }),
  });
  if (!initRes.ok) throw new Error(await apiError(initRes));
  const init = (await initRes.json()) as {
    data?: { publish_id?: string };
    error?: { code?: string; message?: string };
  };
  const publishId = init.data?.publish_id;
  if (!publishId) {
    throw new Error(
      init.error?.message ??
        "TikTok no devolvió publish_id al iniciar la publicación."
    );
  }

  // Consultar el estado hasta que TikTok termine de procesar/publicar.
  // Límite: ~10 intentos x 5 s. Si sigue en PROCESSING, el post queda en
  // failed con el publish_id en el mensaje para reintentarlo desde la cola.
  for (let i = 0; i < 10; i++) {
    const statusRes = await fetch(`${API_BASE}/post/publish/status/fetch/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({ publish_id: publishId }),
    });
    if (!statusRes.ok) throw new Error(await apiError(statusRes));
    const status = (await statusRes.json()) as {
      data?: {
        status?: string;
        fail_reason?: string;
        public_video_id?: string;
        uploaded_bytes?: number;
      };
    };
    const state = status.data?.status;
    if (state === "PUBLISH_COMPLETE") {
      const videoId = status.data?.public_video_id;
      return {
        externalId: videoId ?? publishId,
        url: videoId
          ? `https://www.tiktok.com/@/video/${videoId}`
          : undefined,
      };
    }
    if (state === "FAILED") {
      throw new Error(
        `TikTok rechazó la publicación (publish_id ${publishId}): ${status.data?.fail_reason ?? "sin motivo"}.`
      );
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(
    `TikTok sigue procesando el video (publish_id ${publishId}). Vuelve a intentarlo desde la cola en unos minutos.`
  );
}

export const tiktokProvider: Provider = {
  platform: "tiktok",
  authorizeUrl: tiktokAuthorizeUrl,
  exchangeCode: tiktokExchangeCode,
  refreshToken: tiktokRefreshToken,
  getAccountInfo: tiktokAccountInfo,
  publish: publishTikTok,
};

export function tiktokConfigured(): boolean {
  return Boolean(getEnv("TIKTOK_CLIENT_KEY") && getEnv("TIKTOK_CLIENT_SECRET"));
}
