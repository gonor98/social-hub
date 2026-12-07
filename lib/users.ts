// Personas que entran a Social Hub: lista blanca, roles y marcas.
//
// Quién entra lo deciden las variables de entorno (nunca la base):
//   - ALLOWED_EMAILS: correos separados por coma. Entran como "editor" la
//     primera vez, hasta que un owner les cambie el rol en /equipo.
//   - OWNER_EMAILS: correos que siempre son "owner" (también pueden entrar
//     aunque no estén en ALLOWED_EMAILS). No se pueden degradar ni quitar
//     desde /equipo: se cambian en las variables.
// Nadie fuera de esas listas entra, y si alguien sale de la lista, su sesión
// deja de valer en la siguiente petición.
//
// La tabla `users` guarda nombre, foto, rol y marcas (brand_ids vacío =
// todas). No guarda contraseñas. Solo para Node (usa la base de datos): el
// middleware Edge usa lib/session.ts.

import { getSql, type Row, type Sql } from "./db";
import {
  PSEUDO_OWNER_ID,
  getBearerPrincipal,
  getSessionClaims,
} from "./session";
import {
  APPROVER_ROLES,
  ROLE_LABELS,
  brandAllowed,
  brandScope,
  canApprove,
  canEdit,
  isRole,
  type Role,
  type SessionUser,
} from "./roles";

export type { SessionUser } from "./roles";

const MAX_NAME = 120;
const MAX_AVATAR = 1000;

/** Correo en minúsculas y sin espacios, o null si no parece un correo. */
export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  if (!/^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/.test(email)) return null;
  return email;
}

/** "ejemplo@dominio.com, Otra@Dominio.com" → ["ejemplo@dominio.com", "otra@dominio.com"] (sin repetidos ni basura). */
export function parseEmailList(value: string | undefined): string[] {
  if (!value) return [];
  const out: string[] = [];
  for (const part of value.split(/[,;\s]+/)) {
    const email = normalizeEmail(part);
    if (email && !out.includes(email)) out.push(email);
  }
  return out;
}

export function ownerEmails(): string[] {
  return parseEmailList(process.env.OWNER_EMAILS);
}

/** Todos los que pueden entrar: ALLOWED_EMAILS + OWNER_EMAILS. */
export function allowedEmails(): string[] {
  const all = parseEmailList(process.env.ALLOWED_EMAILS);
  for (const e of ownerEmails()) if (!all.includes(e)) all.push(e);
  return all;
}

export function isOwnerEmail(email: string): boolean {
  const e = normalizeEmail(email);
  return e !== null && ownerEmails().includes(e);
}

export function isEmailAllowed(email: string): boolean {
  const e = normalizeEmail(email);
  return e !== null && allowedEmails().includes(e);
}

/** El dueño de respaldo (OWNER_PASSWORD sin usuarios). approved_by = 'owner'. */
export const PSEUDO_OWNER: Readonly<SessionUser> = Object.freeze({
  id: PSEUDO_OWNER_ID,
  email: "",
  name: "Dueño (contraseña)",
  role: "owner" as Role,
  brandIds: [],
  avatarUrl: null,
});

function parseBrandIds(value: unknown): string[] {
  let arr: unknown = value;
  if (typeof value === "string") {
    try {
      arr = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return Array.isArray(arr) ? arr.filter((v): v is string => typeof v === "string") : [];
}

function cleanName(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, "").trim().slice(0, MAX_NAME) : "";
}

function cleanAvatar(value: unknown): string | null {
  if (typeof value !== "string" || value.length > MAX_AVATAR) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function rowToSessionUser(row: Row): SessionUser {
  const role: Role = isRole(row.role) ? row.role : "lector";
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name ?? "") || String(row.email).split("@")[0],
    role,
    brandIds: role === "owner" ? [] : parseBrandIds(row.brand_ids),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
  };
}

/** Miembro del equipo tal como lo ve /equipo. */
export interface TeamMember extends SessionUser {
  active: boolean;
  /** Está en OWNER_EMAILS: no se cambia desde /equipo. */
  protected: boolean;
  /** Ya no está en la lista blanca: no puede entrar aunque esté activo. */
  outsideList: boolean;
  createdAt: string | null;
  lastLoginAt: string | null;
  /** Último enlace de entrada que un owner le creó (null si nunca). */
  lastLoginLink: LoginLinkTrail | null;
}

