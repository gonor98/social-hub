// Entrar con un enlace por correo ("enlace mágico").
//
// - POST /api/auth/email { email }: si el correo está en la lista blanca, se
//   crea un token aleatorio de 32 bytes; en la base se guarda SOLO su hash
//   SHA-256, vence en 15 minutos y sirve una sola vez. La respuesta es la
//   misma exista o no el correo (no revela la lista) y tarda parecido.
// - El enlace abre /login/correo#token=… (el token va en el fragmento: no
//   llega a los logs del servidor ni al Referer). Ahí la persona toca
//   "Entrar" y se hace POST /api/auth/email/verify { token }: así los
//   antivirus de correo que abren enlaces no gastan el token.
// - Límite simple de intentos por IP y por correo (lib/rate-limit.ts).

import { createHash, randomBytes } from "node:crypto";
import type { Sql } from "./db";
import type { SendLoginLink } from "./mailer";
import { loginLimits, type RateLimiter } from "./rate-limit";
import type { SessionUser } from "./roles";
import { isEmailAllowed, normalizeEmail, upsertUserOnLogin } from "./users";

export const MAGIC_LINK_TTL_MS = 15 * 60_000;

export const MAGIC_LINK_SENT_MESSAGE =
  "Si tu correo tiene acceso, te mandamos un enlace para entrar. Revisa tu bandeja (y spam). Vence en 15 minutos.";

export const MAGIC_LINK_INVALID_MESSAGE =
  "El enlace no es válido, ya se usó o ya venció. Pide uno nuevo.";

/** Tiempo mínimo de respuesta para que no se note si el correo existe. */
const DEFAULT_MIN_DURATION_MS = 1200;

export function newLoginToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashLoginToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function magicLinkUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/login/correo#token=${encodeURIComponent(token)}`;
}

export interface MagicLinkResponse {
  status: 200 | 400 | 429;
  body: { ok?: true; message?: string; error?: string };
}

export interface MagicLinkDeps {
  sql: Sql;
  send: SendLoginLink;
  baseUrl: string;
  now?: Date;
  limits?: { byAddress: RateLimiter; byIp: RateLimiter };
  minDurationMs?: number;
}

/** Pide un enlace. Misma respuesta para correos dentro y fuera de la lista. */
export async function requestMagicLink(
  input: { email: unknown; ip: string },
  deps: MagicLinkDeps
): Promise<MagicLinkResponse> {
  const started = Date.now();
  const email = normalizeEmail(input.email);
  if (!email) {
    return { status: 400, body: { error: "Escribe un correo válido." } };
  }
  const limits = deps.limits ?? { byAddress: loginLimits.emailByAddress, byIp: loginLimits.emailByIp };
  const now = deps.now ?? new Date();
  // Los límites cuentan TODOS los intentos, estén o no en la lista.
  if (!limits.byIp.hit(input.ip, now.getTime()) || !limits.byAddress.hit(email, now.getTime())) {
    return { status: 429, body: { error: "Demasiados intentos. Espera unos minutos y vuelve a intentar." } };
  }

  if (isEmailAllowed(email)) {
    try {
      const disabled = await deps.sql`SELECT 1 FROM users WHERE email = ${email} AND disabled_at IS NOT NULL`;
      if (disabled.length === 0) {
        const token = newLoginToken();
        await deps.sql`
          INSERT INTO login_tokens (token_hash, email, expires_at)
          VALUES (${hashLoginToken(token)}, ${email}, ${new Date(now.getTime() + MAGIC_LINK_TTL_MS).toISOString()})`;
        await deps.send(email, magicLinkUrl(deps.baseUrl, token));
      }
    } catch (e) {
      // Sin detalles: el error de SMTP o de la base puede traer datos de la conexión.
      const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "error";
      console.error(`[social-hub] No se pudo preparar o enviar el enlace de acceso (${code}).`);
    }
  }
  // Limpieza barata de enlaces viejos.
  try {
    await deps.sql`DELETE FROM login_tokens WHERE expires_at < ${new Date(now.getTime() - 24 * 3600_000).toISOString()}`;
  } catch {
    // no importa
  }

  const wait = (deps.minDurationMs ?? DEFAULT_MIN_DURATION_MS) - (Date.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait + Math.floor(Math.random() * 150)));
  return { status: 200, body: { ok: true, message: MAGIC_LINK_SENT_MESSAGE } };
}

/**
 * Enlace de entrada que un owner crea para alguien de la lista (OWNER_EMAILS o
 * ALLOWED_EMAILS) y le manda por su cuenta (WhatsApp, en persona). Sirve una
 * vez y vence igual que el de correo. Devuelve null si el correo no está en
 * la lista o la persona está dada de baja.
 */
export async function createLoginLinkFor(
  emailInput: unknown,
  deps: { sql: Sql; baseUrl: string; now?: Date }
): Promise<{ url: string; email: string; expiresAt: string } | null> {
  const email = normalizeEmail(emailInput);
  if (!email || !isEmailAllowed(email)) return null;
  const disabled = await deps.sql`SELECT 1 FROM users WHERE email = ${email} AND disabled_at IS NOT NULL`;
  if (disabled.length > 0) return null;
  const now = deps.now ?? new Date();
  const token = newLoginToken();
  const expiresAt = new Date(now.getTime() + MAGIC_LINK_TTL_MS).toISOString();
  await deps.sql`
    INSERT INTO login_tokens (token_hash, email, expires_at)
    VALUES (${hashLoginToken(token)}, ${email}, ${expiresAt})`;
  return { url: magicLinkUrl(deps.baseUrl, token), email, expiresAt };
}

/**
 * Gasta el token (una sola vez, si no venció) y devuelve la persona que
 * entra, o null. Al usarlo se anulan los demás enlaces pendientes de ese correo.
 */
export async function consumeMagicLink(
  token: unknown,
  deps: { sql: Sql; now?: Date }
): Promise<SessionUser | null> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const now = (deps.now ?? new Date()).toISOString();
  const rows = await deps.sql`
    UPDATE login_tokens SET used_at = ${now}
    WHERE token_hash = ${hashLoginToken(token)} AND used_at IS NULL AND expires_at > ${now}
    RETURNING email`;
  const email = rows[0]?.email ? String(rows[0].email) : null;
  if (!email) return null;
  await deps.sql`UPDATE login_tokens SET used_at = ${now} WHERE email = ${email} AND used_at IS NULL`;
  return upsertUserOnLogin(deps.sql, { email });
}
