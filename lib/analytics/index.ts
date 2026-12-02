// lib/analytics/index.ts — Agregador de analítica por marca.
//
// Junta todas las fuentes (GA4, Google Ads, Meta, YouTube, TikTok), guarda
// un metric_snapshot por plataforma y día en Postgres y devuelve un resumen
// que dice QUÉ fuente falta y por qué. Regla de oro: una fuente sin
// credencial o sin cuenta conectada se reporta como faltante; NUNCA se
// guarda un cero inventado como si fuera una medición real. Cada fuente se
// consulta UNA sola vez por sincronización.
//
// NOTA — Datadog NO es parte de este módulo: Datadog mide solo la salud del
// propio sistema (infraestructura), no métricas sociales, y lo documenta
// otro trabajador. Aquí no se consulta Datadog.
//
// Fuentes por marca (v1):
//   - GA4 y Google Ads son globales por entorno (una propiedad / una cuenta
//     de cliente); se atribuyen a la marca pedida pero el dato es el mismo
//     para todas las marcas hasta que exista un mapa marca → propiedad.
//   - Meta, YouTube y TikTok se resuelven por la cuenta conectada de esa
//     marca en social_accounts (external_id + token cifrado).

import { randomUUID } from "crypto";
import { getSql, dbConfigured } from "../db";
import { decryptToken } from "../crypto";
import { getEnv } from "../env";
import type { MetricSnapshot, Platform } from "../types";
import { fetchGA4Metrics } from "./ga4";
import { fetchGoogleAdsMetrics } from "./google-ads";
import {
  fetchMetaPageInsights,
  fetchInstagramInsights,
  fetchMetaAdInsights,
} from "./meta";
import { fetchYouTubeChannelMetrics } from "./youtube";
import { fetchTikTokMetrics } from "./tiktok";

export type AnalyticsSourceId =
  | "google_analytics"
  | "google_ads"
  | "instagram"
  | "facebook"
  | "youtube"
  | "tiktok";

export interface AnalyticsSourceStatus {
  source: AnalyticsSourceId;
  ok: boolean;
  /** Motivo en español cuando ok=false (credencial, cuenta, permiso…). */
  missingReason: string | null;
  /** Resumen de lo medido cuando ok=true. */
  summary: string | null;
}

export interface AnalyticsSummary {
  brandId: string;
  date: string; // YYYY-MM-DD del snapshot.
  saved: number; // Snapshots guardados en metric_snapshots.
  sources: AnalyticsSourceStatus[];
  /** Fuentes que faltaron, en una línea cada una. */
  missing: string[];
  snapshots: MetricSnapshot[];
}

interface ConnectedAccount {
  platform: string;
  external_id: string;
  encrypted_access_token: string | null;
}

type SnapshotFields = Partial<
  Pick<
    MetricSnapshot,
    "followers" | "reach" | "impressions" | "clicks" | "spend_mxn" | "source"
  >
>;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Lee las cuentas conectadas de la marca (si hay BD). */
async function getAccounts(brandId: string): Promise<ConnectedAccount[]> {
  const sql = getSql();
  if (!sql) return [];
  const rows = (await sql`
    SELECT platform, external_id, encrypted_access_token
    FROM social_accounts
    WHERE brand_id = ${brandId} AND status = 'connected'
  `) as unknown as ConnectedAccount[];
  return rows;
}

function accountFor(
  accounts: ConnectedAccount[],
  platform: Platform
): ConnectedAccount | undefined {
  return accounts.find((a) => a.platform === platform);
}

/** Descifra el token de una cuenta; null si no hay token o falla. */
function tokenOf(account: ConnectedAccount | undefined): string | null {
  if (!account?.encrypted_access_token) return null;
  try {
    return decryptToken(account.encrypted_access_token);
  } catch {
    return null;
  }
}

