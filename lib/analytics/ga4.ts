// lib/analytics/ga4.ts — Google Analytics 4 (GA4 Data API).
//
// Qué hace de verdad: lee sesiones, usuarios y conversiones de una propiedad
// GA4 con una cuenta de servicio (sin interacción de Gonzalo).
// Qué NO hace: no inventa cifras. Sin GA4_PROPERTY_ID o sin
// GA4_SERVICE_ACCOUNT_JSON (o sin acceso concedido a la propiedad) lanza un
// error claro con el nombre de la variable que falta; el agregador lo
// reporta como fuente faltante en lugar de devolver ceros falsos.
//
// Credenciales que exige de Gonzalo:
//   - GA4_PROPERTY_ID: el ID numérico de la propiedad (Admin → Detalles de
//     la propiedad). Una sola propiedad por entorno en la v1; si cada marca
//     tiene su propiedad, hace falta un mapa marca → propiedad (pendiente).
//   - GA4_SERVICE_ACCOUNT_JSON: el JSON de la cuenta de servicio (Google
//     Cloud → IAM → Cuentas de servicio → Claves → JSON), guardado como
//     texto JSON en la variable (o en base64). La cuenta debe añadirse como
//     usuaria de la propiedad GA4 con rol "Lector" como mínimo.
// Alcance usado: https://www.googleapis.com/auth/analytics.readonly
// Librería: googleapis (ya instalada) — analyticsdata v1beta.

import { google } from "googleapis";
import { getEnv } from "../env";

export interface GA4DayRow {
  date: string; // YYYY-MM-DD
  sessions: number;
  users: number;
  conversions: number;
}

export interface GA4Metrics {
  propertyId: string;
  startDate: string;
  endDate: string;
  sessions: number;
  users: number;
  conversions: number;
  byDay: GA4DayRow[];
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseServiceAccountJson(raw: string): {
  client_email: string;
  private_key: string;
} {
  let text = raw.trim();
  // Acepta el JSON tal cual o en base64 (algunos paneles lo pegan así).
  if (!text.startsWith("{")) {
    text = Buffer.from(text, "base64").toString("utf8");
  }
  const parsed = JSON.parse(text) as {
    client_email?: string;
    private_key?: string;
  };
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error(
      "GA4_SERVICE_ACCOUNT_JSON inválido: debe ser el JSON de la cuenta de servicio con client_email y private_key."
    );
  }
  return { client_email: parsed.client_email, private_key: parsed.private_key };
}

/** true solo si están las dos variables que exige GA4. */
export function ga4Configured(): boolean {
  return Boolean(getEnv("GA4_PROPERTY_ID") && getEnv("GA4_SERVICE_ACCOUNT_JSON"));
}

/**
 * Sesiones, usuarios y conversiones de los últimos `days` días.
 * Lanza Error si falta credencial o la cuenta de servicio no tiene acceso
 * a la propiedad (403 de Google). Nunca devuelve cifras inventadas.
 */
export async function fetchGA4Metrics(
  propertyId: string,
  days = 30
): Promise<GA4Metrics> {
  const serviceJson = getEnv("GA4_SERVICE_ACCOUNT_JSON");
  if (!propertyId) {
    throw new Error("Falta GA4_PROPERTY_ID: define el ID de la propiedad de GA4.");
  }
  if (!serviceJson) {
    throw new Error(
      "Falta GA4_SERVICE_ACCOUNT_JSON: define el JSON de la cuenta de servicio con acceso de lectura a la propiedad."
    );
  }
  const credentials = parseServiceAccountJson(serviceJson);
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
  });
  const analyticsdata = google.analyticsdata({ version: "v1beta", auth });

  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - (days - 1));
  const startDate = isoDate(start);
  const endDate = isoDate(end);

  const res = await analyticsdata.properties.runReport({
    property: `properties/${propertyId}`,
    requestBody: {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: "date" }],
      metrics: [
        { name: "sessions" },
        { name: "totalUsers" },
        { name: "conversions" },
      ],
      orderBys: [{ dimension: { dimensionName: "date" } }],
    },
  });

  const byDay: GA4DayRow[] = (res.data.rows ?? []).map((row) => ({
    date: row.dimensionValues?.[0]?.value ?? "",
    sessions: Number(row.metricValues?.[0]?.value ?? 0),
    users: Number(row.metricValues?.[1]?.value ?? 0),
    conversions: Number(row.metricValues?.[2]?.value ?? 0),
  }));

  return {
    propertyId,
    startDate,
    endDate,
    sessions: byDay.reduce((a, r) => a + r.sessions, 0),
    users: byDay.reduce((a, r) => a + r.users, 0),
    conversions: byDay.reduce((a, r) => a + r.conversions, 0),
    byDay,
  };
}
