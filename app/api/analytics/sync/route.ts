// POST /api/analytics/sync — ejecuta la sincronización de analítica.
//
// Body: { "brand_id": "brand-ndg", "days": 30 }
// Devuelve el resumen de fetchAllAnalytics: qué se guardó y qué fuente
// faltó con su motivo. Es una lectura de APIs externas, no una publicación,
// así que no requiere aprobación; nunca publica ni paga nada.

import { requireBrandWrite } from "@/lib/auth";
import { getSql, dbNotConfiguredResponse } from "@/lib/db";
import { fetchAllAnalytics } from "@/lib/analytics/index";

export async function POST(request: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  const body = (await request.json().catch(() => null)) as {
    brand_id?: string;
    days?: number;
  } | null;
  if (!body?.brand_id) {
    return Response.json(
      { error: "Falta brand_id en el body." },
      { status: 400 }
    );
  }
  const caller = await requireBrandWrite(request, body.brand_id);
  if (caller instanceof Response) return caller;
  const days =
    typeof body.days === "number" && body.days > 0 && body.days <= 90
      ? Math.floor(body.days)
      : 30;

  const summary = await fetchAllAnalytics(body.brand_id, days);
  return Response.json(summary);
}
