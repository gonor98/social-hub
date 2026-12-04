// GET /api/analytics?brand_id= — métricas guardadas + qué fuentes faltan.
//
// Devuelve los snapshots de metric_snapshots de la marca y, por cada fuente
// sin datos recientes o sin credencial, el motivo en español. Nunca inventa
// cifras: si no hay snapshots, la lista sale vacía y se explica por qué.

import { denyBrandAccess } from "@/lib/auth";
import { getSql, dbNotConfiguredResponse } from "@/lib/db";
import { getEnv } from "@/lib/env";
import type { MetricSnapshot } from "@/lib/types";

export async function GET(request: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  const { searchParams } = new URL(request.url);
  const brandId = searchParams.get("brand_id");
  const denied = await denyBrandAccess(request, brandId);
  if (denied) return denied;
  if (!brandId) {
    return Response.json(
      { error: "Falta brand_id en la query (?brand_id=...)." },
      { status: 400 }
    );
  }

  const snapshots = (await sql`
    SELECT id, brand_id, platform, date, followers, reach, impressions,
           clicks, spend_mxn, source
    FROM metric_snapshots
    WHERE brand_id = ${brandId}
    ORDER BY date DESC, platform ASC
    LIMIT 100
  `) as unknown as MetricSnapshot[];

  const platformsWithData = new Set(snapshots.map((s) => s.platform));
  const accounts = (await sql`
    SELECT platform FROM social_accounts
    WHERE brand_id = ${brandId} AND status = 'connected'
  `) as unknown as { platform: string }[];
  const connected = new Set(accounts.map((a) => a.platform));

  const missingSources: { source: string; reason: string }[] = [];
  if (!getEnv("GA4_PROPERTY_ID") || !getEnv("GA4_SERVICE_ACCOUNT_JSON")) {
    missingSources.push({
      source: "google_analytics",
      reason:
        "Faltan GA4_PROPERTY_ID y/o GA4_SERVICE_ACCOUNT_JSON en variables de entorno.",
    });
  } else if (!platformsWithData.has("google_analytics")) {
    missingSources.push({
      source: "google_analytics",
      reason: "Credenciales presentes pero aún no hay snapshot; ejecuta POST /api/analytics/sync.",
    });
  }
  if (
    !getEnv("GOOGLE_ADS_DEVELOPER_TOKEN") ||
    !getEnv("GOOGLE_ADS_REFRESH_TOKEN")
  ) {
    missingSources.push({
      source: "google_ads",
      reason:
        "Faltan GOOGLE_ADS_DEVELOPER_TOKEN y/o GOOGLE_ADS_REFRESH_TOKEN. Además, el developer token debe estar aprobado por Google.",
    });
  } else if (!platformsWithData.has("google_ads")) {
    missingSources.push({
      source: "google_ads",
      reason: "Credenciales presentes pero aún no hay snapshot; ejecuta POST /api/analytics/sync.",
    });
  }
  for (const platform of ["youtube", "instagram", "facebook", "tiktok"] as const) {
    if (!connected.has(platform)) {
      missingSources.push({
        source: platform,
        reason: `Sin cuenta de ${platform} conectada para esta marca (OAuth).`,
      });
    } else if (!platformsWithData.has(platform)) {
      missingSources.push({
        source: platform,
        reason: `Cuenta conectada pero aún no hay snapshot; ejecuta POST /api/analytics/sync.`,
      });
    }
  }

  return Response.json({
    brand_id: brandId,
    snapshots,
    missing_sources: missingSources,
  });
}
