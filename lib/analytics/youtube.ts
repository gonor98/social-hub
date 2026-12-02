// lib/analytics/youtube.ts — YouTube Analytics API v2 + Data API v3.
//
// Qué hace de verdad: vistas, tiempo de visualización y suscriptores
// ganados/perdidos de un canal con la YouTube Analytics API oficial, más el
// total de suscriptores con la Data API. La Analytics API solo se puede
// consultar con OAuth del DUEÑO del canal (o con acceso concedido): una
// API key NO basta para métricas del canal propio.
//
// HONESTIDAD: la retención por segundo (curva de retención absoluta) NO la
// da ninguna API pública. Solo existe en YouTube Studio del dueño del canal.
// Aquí solo se exponen vistas, watch time y suscriptores; el "proxy de
// retención" vive en lib/youtube-lab.ts y se marca siempre como proxy.
//
// Credenciales que exige de Gonzalo:
//   - YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET: credenciales OAuth del
//     proyecto de Google Cloud con YouTube Data API v3 y YouTube Analytics
//     API habilitadas.
//   - YOUTUBE_REFRESH_TOKEN: refresh token OAuth del dueño del canal
//     (alcances youtube.readonly + yt-analytics.readonly). Solo Gonzalo
//     puede generarlo con el flujo OAuth. Esta variable NO está en
//     .env.example de la v1: añádela manualmente en Vercel.
//   - El canal: se toma de la cuenta de YouTube conectada en social_accounts
//     (external_id = ID del canal) o se pasa explícito.

import { google } from "googleapis";
import { getEnv } from "../env";

export interface YouTubeChannelMetrics {
  channelId: string;
  startDate: string;
  endDate: string;
  views: number;
  watchTimeMinutes: number;
  subscribersGained: number;
  subscribersLost: number;
  subscribersNet: number;
  subscribersTotal: number | null;
  byDay: {
    date: string;
    views: number;
    watchTimeMinutes: number;
    subscribersGained: number;
    subscribersLost: number;
  }[];
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function getOAuthClient() {
  const clientId = getEnv("YOUTUBE_CLIENT_ID");
  const clientSecret = getEnv("YOUTUBE_CLIENT_SECRET");
  const refreshToken = getEnv("YOUTUBE_REFRESH_TOKEN");
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Faltan credenciales de YouTube: define YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET y YOUTUBE_REFRESH_TOKEN (OAuth del dueño del canal, alcances youtube.readonly y yt-analytics.readonly)."
    );
  }
  const oauth2 = new google.auth.OAuth2(clientId, clientSecret);
  oauth2.setCredentials({ refresh_token: refreshToken });
  return oauth2;
}

/**
 * Vistas, watch time y suscriptores de los últimos `days` días.
 * Lanza Error si falta credencial o el dueño no autorizó el acceso.
 * Nunca devuelve cifras inventadas.
 */
export async function fetchYouTubeChannelMetrics(
  channelId: string,
  days = 30
): Promise<YouTubeChannelMetrics> {
  if (!channelId) {
    throw new Error(
      "Falta el ID del canal de YouTube: conecta la cuenta de YouTube por OAuth o pasa el channelId."
    );
  }
  const auth = getOAuthClient();
  const analytics = google.youtubeAnalytics({ version: "v2", auth });
  const youtube = google.youtube({ version: "v3", auth });

  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - (days - 1));
  const startDate = isoDate(start);
  const endDate = isoDate(end);

  const [report, channel] = await Promise.all([
    analytics.reports.query({
      ids: `channel==${channelId}`,
      startDate,
      endDate,
      metrics:
        "views,estimatedMinutesWatched,subscribersGained,subscribersLost",
      dimensions: "day",
      sort: "day",
    }),
    youtube.channels.list({
      part: ["statistics"],
      id: [channelId],
    }),
  ]);

  // rows: [día, vistas, minutos vistos, suscriptores ganados, perdidos].
  const byDay = (report.data.rows ?? []).map((row) => ({
    date: String(row[0] ?? ""),
    views: Number(row[1] ?? 0),
    watchTimeMinutes: Number(row[2] ?? 0),
    subscribersGained: Number(row[3] ?? 0),
    subscribersLost: Number(row[4] ?? 0),
  }));

  const subscribersTotalRaw =
    channel.data.items?.[0]?.statistics?.subscriberCount;
  const gained = byDay.reduce((a, r) => a + r.subscribersGained, 0);
  const lost = byDay.reduce((a, r) => a + r.subscribersLost, 0);

  return {
    channelId,
    startDate,
    endDate,
    views: byDay.reduce((a, r) => a + r.views, 0),
    watchTimeMinutes: byDay.reduce((a, r) => a + r.watchTimeMinutes, 0),
    subscribersGained: gained,
    subscribersLost: lost,
    subscribersNet: gained - lost,
    subscribersTotal: subscribersTotalRaw ? Number(subscribersTotalRaw) : null,
    byDay,
  };
}
