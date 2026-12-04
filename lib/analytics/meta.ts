// lib/analytics/meta.ts — Meta Marketing API (Graph API v27.0, ver lib/meta-graph.ts).
//
// Qué hace de verdad: lee insights de páginas de Facebook, cuentas de
// Instagram y gasto de anuncios con la Graph API oficial. NO hace scraping
// de facebook.com ni instagram.com: eso viola los términos de Meta y los
// datos salen bloqueados o falsos.
//
// Permisos y revisión de app (esto lo tiene que hacer Gonzalo en
// developers.facebook.com):
//   - read_insights: leer insights de páginas y cuentas de IG.
//   - ads_read: leer gasto e impresiones de anuncios.
//   - pages_read_engagement / instagram_basic: datos básicos de página/IG.
//   Los permisos en modo desarrollo solo funcionan para usuarios con rol en
//   la app; para leer cuentas de clientes hace falta REVISIÓN DE APP
//   aprobada por Meta. Sin revisión, la API responde 403 (#200) y aquí se
//   reporta como fuente faltante, nunca como ceros.
//
// Credenciales: NO van en variables de entorno. El access token de cada
// cuenta llega por OAuth y se guarda CIFRADO en social_accounts
// (lib/crypto.ts); estas funciones reciben el token ya descifrado. El
// agregador (lib/analytics/index.ts) es quien lo descifra desde la BD.
// META_APP_ID / META_APP_SECRET solo sirven para el flujo OAuth, no para
// leer insights directamente.
import { metaGraphBase } from "../meta-graph";

// Métricas al día con v27 (dic-2026): en páginas, page_impressions → page_media_view
// y page_reach → page_total_media_view_unique; en Instagram, impressions →
// views (solo total_value) y profile_views ya no existe (se usa profile_links_taps).
// Fuentes: developers.facebook.com/documentation/pages-api/platforminsights/page/deprecated-metrics
// y .../instagram-platform/api-reference/instagram-user/insights.
const GRAPH_BASE = metaGraphBase();

export interface MetaMetrics {
  /** ID de la página, cuenta de IG o cuenta publicitaria consultada. */
  objectId: string;
  kind: "page" | "instagram" | "ad_account";
  reach: number | null;
  impressions: number | null;
  clicks: number | null;
  spend: number | null; // En la moneda de la cuenta publicitaria.
  followers: number | null;
}

interface GraphErrorBody {
  error?: { message?: string; code?: number; error_subcode?: number };
}

async function graphGet<T>(path: string, accessToken: string): Promise<T> {
  const sep = path.includes("?") ? "&" : "?";
  const res = await fetch(
    `${GRAPH_BASE}${path}${sep}access_token=${encodeURIComponent(accessToken)}`
  );
  const data = (await res.json()) as T & GraphErrorBody;
  if (!res.ok || data.error) {
    throw new Error(
      `Meta Graph API devolvió ${data.error?.message ?? `HTTP ${res.status}`} (código ${data.error?.code ?? "?"}). Revisa permisos (read_insights / ads_read) y la revisión de app.`
    );
  }
  return data;
}

export interface InsightEntry {
  name?: string;
  values?: { value?: number }[];
  total_value?: { value?: number };
}

/**
 * Valor de un insight: suma la serie diaria ([{value}]) o toma el total
 * (`total_value.value`, que es lo que regresan las métricas nuevas de IG).
 */
export function sumInsightValues(data: InsightEntry[] | undefined, name: string): number | null {
  const metric = (data ?? []).find((m) => m.name === name);
  if (!metric) return null;
  if (typeof metric.total_value?.value === "number") return metric.total_value.value;
  return metric.values?.reduce((a, v) => a + (v.value ?? 0), 0) ?? null;
}

/** Rango since/until en segundos Unix para los últimos `days` días (IG acepta hasta 30). */
export function insightRange(days: number, now = Date.now()): { since: number; until: number } {
  const d = Math.min(Math.max(Math.round(days), 1), 30);
  const until = Math.floor(now / 1000);
  return { since: until - d * 86400, until };
}

