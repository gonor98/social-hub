// Avisos push (Web Push estándar con VAPID) para aprobar desde el celular.
//
// Cuando un agente (MCP) o el cron del autopiloto dejan borradores, se avisa a
// las personas owner o aprobador con acceso a esa marca que tienen el aviso
// activado en algún dispositivo. Reglas:
//   - Sin VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT no se manda
//     nada y nada falla.
//   - notifyNewDrafts() NUNCA lanza: un error de push no puede tumbar la
//     creación de un borrador.
//   - Un solo aviso por marca cada PUSH_COOLDOWN_MINUTES.
//   - El texto lleva solo el nombre de la marca y cuántos borradores esperan.
//   - Las suscripciones que el servicio de push da por caducadas (404/410) se
//     borran.
//   - Nada de llaves ni correos ni el endpoint completo en logs o respuestas.
//
// Solo para Node (usa la base de datos y `web-push`).

import { randomUUID } from "node:crypto";
import { getEnv } from "./env";
import type { Sql } from "./db";
import { loadBrand } from "./hub-data";
import { canApprove, brandAllowed } from "./roles";
import { base64urlDecode } from "./session";
import { findActiveUser } from "./users";

/** Minutos mínimos entre dos avisos de la misma marca. */
export const PUSH_COOLDOWN_MINUTES = 30;

/** Máximo de dispositivos por persona (los más viejos se descartan). */
export const MAX_SUBSCRIPTIONS_PER_USER = 10;

/** Espera máxima por el servicio de push (ms). */
const PUSH_TIMEOUT_MS = 8000;

export interface PushConfig {
  subject: string;
  publicKey: string;
  privateKey: string;
}

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Manda un mensaje a una suscripción. Si falla, lanza (con `statusCode` si el servicio respondió). */
export type PushSender = (target: PushTarget, payload: string, config: PushConfig) => Promise<void>;

/** Lee las llaves VAPID; null si falta alguna o no tienen el formato correcto. */
export function pushConfig(): PushConfig | null {
  const publicKey = getEnv("VAPID_PUBLIC_KEY");
  const privateKey = getEnv("VAPID_PRIVATE_KEY");
  const subject = getEnv("VAPID_SUBJECT");
  if (!publicKey || !privateKey || !subject) return null;
  if (!/^(https:\/\/|mailto:)\S+$/.test(subject)) return null;
  if (base64urlDecode(publicKey)?.length !== 65) return null;
  if (base64urlDecode(privateKey)?.length !== 32) return null;
  return { subject, publicKey, privateKey };
}

/** Servicios de push de los navegadores. Solo a ellos se les manda (evita usar la app para llamar a otros hosts). */
const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com", // Chrome, Edge, Opera, Samsung en Android
  "push.services.mozilla.com", // Firefox
  "push.apple.com", // Safari / PWA en iPhone y Mac
  "notify.windows.com", // Edge en Windows
];

