// Conector Meta (Instagram + Facebook) — Graph API.
// Límites reales, documentados:
// - Instagram: solo cuentas Business/Creator vinculadas a una Página de
//   Facebook. La publicación es en dos pasos: crear contenedor de medios y
//   luego publicarlo. Las imágenes y videos deben estar en una URL pública
//   (https) accesible por Meta; no se suben bytes directamente en v1.
// - Stories: la Graph API NO permite publicar historias directamente en v1.
//   Los posts con kind="story" se devuelven como manuales (ver publish()).
// - Reels: media_type=REELS, video vertical recomendado 9:16, máx. 90 s en
//   la mayoría de cuentas; el contenedor puede tardar en procesarse.
// - Carrusel: máx. 10 imágenes; cada hijo es su propio contenedor.
// - Facebook: se publica en la Página (no en perfil personal) con el token
//   de página obtenido desde el token de usuario de larga duración.
// - Revisión de app: instagram_content_publish y pages_manage_posts exigen
//   revisión de Meta (App Review) para uso en producción; en modo desarrollo
//   solo funcionan cuentas con rol en la app (tester/developer).
// - Tokens: el token de usuario de corta duración se cambia por uno de larga
//   duración (60 días). No hay refresh token en Meta: el refresco es
//   re-intercambiar el token de larga duración vigente antes de que caduque.

import { getEnv, requireEnv } from "../env";
import { metaGraphBase, metaOAuthDialog } from "../meta-graph";
import type {
  AccountInfo,
  AuthorizeResult,
  Provider,
  PublishInput,
  PublishResult,
  TokenSet,
} from "./index";

// Versión de Graph API en lib/meta-graph.ts (v27.0; v21.0 se elimina el 21-ene-2027).
const GRAPH_BASE = metaGraphBase();
const OAUTH_BASE = metaOAuthDialog();

export const META_SCOPES = [
  "instagram_basic",
  "instagram_content_publish",
  "pages_read_engagement",
  "pages_manage_posts",
];

function appId(): string {
  return requireEnv("META_APP_ID");
}

function appSecret(): string {
  return requireEnv("META_APP_SECRET");
}

/** Extrae el mensaje de error de la Graph API sin exponer tokens. */
async function graphError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {
      error?: { message?: string; code?: number; type?: string };
    };
    if (data.error?.message) {
      return `Meta Graph API (${data.error.code ?? "?"}): ${data.error.message}`;
    }
  } catch {
    // Sin cuerpo JSON: se usa el estado HTTP.
  }
  return `Meta Graph API: HTTP ${res.status}`;
}

async function graphGet<T>(
  path: string,
  accessToken: string,
  params: Record<string, string> = {}
): Promise<T> {
  const qs = new URLSearchParams({ access_token: accessToken, ...params });
  const res = await fetch(`${GRAPH_BASE}${path}?${qs.toString()}`);
  if (!res.ok) throw new Error(await graphError(res));
  return (await res.json()) as T;
}

async function graphPost<T>(
  path: string,
  accessToken: string,
  body: Record<string, string>
): Promise<T> {
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ access_token: accessToken, ...body }),
  });
  if (!res.ok) throw new Error(await graphError(res));
  return (await res.json()) as T;
}

export function metaAuthorizeUrl(
  state: string,
  redirectUri: string
): AuthorizeResult {
  const qs = new URLSearchParams({
    client_id: appId(),
    redirect_uri: redirectUri,
    state,
    scope: META_SCOPES.join(","),
    response_type: "code",
  });
  return { url: `${OAUTH_BASE}?${qs.toString()}` };
}

/** Intercambia el código por token corto y luego por token de larga duración. */
export async function metaExchangeCode(
  code: string,
  redirectUri: string
): Promise<TokenSet> {
  const shortQs = new URLSearchParams({
    client_id: appId(),
    client_secret: appSecret(),
    redirect_uri: redirectUri,
    code,
  });
  const shortRes = await fetch(
    `${GRAPH_BASE}/oauth/access_token?${shortQs.toString()}`
  );
  if (!shortRes.ok) throw new Error(await graphError(shortRes));
  const short = (await shortRes.json()) as {
    access_token: string;
    expires_in?: number;
  };

  // Token de larga duración (60 días). Sin refresh token en Meta.
  const longQs = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: appId(),
    client_secret: appSecret(),
    fb_exchange_token: short.access_token,
  });
  const longRes = await fetch(
    `${GRAPH_BASE}/oauth/access_token?${longQs.toString()}`
  );
  if (!longRes.ok) throw new Error(await graphError(longRes));
  const long = (await longRes.json()) as {
    access_token: string;
    expires_in?: number;
  };
  return {
    accessToken: long.access_token,
    expiresInSeconds: long.expires_in ?? 60 * 24 * 60 * 60,
    scopes: META_SCOPES,
  };
}

/**
 * Refresca un token de larga duración vigente. Meta no usa refresh tokens:
 * se re-intercambia el token actual antes de que caduque. Si ya caducó,
 * Gonzalo debe reconectar la cuenta desde /cuentas.
 */
