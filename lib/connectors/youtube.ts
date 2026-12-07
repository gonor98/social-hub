// Conector YouTube — Google OAuth 2.0 + YouTube Data API v3 (googleapis).
// Límites reales, documentados:
// - La subida usa videos.insert (resumable en el SDK cuando el cuerpo es un
//   stream). En v1 se descarga el video desde su URL pública a memoria y se
//   sube; videos muy grandes pueden superar la memoria/tiempo de una función
//   serverless (plan Hobby de Vercel: 10 s, 1024 MB). Para videos grandes
//   conviene subir desde el cliente con subida reanudable (fuera de v1).
// - Cuota de la Data API v3: 10.000 unidades/día por proyecto por defecto.
//   Una subida (videos.insert) cuesta ~1.600 unidades; channels.list ~1.
//   Con la cuota por defecto caben ~6 subidas/día por proyecto.
// - El refresh token de Google NO caduca mientras la app esté en producción
//   y el usuario no lo revoque; en apps en modo "Testing" (sin publicar) los
//   refresh tokens caducan a los 7 días. Publicar la app en Google Cloud
//   Console (OAuth consent screen) es obligatorio para uso real.
// - Scope youtube.upload exige verificación de Google si la app se usa con
//   cuentas externas; para las cuentas propias de Gonzalo basta con que la
//   app esté publicada y el canal sea suyo.
// - privacyStatus: desde el 2-nov-2026 los proyectos no verificados ya NO
//   quedan forzados a privado y, si no se manda privacyStatus, el video sale
//   PÚBLICO (radar 2026-11-29, hallazgo lote2/keep[19]). Aquí se sube en
//   "private" por defecto: Gonzalo lo hace público en YouTube Studio (clic
//   final humano). YOUTUBE_PRIVACY_STATUS=unlisted|public lo cambia; es
//   decisión del dueño.
// - Solo se suben videos (kind video/short). No hay publicación de posts de
//   texto ni de comunidad en v1. Los Shorts se detectan por kind="short" o
//   por duración vertical; se añade #Shorts al título si falta.

import { google } from "googleapis";
import { Readable } from "stream";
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

/** Tope del video que se descarga en memoria para subirlo (límite práctico de serverless). */
const YOUTUBE_MAX_VIDEO_BYTES = 256 * 1024 * 1024;
const YOUTUBE_DOWNLOAD_TIMEOUT_MS = 120_000;

export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
];

function clientId(): string {
  return requireEnv("YOUTUBE_CLIENT_ID");
}

function clientSecret(): string {
  return requireEnv("YOUTUBE_CLIENT_SECRET");
}

export type YoutubePrivacy = "private" | "unlisted" | "public";

/** Privacidad de subida: "private" salvo que el dueño configure otra. */
export function youtubePrivacyStatus(): YoutubePrivacy {
  const v = getEnv("YOUTUBE_PRIVACY_STATUS")?.toLowerCase();
  return v === "unlisted" || v === "public" ? v : "private";
}

function makeOAuthClient(redirectUri?: string) {
  return new google.auth.OAuth2(clientId(), clientSecret(), redirectUri);
}

export function youtubeAuthorizeUrl(
  state: string,
  redirectUri: string
): AuthorizeResult {
  const client = makeOAuthClient(redirectUri);
  const url = client.generateAuthUrl({
    access_type: "offline",
    scope: YOUTUBE_SCOPES,
    state,
    // access_type offline + prompt consent garantizan un refresh token.
    prompt: "consent",
  });
  return { url };
}

export async function youtubeExchangeCode(
  code: string,
  redirectUri: string
): Promise<TokenSet> {
  const client = makeOAuthClient(redirectUri);
  const { tokens } = await client.getToken(code);
  if (!tokens.access_token) {
    throw new Error("Google no devolvió access_token para YouTube.");
  }
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? undefined,
    expiresInSeconds: tokens.expiry_date
      ? Math.max(0, Math.floor((tokens.expiry_date - Date.now()) / 1000))
      : undefined,
    scopes: tokens.scope ? tokens.scope.split(" ") : YOUTUBE_SCOPES,
  };
}