async function saveSnapshot(
  brandId: string,
  platform: MetricSnapshot["platform"],
  date: string,
  fields: SnapshotFields
): Promise<MetricSnapshot | null> {
  const sql = getSql();
  if (!sql) return null;
  const id = randomUUID();
  const rows = (await sql`
    INSERT INTO metric_snapshots
      (id, brand_id, platform, date, followers, reach, impressions, clicks, spend_mxn, source)
    VALUES (
      ${id}, ${brandId}, ${platform}, ${date},
      ${fields.followers ?? null}, ${fields.reach ?? null},
      ${fields.impressions ?? null}, ${fields.clicks ?? null},
      ${fields.spend_mxn ?? null}, ${fields.source ?? ""}
    )
    ON CONFLICT (brand_id, platform, date) DO UPDATE SET
      followers = EXCLUDED.followers,
      reach = EXCLUDED.reach,
      impressions = EXCLUDED.impressions,
      clicks = EXCLUDED.clicks,
      spend_mxn = EXCLUDED.spend_mxn,
      source = EXCLUDED.source
    RETURNING id, brand_id, platform, date, followers, reach, impressions, clicks, spend_mxn, source
  `) as unknown as MetricSnapshot[];
  return rows[0] ?? null;
}

/**
 * Ejecuta UNA fuente: la consulta una vez, guarda el snapshot si hay BD y
 * devuelve su estado. Un fallo en una fuente no tumba las demás.
 */
async function runSource(
  source: AnalyticsSourceId,
  brandId: string,
  date: string,
  work: () => Promise<{ summary: string; fields: SnapshotFields }>
): Promise<{ status: AnalyticsSourceStatus; snapshot: MetricSnapshot | null }> {
  try {
    const { summary, fields } = await work();
    const snapshot = await saveSnapshot(brandId, source, date, fields);
    return {
      status: { source, ok: true, missingReason: null, summary },
      snapshot,
    };
  } catch (e) {
    return {
      status: {
        source,
        ok: false,
        missingReason:
          e instanceof Error ? e.message : "Error desconocido en la fuente.",
        summary: null,
      },
      snapshot: null,
    };
  }
}

/**
 * Sincroniza todas las fuentes para una marca, guarda snapshots y devuelve
 * el resumen con las fuentes que faltaron.
 */