export async function metaRefreshToken(accessToken: string): Promise<TokenSet> {
  const qs = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: appId(),
    client_secret: appSecret(),
    fb_exchange_token: accessToken,
  });
  const res = await fetch(`${GRAPH_BASE}/oauth/access_token?${qs.toString()}`);
  if (!res.ok) throw new Error(await graphError(res));
  const data = (await res.json()) as {
    access_token: string;
    expires_in?: number;
  };
  return {
    accessToken: data.access_token,
    expiresInSeconds: data.expires_in ?? 60 * 24 * 60 * 60,
    scopes: META_SCOPES,
  };
}

interface PageEntry {
  id: string;
  name: string;
  access_token: string;
  instagram_business_account?: { id: string };
}

async function listPages(accessToken: string): Promise<PageEntry[]> {
  const data = await graphGet<{ data: PageEntry[] }>(
    "/me/accounts",
    accessToken,
    { fields: "id,name,access_token,instagram_business_account" }
  );
  return data.data ?? [];
}

/** Página + cuenta de Instagram Business vinculada a ella. */
async function findInstagramAccount(
  accessToken: string
): Promise<{ page: PageEntry; igUserId: string }> {
  const pages = await listPages(accessToken);
  for (const page of pages) {
    if (page.instagram_business_account?.id) {
      return { page, igUserId: page.instagram_business_account.id };
    }
  }
  throw new Error(
    "No se encontró una cuenta de Instagram Business vinculada a una Página de Facebook en esta cuenta. Vincula la cuenta de Instagram (Business/Creator) a una Página desde Meta Business Suite e inténtalo de nuevo."
  );
}

export async function instagramAccountInfo(
  accessToken: string
): Promise<AccountInfo> {
  const { igUserId } = await findInstagramAccount(accessToken);
  const ig = await graphGet<{ username?: string; name?: string }>(
    `/${igUserId}`,
    accessToken,
    { fields: "username,name" }
  );
  return {
    externalId: igUserId,
    displayName: ig.name ?? ig.username ?? igUserId,
    handle: ig.username ? `@${ig.username}` : igUserId,
    scopes: META_SCOPES,
  };
}

export async function facebookAccountInfo(
  accessToken: string
): Promise<AccountInfo> {
  const pages = await listPages(accessToken);
  if (pages.length === 0) {
    throw new Error(
      "Esta cuenta de Meta no administra ninguna Página de Facebook. Crea o reclama una Página y vuelve a conectar."
    );
  }
  const page = pages[0];
  return {
    externalId: page.id,
    displayName: page.name,
    handle: page.name,
    scopes: META_SCOPES,
  };
}

/** Espera a que un contenedor de medios de Instagram esté FINISHED. */
async function waitForContainer(
  creationId: string,
  accessToken: string
): Promise<void> {
  // Límite de espera: ~60 s (10 intentos x 6 s). En serverless de Vercel
  // (plan gratuito, 10 s por invocación en Hobby) un video largo puede no
  // terminar a tiempo: en ese caso el post queda en failed con el mensaje
  // y se reintenta desde la cola.
  for (let i = 0; i < 10; i++) {
    const status = await graphGet<{ status_code?: string }>(
      `/${creationId}`,
      accessToken,
      { fields: "status_code" }
    );
    if (status.status_code === "FINISHED") return;
    if (status.status_code === "ERROR") {
      throw new Error(
        `Instagram rechazó el medio (contenedor ${creationId} en estado ERROR). Revisa formato, tamaño y que la URL sea pública.`
      );
    }
    await new Promise((r) => setTimeout(r, 6000));
  }
  throw new Error(
    `Instagram sigue procesando el medio (contenedor ${creationId}). Vuelve a intentarlo desde la cola en unos minutos.`
  );
}