/** true si es una URL https de un servicio de push conocido. */
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    return PUSH_HOST_SUFFIXES.some((s) => url.hostname === s || url.hostname.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

/** Claves de la suscripción: p256dh (65 bytes) y auth (16 bytes), en base64url. */
export function validKeys(p256dh: unknown, auth: unknown): p256dh is string {
  return (
    typeof p256dh === "string" &&
    typeof auth === "string" &&
    base64urlDecode(p256dh)?.length === 65 &&
    base64urlDecode(auth)?.length === 16
  );
}

let senderOverride: PushSender | null = null;

/** Solo para pruebas: cambia (o quita con null) el envío para no llamar a la red. */
export function setPushSenderForTests(sender: PushSender | null): void {
  senderOverride = sender;
}

const realSender: PushSender = async (target, payload, config) => {
  const mod = await import("web-push");
  const webpush = mod.default ?? (mod as unknown as typeof mod.default);
  await webpush.sendNotification(target, payload, {
    vapidDetails: config,
    TTL: 60 * 60,
    urgency: "normal",
    timeout: PUSH_TIMEOUT_MS,
  });
};

export interface NotifyDeps {
  send?: PushSender;
  now?: () => Date;
  cooldownMinutes?: number;
}

export interface NotifyResult {
  sent: number;
  removed: number;
  skipped?: "sin_llaves" | "sin_destinatarios" | "frenado" | "sin_borradores" | "error";
}

/** Texto del aviso: nombre de la marca y cuántos borradores esperan. Nada más. */
export function noticeBody(brandName: string, pending: number): string {
  return pending === 1
    ? `${brandName}: 1 borrador espera tu visto bueno.`
    : `${brandName}: ${pending} borradores esperan tu visto bueno.`;
}

/**
 * Avisa a quien aprueba esa marca que hay borradores esperando. Nunca lanza.
 * Llamar después de crear borradores (agente o cron), con la base ya escrita.
 */
export async function notifyNewDrafts(sql: Sql, brandId: string, deps: NotifyDeps = {}): Promise<NotifyResult> {
  const result: NotifyResult = { sent: 0, removed: 0 };
  try {
    const config = pushConfig();
    if (!config) return { ...result, skipped: "sin_llaves" };
    const send = deps.send ?? senderOverride ?? realSender;
    const now = deps.now?.() ?? new Date();
    const cooldown = deps.cooldownMinutes ?? PUSH_COOLDOWN_MINUTES;

    const subs = await sql`SELECT id, user_id, endpoint, p256dh, auth FROM push_subscriptions ORDER BY created_at`;
    if (subs.length === 0) return { ...result, skipped: "sin_destinatarios" };

    // Quién puede recibirlo: persona vigente, owner o aprobador, con acceso a la marca.
    const allowed = new Map<string, boolean>();
    for (const userId of Array.from(new Set(subs.map((s) => String(s.user_id))))) {
      const user = await findActiveUser(sql, userId);
      allowed.set(userId, user !== null && canApprove(user.role) && brandAllowed(user, brandId));
    }
    const targets = subs.filter((s) => allowed.get(String(s.user_id)));
    if (targets.length === 0) return { ...result, skipped: "sin_destinatarios" };

    const brand = await loadBrand(sql, brandId);
    if (!brand) return { ...result, skipped: "error" };
    const waiting = await sql`
      SELECT COUNT(*)::int AS n FROM posts
      WHERE brand_id = ${brandId} AND status = 'draft' AND approved = false`;
    const pending = Number(waiting[0]?.n ?? 0);
    if (pending === 0) return { ...result, skipped: "sin_borradores" };

    // Freno: una sola corrida gana el turno de la marca cada `cooldown` minutos.
    const nowIso = now.toISOString();
    const claimed = await sql`
      INSERT INTO push_brand_notices (brand_id, last_sent_at) VALUES (${brandId}, ${nowIso}::timestamptz)
      ON CONFLICT (brand_id) DO UPDATE SET last_sent_at = EXCLUDED.last_sent_at
      WHERE push_brand_notices.last_sent_at <= ${nowIso}::timestamptz - make_interval(mins => ${cooldown})
      RETURNING brand_id`;
    if (claimed.length === 0) return { ...result, skipped: "frenado" };

    const payload = JSON.stringify({
      title: "Social Hub",
      body: noticeBody(brand.name, pending),
      url: `/cola?brand_id=${encodeURIComponent(brandId)}&status=draft`,
      tag: `borradores-${brandId}`,
    });

    const outcomes = await Promise.allSettled(
      targets.map(async (s) => {
        try {
          await send(
            { endpoint: String(s.endpoint), keys: { p256dh: String(s.p256dh), auth: String(s.auth) } },
            payload,
            config
          );
          return "ok" as const;
        } catch (err) {
          const status = Number((err as { statusCode?: unknown } | null)?.statusCode);
          if (status === 404 || status === 410) {
            await sql`DELETE FROM push_subscriptions WHERE id = ${String(s.id)}`;
            return "caducada" as const;
          }
          // Sin endpoint ni correo en el log: solo el código si el servicio respondió.
          console.warn(`[push] no se pudo avisar (${Number.isFinite(status) ? status : "sin respuesta"})`);
          return "error" as const;
        }
      })
    );
    for (const o of outcomes) {
      if (o.status !== "fulfilled") continue;
      if (o.value === "ok") result.sent++;
      if (o.value === "caducada") result.removed++;
    }
    return result;
  } catch {
    // Pase lo que pase, crear borradores no depende del aviso.
    console.warn("[push] el aviso falló; el borrador sí se creó.");
    return { ...result, skipped: "error" };
  }
}

/** Guarda (o reasigna al usuario actual) la suscripción de un dispositivo. */
export async function saveSubscription(
  sql: Sql,
  userId: string,
  target: PushTarget
): Promise<void> {
  await sql`
    INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth)
    VALUES (${`push-${randomUUID()}`}, ${userId}, ${target.endpoint}, ${target.keys.p256dh}, ${target.keys.auth})
    ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
      created_at = now()`;
  // Tope por persona: se descartan los más viejos.
  await sql`
    DELETE FROM push_subscriptions WHERE user_id = ${userId} AND id NOT IN (
      SELECT id FROM push_subscriptions WHERE user_id = ${userId}
      ORDER BY created_at DESC, id DESC LIMIT ${MAX_SUBSCRIPTIONS_PER_USER})`;
}