/** Rastro de un enlace de entrada creado por un owner: cuándo y quién (sin token ni correos). */
export interface LoginLinkTrail {
  at: string;
  byId: string;
  byName: string;
}

function rowToMember(row: Row): TeamMember {
  const user = rowToSessionUser(row);
  return {
    ...user,
    active: !row.disabled_at,
    protected: isOwnerEmail(user.email),
    outsideList: !isEmailAllowed(user.email),
    createdAt: toIso(row.created_at),
    lastLoginAt: toIso(row.last_login_at),
    lastLoginLink: null,
  };
}

/** Último enlace de entrada creado por un owner, por correo del destinatario. */
export async function lastLoginLinks(sql: Sql): Promise<Map<string, LoginLinkTrail>> {
  const rows = await sql`
    SELECT DISTINCT ON (t.email) t.email, t.created_at, t.created_by, u.name AS by_name
    FROM login_tokens t LEFT JOIN users u ON u.id = t.created_by
    WHERE t.created_by IS NOT NULL
    ORDER BY t.email, t.created_at DESC`;
  const out = new Map<string, LoginLinkTrail>();
  for (const r of rows) {
    const byId = String(r.created_by);
    const at = toIso(r.created_at);
    if (!at) continue;
    out.set(String(r.email), {
      at,
      byId,
      byName: byId === PSEUDO_OWNER_ID ? PSEUDO_OWNER.name : String(r.by_name ?? "") || "un owner",
    });
  }
  return out;
}

/** Usuario vigente por id (null si no existe o está desactivado o fuera de la lista). */
export async function findActiveUser(sql: Sql, id: string): Promise<SessionUser | null> {
  if (id === PSEUDO_OWNER_ID) return { ...PSEUDO_OWNER };
  const rows = await sql`SELECT id, email, name, avatar_url, role, brand_ids, disabled_at FROM users WHERE id = ${id}`;
  const row = rows[0];
  if (!row || row.disabled_at || !isEmailAllowed(String(row.email))) return null;
  return rowToSessionUser(row);
}

/**
 * La persona con sesión, con su rol y marcas VIGENTES (leídos de la base en
 * cada llamada: un cambio en /equipo aplica de inmediato). null si no hay
 * sesión, si el usuario ya no existe, está desactivado o salió de la lista.
 * Los agentes y el cron nunca son SessionUser.
 */
export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  const claims = await getSessionClaims(headers);
  if (!claims) return null;
  if (claims.userId === PSEUDO_OWNER_ID) return { ...PSEUDO_OWNER };
  const sql = getSql();
  if (!sql) return null;
  try {
    return await findActiveUser(sql, claims.userId);
  } catch {
    return null; // tabla sin crear o base caída: falla cerrado
  }
}

/**
 * Alta o actualización al entrar con Google, Apple o enlace por correo.
 * Devuelve null si el correo no está en la lista blanca o si un owner le
 * quitó el acceso. OWNER_EMAILS siempre queda como owner con todas las marcas.
 */
export async function upsertUserOnLogin(
  sql: Sql,
  input: { email: string; name?: string | null; avatarUrl?: string | null }
): Promise<SessionUser | null> {
  const email = normalizeEmail(input.email);
  if (!email || !isEmailAllowed(email)) return null;
  const owner = isOwnerEmail(email);
  const name = cleanName(input.name);
  const avatar = cleanAvatar(input.avatarUrl);

  const existing = (await sql`SELECT id, email, name, avatar_url, role, brand_ids, disabled_at FROM users WHERE email = ${email}`)[0];
  if (existing) {
    if (existing.disabled_at) return null;
    const role: Role = owner ? "owner" : isRole(existing.role) ? existing.role : "lector";
    const brands = owner ? [] : parseBrandIds(existing.brand_ids);
    const rows = await sql`
      UPDATE users SET
        name = ${name || String(existing.name ?? "")},
        avatar_url = ${avatar ?? (existing.avatar_url ? String(existing.avatar_url) : null)},
        role = ${role},
        brand_ids = ${JSON.stringify(brands)}::jsonb,
        last_login_at = now()
      WHERE id = ${String(existing.id)}
      RETURNING id, email, name, avatar_url, role, brand_ids, disabled_at`;
    return rows[0] ? rowToSessionUser(rows[0]) : null;
  }

  const id = `user-${crypto.randomUUID()}`;
  // Quien entra por primera vez y no es owner solo mira (lector, con la lista
  // de marcas vacía = ve todas, sin poder tocar nada) hasta que un owner le
  // asigne rol y marcas en /equipo.
  const role: Role = owner ? "owner" : "lector";
  const inserted = await sql`
    INSERT INTO users (id, email, name, avatar_url, role, brand_ids, last_login_at)
    VALUES (${id}, ${email}, ${name}, ${avatar}, ${role}, ${"[]"}::jsonb, now())
    ON CONFLICT (email) DO NOTHING
    RETURNING id, email, name, avatar_url, role, brand_ids, disabled_at`;
  if (inserted[0]) return rowToSessionUser(inserted[0]);
  // Dos entradas al mismo tiempo: la otra lo creó primero.
  const again = (await sql`SELECT id, email, name, avatar_url, role, brand_ids, disabled_at FROM users WHERE email = ${email}`)[0];
  return again && !again.disabled_at ? rowToSessionUser(again) : null;
}

