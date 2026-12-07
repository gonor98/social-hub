// Núcleo de autenticación SIN base de datos (funciona en el middleware Edge
// y en las rutas Node). Lo que necesita la base (usuarios, roles vigentes,
// marcas) vive en lib/users.ts; lib/auth.ts reexporta ambos.
//
// Quién puede llamar a la app (todo lo demás recibe 401):
//   - Persona con sesión: cookie httpOnly "sh_session" firmada con
//     HMAC-SHA256 (SESSION_SECRET). Lleva el id del usuario y su rol al
//     momento de entrar. getPrincipal() la reporta como "owner" (cualquier
//     humano con sesión) para no romper el código viejo; el rol real y las
//     marcas se leen de la base con getSessionUser() (lib/users.ts).
//   - "agent": agentes (MCP, Hermes…) con Authorization: Bearer <MCP_TOKEN>.
//     Solo leen y crean/editan borradores (AGENT_RULES). NUNCA obtienen una
//     sesión humana: el middleware les cierra las rutas de login.
//   - "cron": Authorization: Bearer <CRON_SECRET>. Solo /api/queue/run.
//
// Web Crypto (globalThis.crypto.subtle) para que funcione igual en Edge y en
// Node. Todas las comparaciones de secretos son de tiempo constante.

import { isRole, type Role } from "./roles";

export type Principal = "owner" | "agent" | "cron";

export const SESSION_COOKIE = "sh_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 horas

/**
 * Id del dueño "de respaldo": quien entra con OWNER_PASSWORD cuando no hay
 * usuarios (o no hay base). Es también el valor viejo de posts.approved_by,
 * que la cola sigue aceptando por compatibilidad.
 */
export const PSEUDO_OWNER_ID = "owner";

const MIN_PASSWORD_LENGTH = 12;
const MIN_SECRET_LENGTH = 32;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Acceso explícito (no dinámico) para que funcione también en Edge.
function ownerPassword(): string | undefined {
  const v = process.env.OWNER_PASSWORD;
  return v && v.length >= MIN_PASSWORD_LENGTH ? v : undefined;
}
function sessionSecret(): string | undefined {
  const v = process.env.SESSION_SECRET;
  return v && v.length >= MIN_SECRET_LENGTH ? v : undefined;
}
function mcpToken(): string | undefined {
  const v = process.env.MCP_TOKEN;
  return v && v.length >= MIN_SECRET_LENGTH ? v : undefined;
}
function cronSecret(): string | undefined {
  const v = process.env.CRON_SECRET;
  return v && v.length >= MIN_SECRET_LENGTH ? v : undefined;
}
function filled(v: string | undefined): boolean {
  return typeof v === "string" && v.trim() !== "";
}

/** Formas de entrar que están configuradas (solo mira si existen las variables). */
export interface LoginMethods {
  password: boolean;
  google: boolean;
  apple: boolean;
  email: boolean;
}

export function loginMethods(): LoginMethods {
  const hasList =
    filled(process.env.ALLOWED_EMAILS) || filled(process.env.OWNER_EMAILS);
  return {
    password: Boolean(ownerPassword()),
    google:
      hasList && filled(process.env.GOOGLE_CLIENT_ID) && filled(process.env.GOOGLE_CLIENT_SECRET),
    apple:
      hasList &&
      filled(process.env.APPLE_CLIENT_ID) &&
      filled(process.env.APPLE_TEAM_ID) &&
      filled(process.env.APPLE_KEY_ID) &&
      filled(process.env.APPLE_PRIVATE_KEY),
    // Sin SMTP solo en desarrollo: el enlace sale en la consola del servidor.
    email:
      hasList &&
      ((filled(process.env.SMTP_HOST) && filled(process.env.SMTP_FROM)) ||
        process.env.NODE_ENV !== "production"),
  };
}

/**
 * true si alguna forma de entrar está lista: SESSION_SECRET y, además,
 * OWNER_PASSWORD o un proveedor (Google, Apple, correo) con lista blanca.
 * (Se conserva el nombre viejo: antes solo existía la contraseña del dueño.)
 */
export function ownerAuthConfigured(): boolean {
  if (!sessionSecret()) return false;
  const m = loginMethods();
  return m.password || m.google || m.apple || m.email;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

/** Compara dos secretos en tiempo constante (sin filtrar su longitud). */
export async function secretsEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)]);
  return bytesEqual(ha, hb);
}