export async function youtubeRefreshToken(
  refreshToken: string
): Promise<TokenSet> {
  const client = makeOAuthClient();
  client.setCredentials({ refresh_token: refreshToken });
  const { credentials } = await client.refreshAccessToken();
  if (!credentials.access_token) {
    throw new Error("Google no devolvió un access_token nuevo para YouTube.");
  }
  return {
    accessToken: credentials.access_token,
    // Google puede devolver el mismo refresh token o no devolverlo: si no
    // viene, se conserva el anterior (lo hace publish.ts).
    refreshToken: credentials.refresh_token ?? undefined,
    expiresInSeconds: credentials.expiry_date
      ? Math.max(0, Math.floor((credentials.expiry_date - Date.now()) / 1000))
      : undefined,
    scopes: YOUTUBE_SCOPES,
  };
}

export async function youtubeAccountInfo(
  accessToken: string
): Promise<AccountInfo> {
  const client = makeOAuthClient();
  client.setCredentials({ access_token: accessToken });
  const youtube = google.youtube({ version: "v3", auth: client });
  const res = await youtube.channels.list({
    part: ["snippet"],
    mine: true,
  });
  const channel = res.data.items?.[0];
  if (!channel?.id) {
    throw new Error(
      "Google no devolvió ningún canal de YouTube para esta cuenta. La cuenta debe tener un canal creado."
    );
  }
  return {
    externalId: channel.id,
    displayName: channel.snippet?.title ?? channel.id,
    handle: channel.snippet?.customUrl
      ? `@${channel.snippet.customUrl.replace(/^@/, "")}`
      : (channel.snippet?.title ?? channel.id),
    scopes: YOUTUBE_SCOPES,
  };
}

async function publishYoutube(input: PublishInput): Promise<PublishResult> {
  const video = input.media.find((m) => m.type === "video");
  if (!video) {
    throw new Error(
      "YouTube solo publica videos. Este post no tiene video (los posts de texto/comunidad no están en v1)."
    );
  }
  if (input.media.length > 1) {
    throw new Error("YouTube v1 sube un solo video por post.");
  }

  const isShort = input.kind === "short";
  const firstLine = input.text.split("\n").find((l) => l.trim() !== "") ?? "";
  let title = (firstLine || "Video").slice(0, 100);
  if (isShort && !/#shorts/i.test(title)) title = `${title} #Shorts`.slice(0, 100);

  // Descarga el video desde su URL pública. Límite de v1: el archivo
  // completo pasa por memoria; videos grandes pueden fallar en serverless.
  // La URL del video la registró una persona o un agente: se descarga con
  // safeFetchBytes (solo https público, redirecciones validadas, tope de
  // tamaño y de tiempo). Nunca con fetch directo (SSRF).
  const { bytes: buf } = await safeFetchBytes(video.url, {
    maxBytes: YOUTUBE_MAX_VIDEO_BYTES,
    timeoutMs: YOUTUBE_DOWNLOAD_TIMEOUT_MS,
  });
  if (buf.length === 0) {
    throw new Error("El video descargado está vacío.");
  }

  const client = makeOAuthClient();
  client.setCredentials({ access_token: input.accessToken });
  const youtube = google.youtube({ version: "v3", auth: client });

  const res = await youtube.videos.insert({
    part: ["snippet", "status"],
    requestBody: {
      snippet: {
        title,
        description: input.text.slice(0, 5000),
        // Sin categoría fija: "22" (People & Blogs) como valor neutro.
        categoryId: "22",
      },
      status: {
        // Siempre explícito: sin este campo YouTube publica en público.
        privacyStatus: youtubePrivacyStatus(),
      },
    },
    media: {
      mimeType: "video/mp4",
      body: Readable.from(buf),
    },
  });

  const videoId = res.data.id;
  if (!videoId) {
    throw new Error("YouTube no devolvió el id del video subido.");
  }
  return {
    externalId: videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export const youtubeProvider: Provider = {
  platform: "youtube",
  authorizeUrl: youtubeAuthorizeUrl,
  exchangeCode: youtubeExchangeCode,
  refreshToken: youtubeRefreshToken,
  getAccountInfo: youtubeAccountInfo,
  publish: publishYoutube,
};

export function youtubeConfigured(): boolean {
  return Boolean(getEnv("YOUTUBE_CLIENT_ID") && getEnv("YOUTUBE_CLIENT_SECRET"));
}