/**
 * Insights de una página de Facebook (alcance, impresiones, seguidores).
 * `pageId` es el ID numérico de la página; `accessToken` es el token de
 * página con read_insights.
 */
export async function fetchMetaPageInsights(
  pageId: string,
  accessToken: string,
  days = 30
): Promise<MetaMetrics> {
  if (!accessToken) {
    throw new Error(
      "Falta el token de Meta: conecta la página de Facebook por OAuth (permiso read_insights)."
    );
  }
  const insights = await graphGet<{ data?: InsightEntry[] }>(
    `/${pageId}/insights?metric=page_media_view,page_total_media_view_unique&period=day&date_preset=last_${days}d`,
    accessToken
  );
  const page = await graphGet<{ followers_count?: number; fan_count?: number }>(
    `/${pageId}?fields=followers_count,fan_count`,
    accessToken
  );
  return {
    objectId: pageId,
    kind: "page",
    reach: sumInsightValues(insights.data, "page_total_media_view_unique"),
    // "impressions" ahora son visualizaciones (views) de Meta.
    impressions: sumInsightValues(insights.data, "page_media_view"),
    clicks: null, // La API de página no da clics totales; están en ads.
    spend: null,
    followers: page.followers_count ?? page.fan_count ?? null,
  };
}

/**
 * Insights de una cuenta de Instagram (alcance, impresiones, seguidores).
 * `igUserId` es el ID de la cuenta profesional de IG; requiere
 * read_insights. La métrica `reach` solo existe en cuentas profesionales.
 */
export async function fetchInstagramInsights(
  igUserId: string,
  accessToken: string,
  days = 30
): Promise<MetaMetrics> {
  if (!accessToken) {
    throw new Error(
      "Falta el token de Meta: conecta la cuenta de Instagram por OAuth (permiso read_insights)."
    );
  }
  const { since, until } = insightRange(days);
  const insights = await graphGet<{ data?: InsightEntry[] }>(
    `/${igUserId}/insights?metric=reach,views,profile_links_taps&period=day&metric_type=total_value&since=${since}&until=${until}`,
    accessToken
  );
  const user = await graphGet<{ followers_count?: number }>(
    `/${igUserId}?fields=followers_count`,
    accessToken
  );
  return {
    objectId: igUserId,
    kind: "instagram",
    reach: sumInsightValues(insights.data, "reach"),
    // "impressions" ahora son visualizaciones (views) de Meta.
    impressions: sumInsightValues(insights.data, "views"),
    clicks: sumInsightValues(insights.data, "profile_links_taps"),
    spend: null,
    followers: user.followers_count ?? null,
  };
}

/**
 * Gasto e impresiones de una cuenta publicitaria (`act_<ID>`).
 * Requiere ads_read. El gasto sale en la moneda de la cuenta.
 */
export async function fetchMetaAdInsights(
  adAccountId: string,
  accessToken: string,
  days = 30
): Promise<MetaMetrics> {
  if (!accessToken) {
    throw new Error(
      "Falta el token de Meta: conecta la cuenta publicitaria por OAuth (permiso ads_read)."
    );
  }
  const account = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;
  const insights = await graphGet<{
    data?: {
      spend?: string;
      impressions?: string;
      clicks?: string;
      reach?: string;
    }[];
  }>(
    `/${account}/insights?fields=spend,impressions,clicks,reach&date_preset=last_${days}d&level=account`,
    accessToken
  );
  const row = insights.data?.[0];
  return {
    objectId: account,
    kind: "ad_account",
    reach: row?.reach ? Number(row.reach) : null,
    impressions: row?.impressions ? Number(row.impressions) : null,
    clicks: row?.clicks ? Number(row.clicks) : null,
    spend: row?.spend ? Number(row.spend) : null,
    followers: null,
  };
}
