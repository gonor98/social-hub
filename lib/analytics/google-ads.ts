// lib/analytics/google-ads.ts — Google Ads API (REST).
//
// Qué hace de verdad: consulta gasto, impresiones, clics y conversiones de
// la cuenta de cliente 123-456-7890 con GAQL (Google Ads Query Language)
// contra googleads.googleapis.com. Usa fetch directo porque googleapis NO
// incluye el cliente de Google Ads (es un SDK aparte y no está instalado);
// la API REST oficial es el canal documentado por Google.
//
// REQUISITO DURO — token de desarrollador aprobado: Google Ads API exige un
// developer token. Un token en estado "test" solo consulta cuentas de prueba;
// para leer la cuenta real 123-456-7890 el token debe estar APROBADO (nivel
// básico o estándar) tras la revisión de Google. Sin token aprobado la API
// responde 403 PERMISSION_DENIED y aquí se reporta como fuente faltante,
// nunca como ceros.
//
// Credenciales que exige de Gonzalo (variables de entorno, nunca en código):
//   - GOOGLE_ADS_DEVELOPER_TOKEN: token de desarrollador (aprobado).
//   - GOOGLE_ADS_CLIENT_ID / GOOGLE_ADS_CLIENT_SECRET: credenciales OAuth
//     del proyecto de Google Cloud con la Google Ads API habilitada.
//   - GOOGLE_ADS_REFRESH_TOKEN: refresh token de la cuenta de Google que
//     tiene acceso a la cuenta de anuncios (se obtiene con el flujo OAuth;
//     solo Gonzalo puede generarlo).
//   - GOOGLE_ADS_CUSTOMER_ID: tu ID de cliente, p. ej. 123-456-7890 (ver .env.example).
//   - GOOGLE_ADS_API_VERSION (opcional): versión de la API, por defecto v20.
//     Google retira versiones cada ~12 meses; si responde 404/400 por
//     versión, actualiza esta variable a la versión vigente.
//
// Moneda: el gasto se devuelve en la moneda de la cuenta de anuncios. Se
// guarda como spend_mxn asumiendo que la cuenta factura en MXN; si la
// cuenta factura en otra moneda, el importe NO es MXN y hay que convertirlo
// antes de comparar con otras fuentes.

import { getEnv } from "../env";

export interface GoogleAdsMetrics {
  customerId: string;
  startDate: string;
  endDate: string;
  spend: number; // En la moneda de la cuenta (se asume MXN; ver nota arriba).
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number; // % clics / impresiones.
  avgCpc: number; // Gasto / clics, misma moneda que spend.
  byCampaign: {
    campaign: string;
    spend: number;
    impressions: number;
    clicks: number;
    conversions: number;
  }[];
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Intercambia el refresh token por un access token de corta duración. */
async function getAccessToken(): Promise<string> {
  const clientId = getEnv("GOOGLE_ADS_CLIENT_ID");
  const clientSecret = getEnv("GOOGLE_ADS_CLIENT_SECRET");
  const refreshToken = getEnv("GOOGLE_ADS_REFRESH_TOKEN");
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Faltan credenciales de Google Ads: define GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET y GOOGLE_ADS_REFRESH_TOKEN."
    );
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    }),
  });
  if (!res.ok) {
    throw new Error(
      `Google OAuth rechazó el refresh token de Google Ads (HTTP ${res.status}). Regenera GOOGLE_ADS_REFRESH_TOKEN.`
    );
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("Google OAuth no devolvió access_token.");
  return data.access_token;
}

/** true solo si están las cuatro credenciales que exige Google Ads. */
export function googleAdsConfigured(): boolean {
  return Boolean(
    getEnv("GOOGLE_ADS_DEVELOPER_TOKEN") &&
      getEnv("GOOGLE_ADS_CLIENT_ID") &&
      getEnv("GOOGLE_ADS_CLIENT_SECRET") &&
      getEnv("GOOGLE_ADS_REFRESH_TOKEN")
  );
}

/**
 * Gasto, impresiones, clics y conversiones de los últimos `days` días.
 * Lanza Error si falta credencial, si el developer token no está aprobado
 * (403) o si la cuenta no es accesible. Nunca devuelve cifras inventadas.
 */
export async function fetchGoogleAdsMetrics(
  customerId: string | undefined = getEnv("GOOGLE_ADS_CUSTOMER_ID"),
  days = 30
): Promise<GoogleAdsMetrics> {
  // El id de cliente ya no viaja en el código: debe venir de GOOGLE_ADS_CUSTOMER_ID.
  if (!customerId) {
    throw new Error("Falta GOOGLE_ADS_CUSTOMER_ID (ID de cliente de Google Ads, formato 123-456-7890).");
  }
  const developerToken = getEnv("GOOGLE_ADS_DEVELOPER_TOKEN");
  if (!developerToken) {
    throw new Error(
      "Falta GOOGLE_ADS_DEVELOPER_TOKEN. Además, el token debe estar APROBADO por Google: un token en pruebas solo lee cuentas de prueba, no la cuenta real 123-456-7890."
    );
  }
  const accessToken = await getAccessToken();
  const version = getEnv("GOOGLE_ADS_API_VERSION") ?? "v20";
  const customer = customerId.replace(/-/g, "");

  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - (days - 1));
  const startDate = isoDate(start);
  const endDate = isoDate(end);

  const query = [
    "SELECT campaign.name, metrics.cost_micros, metrics.impressions,",
    "metrics.clicks, metrics.conversions",
    "FROM campaign",
    `WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'`,
    "AND campaign.status != 'REMOVED'",
  ].join(" ");

  const res = await fetch(
    `https://googleads.googleapis.com/${version}/customers/${customer}/googleAds:search`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "developer-token": developerToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query }),
    }
  );
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 403) {
      throw new Error(
        `Google Ads API devolvió 403: el developer token no está aprobado o la cuenta ${customerId} no es accesible con estas credenciales. Detalle: ${body.slice(0, 300)}`
      );
    }
    throw new Error(`Google Ads API devolvió HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = (await res.json()) as {
    results?: {
      campaign?: { name?: string };
      metrics?: {
        costMicros?: string;
        impressions?: string;
        clicks?: string;
        conversions?: string;
      };
    }[];
  };

  const byCampaign = (data.results ?? []).map((r) => ({
    campaign: r.campaign?.name ?? "Sin nombre",
    spend: Number(r.metrics?.costMicros ?? 0) / 1_000_000,
    impressions: Number(r.metrics?.impressions ?? 0),
    clicks: Number(r.metrics?.clicks ?? 0),
    conversions: Number(r.metrics?.conversions ?? 0),
  }));
  const spend = byCampaign.reduce((a, c) => a + c.spend, 0);
  const impressions = byCampaign.reduce((a, c) => a + c.impressions, 0);
  const clicks = byCampaign.reduce((a, c) => a + c.clicks, 0);
  const conversions = byCampaign.reduce((a, c) => a + c.conversions, 0);

  return {
    customerId,
    startDate,
    endDate,
    spend,
    impressions,
    clicks,
    conversions,
    ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
    avgCpc: clicks > 0 ? spend / clicks : 0,
    byCampaign,
  };
}