export async function fetchAllAnalytics(
  brandId: string,
  days = 30
): Promise<AnalyticsSummary> {
  const date = today();
  const dbOk = dbConfigured();
  const accounts = dbOk ? await getAccounts(brandId) : [];
  const results: { status: AnalyticsSourceStatus; snapshot: MetricSnapshot | null }[] =
    [];

  // --- GA4 (global por entorno) ---
  results.push(
    await runSource("google_analytics", brandId, date, async () => {
      const propertyId = getEnv("GA4_PROPERTY_ID");
      if (!propertyId)
        throw new Error("Falta GA4_PROPERTY_ID en variables de entorno.");
      const m = await fetchGA4Metrics(propertyId, days);
      return {
        summary: `${m.sessions} sesiones, ${m.users} usuarios, ${m.conversions} conversiones en ${days} días.`,
        fields: {
          reach: m.users,
          clicks: m.sessions,
          source: `GA4 propiedad ${propertyId} (${days}d)`,
        },
      };
    })
  );

  // --- Google Ads (cliente 854-353-3447, global por entorno) ---
  results.push(
    await runSource("google_ads", brandId, date, async () => {
      const m = await fetchGoogleAdsMetrics(undefined, days);
      return {
        summary: `Gasto $${m.spend.toFixed(2)} (moneda de la cuenta), ${m.impressions} impresiones, ${m.clicks} clics, ${m.conversions} conversiones en ${days} días.`,
        fields: {
          impressions: m.impressions,
          clicks: m.clicks,
          spend_mxn: m.spend,
          source: `Google Ads ${m.customerId} (${days}d)`,
        },
      };
    })
  );

  // --- YouTube (cuenta conectada de la marca) ---
  results.push(
    await runSource("youtube", brandId, date, async () => {
      const acc = accountFor(accounts, "youtube");
      if (!acc)
        throw new Error(
          "Sin cuenta de YouTube conectada para esta marca (OAuth)."
        );
      const m = await fetchYouTubeChannelMetrics(acc.external_id, days);
      return {
        summary: `${m.views} vistas, ${m.watchTimeMinutes} min vistos, ${m.subscribersNet} suscriptores netos en ${days} días.`,
        fields: {
          followers: m.subscribersTotal,
          reach: m.views,
          source: `YouTube Analytics canal ${acc.external_id} (${days}d)`,
        },
      };
    })
  );

  // --- Instagram (cuenta conectada de la marca) ---
  results.push(
    await runSource("instagram", brandId, date, async () => {
      const acc = accountFor(accounts, "instagram");
      if (!acc)
        throw new Error(
          "Sin cuenta de Instagram conectada para esta marca (OAuth, permiso read_insights)."
        );
      const token = tokenOf(acc);
      if (!token)
        throw new Error(
          "La cuenta de Instagram no tiene token válido guardado; reconéctala por OAuth."
        );
      const m = await fetchInstagramInsights(acc.external_id, token, days);
      return {
        summary: `${m.followers ?? "?"} seguidores, ${m.reach ?? "?"} alcance, ${m.impressions ?? "?"} impresiones en ${days} días.`,
        fields: {
          followers: m.followers,
          reach: m.reach,
          impressions: m.impressions,
          clicks: m.clicks,
          source: `Meta Graph API IG ${acc.external_id} (${days}d)`,
        },
      };
    })
  );

  // --- Facebook (página conectada de la marca) ---
  results.push(
    await runSource("facebook", brandId, date, async () => {
      const acc = accountFor(accounts, "facebook");
      if (!acc)
        throw new Error(
          "Sin página de Facebook conectada para esta marca (OAuth, permiso read_insights)."
        );
      const token = tokenOf(acc);
      if (!token)
        throw new Error(
          "La página de Facebook no tiene token válido guardado; reconéctala por OAuth."
        );
      const m = await fetchMetaPageInsights(acc.external_id, token, days);
      return {
        summary: `${m.followers ?? "?"} seguidores, ${m.reach ?? "?"} alcance, ${m.impressions ?? "?"} impresiones en ${days} días.`,
        fields: {
          followers: m.followers,
          reach: m.reach,
          impressions: m.impressions,
          source: `Meta Graph API página ${acc.external_id} (${days}d)`,
        },
      };
    })
  );

  // --- TikTok (cuenta conectada de la marca) ---
  results.push(
    await runSource("tiktok", brandId, date, async () => {
      const acc = accountFor(accounts, "tiktok");
      if (!acc)
        throw new Error(
          "Sin cuenta de TikTok conectada para esta marca (OAuth, alcance video.list)."
        );
      const token = tokenOf(acc);
      if (!token)
        throw new Error(
          "La cuenta de TikTok no tiene token válido guardado; reconéctala por OAuth."
        );
      const m = await fetchTikTokMetrics(token);
      const views = m.videos.reduce((a, v) => a + v.views, 0);
      return {
        summary: `${m.followerCount ?? "?"} seguidores, ${views} vistas en los últimos ${m.videos.length} videos autorizados.`,
        fields: {
          followers: m.followerCount,
          reach: views,
          source: `TikTok Display API (${m.videos.length} videos)`,
        },
      };
    })
  );

  // --- Gasto de anuncios de Meta (opcional, solo si hay ad account) ---
  // Se guarda como segundo dato de la misma plataforma/día: actualiza el
  // snapshot de facebook con el gasto sin borrar alcance e impresiones.
  const adAccountId = getEnv("META_AD_ACCOUNT_ID");
  const metaToken = tokenOf(accountFor(accounts, "facebook"));
  if (adAccountId && metaToken && dbOk) {
    try {
      const ads = await fetchMetaAdInsights(adAccountId, metaToken, days);
      const sql = getSql();
      if (sql && ads.spend !== null) {
        await sql`
          UPDATE metric_snapshots
          SET spend_mxn = ${ads.spend},
              source = source || ' + Meta Ads ' || ${adAccountId}
          WHERE brand_id = ${brandId} AND platform = 'facebook' AND date = ${date}
        `;
      }
    } catch {
      // El gasto de Meta es opcional; si falla no se inventa cifra alguna.
    }
  }

  const sources = results.map((r) => r.status);
  const snapshots = results
    .map((r) => r.snapshot)
    .filter((s): s is MetricSnapshot => s !== null);
  const missing = sources
    .filter((s) => !s.ok)
    .map((s) => `${s.source}: ${s.missingReason ?? "sin datos"}`);
  if (!dbOk) {
    missing.unshift(
      "database: falta DATABASE_URL; no se guardó ningún snapshot."
    );
  }

  return {
    brandId,
    date,
    saved: snapshots.length,
    sources,
    missing,
    snapshots,
  };
}