/**
 * A quién corresponde una entrada con OWNER_PASSWORD (respaldo):
 *   1. al primer correo de OWNER_EMAILS (se crea si no existe);
 *   2. si no hay OWNER_EMAILS, al owner activo más antiguo;
 *   3. si no hay usuarios (o no hay base), al dueño de respaldo ('owner').
 */
export async function resolvePasswordLogin(sql: Sql | null): Promise<SessionUser> {
  if (!sql) return { ...PSEUDO_OWNER };
  try {
    const first = ownerEmails()[0];
    if (first) {
      const user = await upsertUserOnLogin(sql, { email: first });
      if (user) return user;
    }
    const owners = await sql`
      SELECT id, email, name, avatar_url, role, brand_ids, disabled_at FROM users
      WHERE role = 'owner' AND disabled_at IS NULL
      ORDER BY created_at ASC`;
    const row = owners.find((r) => isEmailAllowed(String(r.email)));
    if (row) {
      await sql`UPDATE users SET last_login_at = now() WHERE id = ${String(row.id)}`;
      return rowToSessionUser(row);
    }
  } catch {
    // Tabla `users` sin crear: entra el dueño de respaldo.
  }
  return { ...PSEUDO_OWNER };
}

/** Lista del equipo (para /equipo). */
export async function listTeam(sql: Sql): Promise<TeamMember[]> {
  const rows = await sql`
    SELECT id, email, name, avatar_url, role, brand_ids, disabled_at, created_at, last_login_at
    FROM users ORDER BY created_at ASC`;
  const links = await lastLoginLinks(sql);
  return rows.map((r) => {
    const m = rowToMember(r);
    return { ...m, lastLoginLink: links.get(m.email) ?? null };
  });
}

export type TeamChange = { role?: unknown; brand_ids?: unknown; active?: unknown };

export type TeamUpdateResult =
  | { ok: true; member: TeamMember }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string };

/**
 * Cambia rol, marcas o acceso de una persona. Reglas:
 *   - Nadie se cambia a sí mismo el rol ni se quita el acceso (que lo haga otro owner).
 *   - Los correos de OWNER_EMAILS no se tocan desde aquí.
 *   - Siempre queda al menos un owner activo.
 *   - Un owner ve todas las marcas (brand_ids se vacía).
 */
