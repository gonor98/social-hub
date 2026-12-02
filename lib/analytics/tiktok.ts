// lib/analytics/tiktok.ts — TikTok APIs oficiales (Display + Research).
//
// Qué hace de verdad: métricas básicas de video (vistas, likes, comentarios,
// compartidos) con la TikTok Display API (v2/video/list) y datos de usuario
// con v2/user/info. NO hace scraping de tiktok.com: viola los términos y
// los datos salen bloqueados.
//
// LÍMITES REALES DE LA API DE TIKTOK (documentados, no es un fallo del Hub):
//   - Display API: solo devuelve los videos que EL USUARIO autorizó al
//     conectar la cuenta (alcance video.list) y solo métricas públicas de
//     esos videos. No da alcance, ni impresiones, ni retención, ni
//     demografía de audiencia.
//   - Research API: es solo para investigación aprobada por TikTok (solicitud
//     aparte, uso no comercial); da datos agregados de videos públicos, NO
//     métricas privadas de la cuenta de Gonzalo. No se usa en la v1.
//   - Content Posting API (la de publicar) es otro permiso aparte.
//   - Los tokens duran 24 h (access) y hay que refrescarlos con el refresh
//     token; sin refresco la fuente se marca como faltante.
//
// Credenciales: el access token llega por OAuth y se guarda CIFRADO en
// social_accounts (lib/crypto.ts); esta función recibe el token ya
// descifrado. TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET solo sirven para el
// flujo OAuth, no para leer métricas directamente.

export interface TikTokVideoMetrics {
  videoId: string;
  title: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
}

export interface TikTokAccountMetrics {
  openId: string;
  displayName: string;
  followerCount: number | null;
  followingCount: number | null;
  likesCount: number | null;
  videoCount: number | null;
  videos: TikTokVideoMetrics[];
}

const TIKTOK_BASE = "https://open.tiktokapis.com/v2";

interface TikTokApiError {
  error?: { code?: string; message?: string };
}

async function tiktokGet<T>(
  path: string,
  accessToken: string
): Promise<T & TikTokApiError> {
  const res = await fetch(`${TIKTOK_BASE}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json()) as T & TikTokApiError;
  if (!res.ok || (data.error && data.error.code !== "ok")) {
    throw new Error(
      `TikTok API devolvió ${data.error?.message ?? `HTTP ${res.status}`} (código ${data.error?.code ?? "?"}). Revisa el token OAuth y el alcance video.list.`
    );
  }
  return data;
}

/**
 * Métricas básicas de la cuenta de TikTok: seguidores y videos autorizados
 * con sus vistas/likes/comentarios/compartidos.
 * Sin token válido lanza Error (se reporta como fuente faltante).
 */
export async function fetchTikTokMetrics(
  accessToken: string
): Promise<TikTokAccountMetrics> {
  if (!accessToken) {
    throw new Error(
      "Falta el token de TikTok: conecta la cuenta por OAuth (alcance video.list)."
    );
  }
  const userRes = await tiktokGet<{
    data?: {
      user?: {
        open_id?: string;
        display_name?: string;
        follower_count?: number;
        following_count?: number;
        likes_count?: number;
        video_count?: number;
      };
    };
  }>(`/user/info/?fields=open_id,display_name,follower_count,following_count,likes_count,video_count`, accessToken);

  const videosRes = await fetch(`${TIKTOK_BASE}/video/list/`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      max_count: 20,
      fields:
        "id,title,view_count,like_count,comment_count,share_count",
    }),
  });
  const videosData = (await videosRes.json()) as {
    data?: {
      videos?: {
        id?: string;
        title?: string;
        view_count?: number;
        like_count?: number;
        comment_count?: number;
        share_count?: number;
      }[];
    };
    error?: { code?: string; message?: string };
  };
  if (!videosRes.ok || (videosData.error && videosData.error.code !== "ok")) {
    throw new Error(
      `TikTok API (video/list) devolvió ${videosData.error?.message ?? `HTTP ${videosRes.status}`}.`
    );
  }

  const user = userRes.data?.user;
  return {
    openId: user?.open_id ?? "",
    displayName: user?.display_name ?? "",
    followerCount: user?.follower_count ?? null,
    followingCount: user?.following_count ?? null,
    likesCount: user?.likes_count ?? null,
    videoCount: user?.video_count ?? null,
    videos: (videosData.data?.videos ?? []).map((v) => ({
      videoId: v.id ?? "",
      title: v.title ?? "",
      views: v.view_count ?? 0,
      likes: v.like_count ?? 0,
      comments: v.comment_count ?? 0,
      shares: v.share_count ?? 0,
    })),
  };
}