async function publishInstagram(input: PublishInput): Promise<PublishResult> {
  const { accessToken } = input;
  const { igUserId } = await findInstagramAccount(accessToken);

  // Stories: la Graph API no permite publicarlas directamente en v1.
  if (input.kind === "story") {
    return {
      externalId: "",
      manual: true,
      manualSteps: [
        "Instagram no permite publicar historias desde la Graph API en v1.",
        "Pasos manuales: abre Instagram en el móvil, crea la historia con la imagen/video y el texto del post, y publícala.",
        "Después marca el post como publicado manualmente en Social Hub (o elimínalo de la cola).",
      ],
    };
  }

  const images = input.media.filter((m) => m.type === "image");
  const videos = input.media.filter((m) => m.type === "video");

  if (images.length === 0 && videos.length === 0) {
    throw new Error(
      "Instagram exige al menos una imagen o un video con URL pública."
    );
  }
  if (videos.length > 1 || (videos.length === 1 && images.length > 0)) {
    throw new Error(
      "Instagram v1: un post lleva un solo video (reel) o solo imágenes (foto/carrusel). Mezclar video e imágenes no está soportado."
    );
  }

  let creationId: string;
  if (videos.length === 1) {
    // Reel (también cubre kind=video y kind=short en Instagram).
    const created = await graphPost<{ id: string }>(
      `/${igUserId}/media`,
      accessToken,
      {
        media_type: "REELS",
        video_url: videos[0].url,
        caption: input.text,
      }
    );
    creationId = created.id;
  } else if (images.length === 1) {
    const created = await graphPost<{ id: string }>(
      `/${igUserId}/media`,
      accessToken,
      { image_url: images[0].url, caption: input.text }
    );
    creationId = created.id;
  } else {
    // Carrusel: máx. 10 imágenes.
    if (images.length > 10) {
      throw new Error("Instagram permite como máximo 10 imágenes por carrusel.");
    }
    const children: string[] = [];
    for (const img of images) {
      const child = await graphPost<{ id: string }>(
        `/${igUserId}/media`,
        accessToken,
        { image_url: img.url, is_carousel_item: "true" }
      );
      children.push(child.id);
    }
    const created = await graphPost<{ id: string }>(
      `/${igUserId}/media`,
      accessToken,
      {
        media_type: "CAROUSEL",
        caption: input.text,
        children: children.join(","),
      }
    );
    creationId = created.id;
  }

  await waitForContainer(creationId, accessToken);
  const published = await graphPost<{ id: string }>(
    `/${igUserId}/media_publish`,
    accessToken,
    { creation_id: creationId }
  );
  return {
    externalId: published.id,
    url: `https://www.instagram.com/p/${published.id}/`,
  };
}

async function publishFacebook(input: PublishInput): Promise<PublishResult> {
  const { accessToken } = input;
  const pages = await listPages(accessToken);
  if (pages.length === 0) {
    throw new Error("Esta cuenta de Meta no administra ninguna Página de Facebook.");
  }
  // Si la cuenta guardada tiene external_id de página, usarla; si no, la primera.
  const page =
    pages.find((p) => p.id === input.accountExternalId) ?? pages[0];
  const pageToken = page.access_token;

  const images = input.media.filter((m) => m.type === "image");
  const videos = input.media.filter((m) => m.type === "video");

  if (videos.length > 0) {
    // Video en la Página. La Graph API acepta file_url para videos públicos.
    const posted = await graphPost<{ id: string }>(
      `/${page.id}/videos`,
      pageToken,
      {
        file_url: videos[0].url,
        description: input.text,
      }
    );
    return { externalId: posted.id };
  }

  if (images.length === 1) {
    const posted = await graphPost<{ id: string }>(
      `/${page.id}/photos`,
      pageToken,
      { url: images[0].url, caption: input.text }
    );
    return { externalId: posted.id };
  }

  if (images.length > 1) {
    // Varias fotos: se suben sin publicar y luego se crea el post con
    // attached_media. Límite práctico de Facebook: 10 fotos por post.
    const mediaIds: string[] = [];
    for (const img of images.slice(0, 10)) {
      const up = await graphPost<{ id: string }>(
        `/${page.id}/photos`,
        pageToken,
        { url: img.url, published: "false" }
      );
      mediaIds.push(up.id);
    }
    const body: Record<string, string> = { message: input.text };
    mediaIds.forEach((id, i) => {
      body[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id });
    });
    const posted = await graphPost<{ id: string }>(
      `/${page.id}/feed`,
      pageToken,
      body
    );
    return { externalId: posted.id };
  }

  const posted = await graphPost<{ id: string }>(
    `/${page.id}/feed`,
    pageToken,
    { message: input.text }
  );
  return { externalId: posted.id };
}

export const instagramProvider: Provider = {
  platform: "instagram",
  authorizeUrl: metaAuthorizeUrl,
  exchangeCode: metaExchangeCode,
  // Meta no devuelve refresh token: el "refresco" re-intercambia el token
  // de larga duración vigente. publish.ts pasa el access token actual.
  refreshToken: async (_refreshToken: string) => {
    throw new Error(
      "Meta no usa refresh tokens. Reconecta la cuenta desde /cuentas antes de que caduque el token de 60 días."
    );
  },
  getAccountInfo: instagramAccountInfo,
  publish: publishInstagram,
};

export const facebookProvider: Provider = {
  platform: "facebook",
  authorizeUrl: metaAuthorizeUrl,
  exchangeCode: metaExchangeCode,
  refreshToken: async (_refreshToken: string) => {
    throw new Error(
      "Meta no usa refresh tokens. Reconecta la cuenta desde /cuentas antes de que caduque el token de 60 días."
    );
  },
  getAccountInfo: facebookAccountInfo,
  publish: publishFacebook,
};

/** Refresco del token de larga duración (usado por la ruta de cuentas). */
export async function refreshLongLivedToken(
  accessToken: string
): Promise<TokenSet> {
  return metaRefreshToken(accessToken);
}

export function metaAppConfigured(): boolean {
  return Boolean(getEnv("META_APP_ID") && getEnv("META_APP_SECRET"));
}