export async function updateTeamMember(
  sql: Sql,
  actor: SessionUser,
  targetId: string,
  change: TeamChange
): Promise<TeamUpdateResult> {
  const rows = await sql`
    SELECT id, email, name, avatar_url, role, brand_ids, disabled_at, created_at, last_login_at
    FROM users WHERE id = ${targetId}`;
  const row = rows[0];
  if (!row) return { ok: false, status: 404, error: "Usuario no encontrado." };
  const current = rowToMember(row);

  if (change.role !== undefined && !isRole(change.role)) {
    return { ok: false, status: 400, error: "Rol inválido. Usa owner, aprobador, editor o lector." };
  }
  if (change.active !== undefined && typeof change.active !== "boolean") {
    return { ok: false, status: 400, error: "active debe ser true o false." };
  }
  let nextBrands = current.brandIds;
  if (change.brand_ids !== undefined) {
    if (!Array.isArray(change.brand_ids) || !change.brand_ids.every((b) => typeof b === "string")) {
      return { ok: false, status: 400, error: "brand_ids debe ser una lista de ids de marca (vacía = todas)." };
    }
    const wanted = Array.from(new Set(change.brand_ids as string[]));
    if (wanted.length > 0) {
      const known = new Set(
        (await sql`SELECT id FROM brands`).map((b) => String(b.id))
      );
      const unknown = wanted.filter((b) => !known.has(b));
      if (unknown.length > 0) {
        return { ok: false, status: 400, error: `Marcas que no existen: ${unknown.join(", ")}.` };
      }
    }
    nextBrands = wanted;
  }
  const nextRole: Role = (change.role as Role | undefined) ?? current.role;
  const nextActive: boolean = (change.active as boolean | undefined) ?? current.active;
  if (nextRole === "owner") nextBrands = [];

  const roleChanged = nextRole !== current.role;
  const activeChanged = nextActive !== current.active;
  const brandsChanged =
    nextBrands.length !== current.brandIds.length || nextBrands.some((b, i) => b !== current.brandIds[i]);

  if (current.protected && (roleChanged || activeChanged || brandsChanged)) {
    return {
      ok: false,
      status: 403,
      error: "Este correo está en OWNER_EMAILS: siempre es owner. Para cambiarlo, edita la variable de entorno.",
    };
  }
  if (current.id === actor.id && (roleChanged || activeChanged)) {
    return {
      ok: false,
      status: 403,
      error: "No puedes cambiar tu propio rol ni quitarte el acceso. Pídeselo a otro owner.",
    };
  }
  const losesOwner = current.role === "owner" && current.active && (nextRole !== "owner" || !nextActive);
  if (losesOwner) {
    const others = await sql`
      SELECT email FROM users
      WHERE role = 'owner' AND disabled_at IS NULL AND id <> ${current.id}`;
    if (!others.some((o) => isEmailAllowed(String(o.email)))) {
      return { ok: false, status: 409, error: "Debe quedar al menos un owner activo." };
    }
  }

  const disabledAt = nextActive ? null : activeChanged ? new Date().toISOString() : toIso(row.disabled_at);
  const updated = await sql`
    UPDATE users SET
      role = ${nextRole},
      brand_ids = ${JSON.stringify(nextBrands)}::jsonb,
      disabled_at = ${disabledAt}
    WHERE id = ${current.id}
    RETURNING id, email, name, avatar_url, role, brand_ids, disabled_at, created_at, last_login_at`;
  // Al quitar el acceso se borran también sus enlaces de correo pendientes.
  if (!nextActive) {
    await sql`UPDATE login_tokens SET used_at = now() WHERE email = ${current.email} AND used_at IS NULL`;
  }
  return { ok: true, member: rowToMember(updated[0]) };
}

/**
 * ¿La aprobación guardada en posts.approved_by sigue valiendo para publicar
 * en esa marca? Sí si es 'owner' (valor viejo / dueño de respaldo) o un
 * usuario activo, en la lista blanca, con rol owner o aprobador y acceso a la
 * marca. Se evalúa al publicar: si a quien aprobó le quitan el permiso, sus
 * aprobaciones dejan de salir.
 */
export async function approverCanPublish(
  sql: Sql,
  approvedBy: string | null | undefined,
  brandId: string
): Promise<boolean> {
  if (!approvedBy) return false;
  if (approvedBy === PSEUDO_OWNER_ID) return true;
  const user = await findActiveUser(sql, approvedBy);
  return user !== null && canApprove(user.role) && brandAllowed(user, brandId);
}

// ---------------------------------------------------------------------------
// Ayudas para las rutas API.

/** Quién llama: una persona (con rol y marcas vigentes), un agente o el cron. */
export type Caller =
  | { kind: "human"; user: SessionUser }
  | { kind: "agent" }
  | { kind: "cron" };

export async function getCaller(headers: Headers): Promise<Caller | null> {
  const claims = await getSessionClaims(headers);
  if (claims) {
    // Cookie válida pero usuario dado de baja: no se cae al bearer.
    const user = await getSessionUser(headers);
    return user ? { kind: "human", user } : null;
  }
  const bearer = await getBearerPrincipal(headers);
  return bearer ? { kind: bearer } : null;
}

/** Agentes y cron no tienen límite de marcas; las personas, el suyo. */
export function callerCanSeeBrand(caller: Caller, brandId: string | null | undefined): boolean {
  return caller.kind !== "human" || brandAllowed(caller.user, brandId);
}