export function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64urlDecode(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
  try {
    const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return base64url(new Uint8Array(sig));
}

/**
 * Firma un valor para guardarlo en una cookie (p. ej. el state/nonce/PKCE
 * del login con Google). `purpose` separa usos: una firma de un tipo no
 * sirve para otro.
 */
export async function signValue(purpose: string, value: string): Promise<string> {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET no configurado (mínimo 32 caracteres).");
  return `${value}.${await hmac(secret, `${purpose}:${value}`)}`;
}

/** Devuelve el valor si la firma es válida; null si no. */
export async function verifySignedValue(
  purpose: string,
  signed: string | undefined | null
): Promise<string | null> {
  const secret = sessionSecret();
  if (!secret || !signed) return null;
  const idx = signed.lastIndexOf(".");
  if (idx <= 0) return null;
  const value = signed.slice(0, idx);
  const expected = await hmac(secret, `${purpose}:${value}`);
  return (await secretsEqual(signed.slice(idx + 1), expected)) ? value : null;
}

/** Lo que lleva la cookie de sesión. El rol es una pista para el middleware; la verdad está en la base. */
export interface SessionClaims {
  userId: string;
  role: Role;
  exp: number;
}

/** Quién queda en la sesión: id del usuario y su rol al entrar. */
export interface SessionSubject {
  id: string;
  role: Role;
}

/** Crea la cookie de sesión de una persona: "v2.<datos>.<firma>". */
export async function createUserSessionToken(
  subject: SessionSubject,
  nowSeconds = Math.floor(Date.now() / 1000),
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  return createTokenWithExp(subject, nowSeconds + ttlSeconds);
}

/** Igual que createUserSessionToken pero con un vencimiento fijo (para renovar el rol sin alargar la sesión). */
export async function createTokenWithExp(subject: SessionSubject, exp: number): Promise<string> {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET no configurado (mínimo 32 caracteres).");
  if (!subject.id || !isRole(subject.role)) throw new Error("Sujeto de sesión inválido.");
  const payload = base64url(
    encoder.encode(JSON.stringify({ u: subject.id, r: subject.role, e: exp }))
  );
  const body = `v2.${payload}`;
  return `${body}.${await hmac(secret, body)}`;
}

/**
 * Sesión del dueño de respaldo (la que da OWNER_PASSWORD cuando no hay
 * usuarios). Se conserva la firma vieja para no romper pruebas y código que
 * ya la usan: createSessionToken() = sesión de dueño.
 */
export async function createSessionToken(
  nowSeconds = Math.floor(Date.now() / 1000),
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  return createUserSessionToken({ id: PSEUDO_OWNER_ID, role: "owner" }, nowSeconds, ttlSeconds);
}

/** Verifica firma, formato y vigencia; devuelve los datos de la sesión o null. */
export async function readSessionToken(
  token: string | undefined | null,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<SessionClaims | null> {
  const secret = sessionSecret();
  if (!secret || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v2") return null;
  const expected = await hmac(secret, `${parts[0]}.${parts[1]}`);
  if (!(await secretsEqual(parts[2], expected))) return null;
  const raw = base64urlDecode(parts[1]);
  if (!raw) return null;
  let data: { u?: unknown; r?: unknown; e?: unknown };
  try {
    data = JSON.parse(decoder.decode(raw)) as typeof data;
  } catch {
    return null;
  }
  if (typeof data.u !== "string" || data.u === "" || !isRole(data.r)) return null;
  if (typeof data.e !== "number" || !Number.isInteger(data.e) || data.e <= nowSeconds) return null;
  // La sesión de respaldo muere si se quita OWNER_PASSWORD.
  if (data.u === PSEUDO_OWNER_ID && !ownerPassword()) return null;
  return { userId: data.u, role: data.r, exp: data.e };
}

/** true si la cookie de sesión es válida (firma, formato y vigencia). */
export async function verifySessionToken(
  token: string | undefined | null,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<boolean> {
  return (await readSessionToken(token, nowSeconds)) !== null;
}

/** Verifica la contraseña del dueño (tiempo constante). */
export async function checkOwnerPassword(input: unknown): Promise<boolean> {
  const password = ownerPassword();
  if (!password || typeof input !== "string" || input.length === 0) return false;
  return secretsEqual(input, password);
}

/** Lee una cookie del header Cookie (sirve para Request y NextRequest). */
export function readCookie(headers: Headers, name: string): string | undefined {
  const raw = headers.get("cookie");
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      const value = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return undefined;
}

function bearerToken(headers: Headers): string | undefined {
  const auth = headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1].trim() : undefined;
}

/** Datos de la sesión humana del request (sin base de datos), o null. */
export async function getSessionClaims(headers: Headers): Promise<SessionClaims | null> {
  return readSessionToken(readCookie(headers, SESSION_COOKIE));
}

/** "agent", "cron" o null según el bearer (ignora la cookie). */
export async function getBearerPrincipal(headers: Headers): Promise<"agent" | "cron" | null> {
  const bearer = bearerToken(headers);
  if (!bearer) return null;
  // Se prueba primero el de menos privilegios: si alguien pone el mismo
  // valor en MCP_TOKEN y CRON_SECRET, gana "agent".
  const agent = mcpToken();
  if (agent && (await secretsEqual(bearer, agent))) return "agent";
  const cron = cronSecret();
  if (cron && (await secretsEqual(bearer, cron))) return "cron";
  return null;
}

/**
 * Identifica a quien llama verificando la cookie firmada o el bearer.
 * "owner" = cualquier persona con sesión válida (el rol real: getSessionUser).
 * Nunca confía en headers puestos por el cliente (p. ej. x-sh-principal).
 */
export async function getPrincipal(headers: Headers): Promise<Principal | null> {
  if (await getSessionClaims(headers)) return "owner";
  return getBearerPrincipal(headers);
}

/** Lo que un agente (MCP_TOKEN) puede hacer: leer y crear/editar borradores. */
export const AGENT_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ["GET", /^\/api\/brands$/],
  ["GET", /^\/api\/accounts$/],
  ["GET", /^\/api\/accounts\/[^/]+$/],
  ["GET", /^\/api\/posts$/],
  ["POST", /^\/api\/posts$/], // nace borrador; la ruta rechaza approved=true
  ["GET", /^\/api\/posts\/[^/]+$/],
  ["PATCH", /^\/api\/posts\/[^/]+$/], // editar borrador; la ruta rechaza aprobar/programar
  ["GET", /^\/api\/queue$/],
  ["GET", /^\/api\/media$/],
  ["POST", /^\/api\/media$/],
  ["GET", /^\/api\/analytics$/],
  ["GET", /^\/api\/learnings$/],
  ["POST", /^\/api\/learnings$/],
  ["GET", /^\/api\/repurposing$/],
  ["POST", /^\/api\/repurposing$/],
  ["POST", /^\/api\/youtube-lab\/search$/],
  ["POST", /^\/api\/youtube-lab\/analyze$/],
  ["GET", /^\/api\/youtube-lab\/[^/]+$/],
  ["PATCH", /^\/api\/youtube-lab\/[^/]+$/],
  ["GET", /^\/api\/inbox$/],
  ["GET", /^\/api\/inbox\/[^/]+$/],
  ["PATCH", /^\/api\/inbox\/[^/]+$/], // seguimiento y borrador de respuesta, nunca envía
  // Multimarca e IA: leer y dejar borradores o propuestas (nunca aplicar).
  ["GET", /^\/api\/brands\/[^/]+\/profile$/],
  ["GET", /^\/api\/brands\/[^/]+\/profile\/proposals$/],
  ["POST", /^\/api\/brands\/[^/]+\/profile\/proposals$/],
  ["POST", /^\/api\/guardrails\/check$/],
  ["GET", /^\/api\/best-times$/],
  ["GET", /^\/api\/calendar$/],
  ["GET", /^\/api\/autopilot$/],
  ["POST", /^\/api\/autopilot$/], // crea borradores, nunca aprueba
  ["POST", /^\/api\/inbox\/triage$/], // clasifica y deja draft_reply, nunca envía
  ["GET", /^\/api\/reports$/],
  ["GET", /^\/api\/recycle$/],
  ["POST", /^\/api\/recycle$/],
  // MCP remoto: sus herramientas solo leen y crean borradores (mcp/src/register.ts).
  ["POST", /^\/api\/mcp$/],
  ["GET", /^\/api\/mcp$/], // la ruta responde 405
  ["DELETE", /^\/api\/mcp$/], // la ruta responde 405
];

/** Lo único que puede hacer el cron: correr la cola de lo ya aprobado. */
export const CRON_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ["GET", /^\/api\/queue\/run$/],
  ["POST", /^\/api\/queue\/run$/],
  // Autopiloto diario: solo deja borradores, y solo si hay IA configurada.
  ["POST", /^\/api\/cron\/autopilot$/],
];

function matches(rules: ReadonlyArray<readonly [string, RegExp]>, method: string, path: string): boolean {
  const m = method.toUpperCase();
  return rules.some(([rm, re]) => rm === m && re.test(path));
}

export function isAgentAllowed(method: string, path: string): boolean {
  return matches(AGENT_RULES, method, path);
}

export function isCronAllowed(method: string, path: string): boolean {
  return matches(CRON_RULES, method, path);
}

/**
 * true si la ruta, ya normalizada como lo hace el navegador (segmentos "..",
 * "\\" como "/", %61 como "a"), cae en /api. Lo que no se puede leer se trata como API.
 */
function pointsToApi(value: string): boolean {
  try {
    const u = new URL(value, "http://localhost");
    if (u.origin !== "http://localhost") return true;
    const path = decodeURIComponent(u.pathname);
    return /^\/api(?:\/|$)/i.test(path) || /^\/api(?:\/|$)/i.test(u.pathname);
  } catch {
    return true;
  }
}

/**
 * Solo acepta rutas internas de páginas ("/cola"); nunca "//otro-sitio", "/\\x",
 * URLs completas ni rutas de la API ("/api/...": un GET a la API desde un
 * redirect de login no debe ejecutar nada).
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 512) return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f]/.test(value)) return "/";
  if (pointsToApi(value)) return "/";
  if (value === "/login" || value.startsWith("/login/") || value.startsWith("/login?")) return "/";
  return value;
}

/** Opciones de la cookie de sesión: httpOnly, SameSite=Lax y Secure en producción. */
export function sessionCookieOptions(maxAge = SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}
