// Suscripción a los avisos push de ESTE dispositivo. Solo personas con sesión
// y rol owner o aprobador (quienes aprueban): los agentes y el cron nunca
// llegan aquí (el middleware los frena y requireRole vuelve a revisar).
//
//   GET    → { configured, publicKey }  (la llave pública VAPID no es secreta)
//   POST   → { endpoint, keys: { p256dh, auth } }  guarda este dispositivo
//   DELETE → { endpoint }                           lo borra (solo el propio)

import { APPROVER_ROLES } from "@/lib/roles";
import { badRequest, readJsonObject } from "@/lib/api-helpers";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { PSEUDO_OWNER_ID } from "@/lib/session";
import { isPushEndpoint, pushConfig, saveSubscription, validKeys } from "@/lib/push";
import { requireRole } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await requireRole(request, APPROVER_ROLES);
  if (user instanceof Response) return user;
  const config = pushConfig();
  return Response.json({ configured: config !== null, publicKey: config?.publicKey ?? null });
}

export async function POST(request: Request) {
  const user = await requireRole(request, APPROVER_ROLES);
  if (user instanceof Response) return user;
  if (!pushConfig()) {
    return badRequest("Los avisos push no están configurados (faltan las llaves VAPID).", 503);
  }
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  if (user.id === PSEUDO_OWNER_ID) {
    return badRequest("Entra con tu correo (no con la contraseña de respaldo) para activar avisos.", 400);
  }
  const body = await readJsonObject(request);
  if (body instanceof Response) return body;
  const keys = body.keys && typeof body.keys === "object" ? (body.keys as Record<string, unknown>) : {};
  if (!isPushEndpoint(body.endpoint) || !validKeys(keys.p256dh, keys.auth)) {
    return badRequest("Suscripción inválida.");
  }
  try {
    await saveSubscription(sql, user.id, {
      endpoint: body.endpoint,
      keys: { p256dh: keys.p256dh, auth: String(keys.auth) },
    });
  } catch {
    return badRequest("No se pudo guardar el aviso (¿aplicaste db/schema.sql?).", 500);
  }
  return Response.json({ ok: true }, { status: 201 });
}

export async function DELETE(request: Request) {
  const user = await requireRole(request, APPROVER_ROLES);
  if (user instanceof Response) return user;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const body = await readJsonObject(request);
  if (body instanceof Response) return body;
  if (typeof body.endpoint !== "string" || body.endpoint.length > 2048) return badRequest("Falta el endpoint.");
  try {
    const rows = await sql`
      DELETE FROM push_subscriptions WHERE endpoint = ${body.endpoint} AND user_id = ${user.id} RETURNING id`;
    return Response.json({ ok: true, removed: rows.length });
  } catch {
    return badRequest("No se pudo quitar el aviso.", 500);
  }
}