/** null = todas las marcas. */
export function callerBrandScope(caller: Caller): string[] | null {
  return caller.kind === "human" ? brandScope(caller.user) : null;
}

/** Personas: owner, aprobador o editor. Agentes: sí (solo borradores; las rutas lo limitan). */
export function callerCanEdit(caller: Caller): boolean {
  return caller.kind === "agent" || (caller.kind === "human" && canEdit(caller.user.role));
}

export function unauthorizedResponse(): Response {
  return Response.json({ error: "No autorizado: inicia sesión en /login." }, { status: 401 });
}

export function brandForbiddenResponse(): Response {
  return Response.json({ error: "No tienes acceso a esta marca." }, { status: 403 });
}

export function readOnlyResponse(): Response {
  return Response.json(
    { error: "Tu rol es lector: puedes ver, pero no crear ni editar." },
    { status: 403 }
  );
}

/** Quién llama, o la respuesta 401 lista para devolver. */
export async function requireCaller(request: Request): Promise<Caller | Response> {
  return (await getCaller(request.headers)) ?? unauthorizedResponse();
}

/**
 * Exige una PERSONA con sesión y uno de esos roles. Devuelve el usuario o la
 * respuesta 401/403 lista para devolver:
 *   const user = await requireRole(request, ["owner"]);
 *   if (user instanceof Response) return user;
 */
export async function requireRole(
  request: Request,
  roles: readonly Role[]
): Promise<SessionUser | Response> {
  const caller = await getCaller(request.headers);
  if (!caller) return unauthorizedResponse();
  if (caller.kind !== "human") {
    return Response.json(
      {
        error:
          "Esto lo hace una persona con su sesión iniciada. Los agentes solo leen y crean/editan borradores.",
      },
      { status: 403 }
    );
  }
  if (!roles.includes(caller.user.role)) {
    const allowed = roles.map((r) => ROLE_LABELS[r].toLowerCase()).join(" o ");
    return Response.json(
      { error: `Tu rol (${ROLE_LABELS[caller.user.role].toLowerCase()}) no permite esto. Hace falta: ${allowed}.` },
      { status: 403 }
    );
  }
  return caller.user;
}

/**
 * 401/403 si quien llama no es una persona con permiso de aprobar (owner o
 * aprobador). Se conserva el nombre viejo: antes solo existía Gonzalo.
 */
export async function requireOwner(request: Request): Promise<Response | null> {
  const r = await requireRole(request, APPROVER_ROLES);
  return r instanceof Response ? r : null;
}

/**
 * Para rutas que cambian algo de UNA marca y piden rol de aprobador: exige una
 * persona owner o aprobador Y con acceso a esa marca. Devuelve el usuario o la
 * respuesta 401/403 lista. Usar esto (y no requireOwner a solas) en cualquier
 * ruta que reciba el id de la marca.
 */
export async function requireApproverForBrand(
  request: Request,
  brandId: string | null | undefined
): Promise<SessionUser | Response> {
  const user = await requireRole(request, APPROVER_ROLES);
  if (user instanceof Response) return user;
  if (!brandAllowed(user, brandId)) return brandForbiddenResponse();
  return user;
}

/**
 * Para rutas que reciben brand_id: 401 sin credencial, 403 si una persona
 * limitada pide otra marca. null = adelante.
 */
export async function denyBrandAccess(
  request: Request,
  brandId: string | null | undefined
): Promise<Response | null> {
  const caller = await getCaller(request.headers);
  if (!caller) return unauthorizedResponse();
  if (brandId && !callerCanSeeBrand(caller, brandId)) return brandForbiddenResponse();
  return null;
}

/**
 * Para rutas que crean o cambian algo de una marca (borradores, medios,
 * aprendizajes…): 401 sin credencial, 403 al lector y a quien no ve la marca.
 * Devuelve quien llama si procede.
 */
export async function requireBrandWrite(
  request: Request,
  brandId: string | null | undefined
): Promise<Caller | Response> {
  const caller = await getCaller(request.headers);
  if (!caller) return unauthorizedResponse();
  if (caller.kind === "cron") {
    return Response.json({ error: "CRON_SECRET solo sirve para /api/queue/run." }, { status: 403 });
  }
  if (brandId && !callerCanSeeBrand(caller, brandId)) return brandForbiddenResponse();
  if (!callerCanEdit(caller)) return readOnlyResponse();
  return caller;
}
