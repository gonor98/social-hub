// Autenticación de Social Hub (un solo dueño + agentes + cron).
//
// Quién puede llamar a la app (todo lo demás recibe 401):
//   - "owner": Gonzalo con sesión iniciada en /login. La sesión es una cookie
//     httpOnly firmada con HMAC-SHA256 (SESSION_SECRET). Es el ÚNICO que puede
//     aprobar, programar, publicar, responder, conectar cuentas y tocar tokens.
//   - "agent": los agentes (servidor MCP, Hermes, etc.) con
//     Authorization: Bearer <MCP_TOKEN>. Solo leen y crean/editan borradores
//     (ver AGENT_RULES y middleware.ts).
//   - "cron": el disparador de la cola (Vercel Cron) con
//     Authorization: Bearer <CRON_SECRET>. Solo puede correr /api/queue/run,
//     que publica únicamente lo que Gonzalo ya aprobó.
//
// Usa Web Crypto (globalThis.crypto.subtle) para funcionar igual en el
// middleware (Edge) y en las rutas (Node). Todas las comparaciones de
// secretos son de tiempo constante sobre hashes SHA-256.

export type Principal = "owner" | "agent" | "cron";

export const SESSION_COOKIE = "sh_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 horas

const MIN_PASSWORD_LENGTH = 12;
const MIN_SECRET_LENGTH = 32;

const encoder = new TextEncoder();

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

/** true si el login del dueño está configurado (contraseña y secreto de sesión). */
export function ownerAuthConfigured(): boolean {
  return Boolean(ownerPassword() && sessionSecret());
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

function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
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

/** Crea el valor de la cookie de sesión: "v1.<expira_en_segundos>.<firma>". */
export async function createSessionToken(
  nowSeconds = Math.floor(Date.now() / 1000),
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET no configurado (mínimo 32 caracteres).");
  const payload = `v1.${nowSeconds + ttlSeconds}`;
  return `${payload}.${await hmac(secret, payload)}`;
}

/** Verifica firma y vigencia de la cookie de sesión. */
export async function verifySessionToken(
  token: string | undefined | null,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<boolean> {
  const secret = sessionSecret();
  if (!secret || !token) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const exp = Number(parts[1]);
  if (!Number.isInteger(exp) || exp <= nowSeconds) return false;
  const expected = await hmac(secret, `${parts[0]}.${parts[1]}`);
  return secretsEqual(parts[2], expected);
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

/**
 * Identifica a quien llama verificando la cookie firmada o el bearer.
 * Nunca confía en headers puestos por el cliente (p. ej. x-sh-principal).
 */
export async function getPrincipal(headers: Headers): Promise<Principal | null> {
  if (await verifySessionToken(readCookie(headers, SESSION_COOKIE))) return "owner";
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

/** Lo que un agente (MCP_TOKEN) puede hacer: leer y crear/editar borradores. */
const AGENT_RULES: ReadonlyArray<readonly [string, RegExp]> = [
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
];

/** Lo único que puede hacer el cron: correr la cola de lo ya aprobado. */
const CRON_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ["GET", /^\/api\/queue\/run$/],
  ["POST", /^\/api\/queue\/run$/],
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

/** 401 si no hay sesión del dueño. Para usar dentro de las rutas sensibles. */
export async function requireOwner(request: Request): Promise<Response | null> {
  const principal = await getPrincipal(request.headers);
  if (principal === "owner") return null;
  return Response.json(
    {
      error:
        principal === null
          ? "No autorizado: inicia sesión en /login."
          : "Solo Gonzalo, con su sesión iniciada, puede hacer esto. Los agentes solo crean y editan borradores.",
    },
    { status: principal === null ? 401 : 403 }
  );
}
