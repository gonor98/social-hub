// Roles de las personas que entran a Social Hub (sin base de datos ni red:
// se usa igual en el middleware Edge, en las rutas y en las pruebas).
//
//   owner     — todo: aprueba, programa, publica, responde, conecta cuentas
//               y administra el equipo (/equipo). Siempre ve todas las marcas.
//   aprobador — aprueba, programa, publica, responde y conecta cuentas en
//               sus marcas.
//   editor    — crea y edita borradores (posts, borradores de respuesta).
//   lector    — solo ve.
//
// Los agentes (MCP_TOKEN) y el cron (CRON_SECRET) NO son personas: no tienen
// rol y nunca obtienen una sesión humana (ver lib/session.ts).

export type Role = "owner" | "aprobador" | "editor" | "lector";

export const ROLES: readonly Role[] = ["owner", "aprobador", "editor", "lector"];

/** Pueden aprobar, programar, publicar, responder la bandeja y conectar cuentas. */
export const APPROVER_ROLES: readonly Role[] = ["owner", "aprobador"];

/** Pueden crear y editar borradores. */
export const EDITOR_ROLES: readonly Role[] = ["owner", "aprobador", "editor"];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Dueño",
  aprobador: "Aprobador",
  editor: "Editor",
  lector: "Lector",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Todo, incluido el equipo. Ve todas las marcas.",
  aprobador: "Aprueba, programa, publica, responde y conecta cuentas.",
  editor: "Crea y edita borradores. No aprueba ni publica.",
  lector: "Solo ve.",
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function canApprove(role: Role): boolean {
  return APPROVER_ROLES.includes(role);
}

export function canEdit(role: Role): boolean {
  return EDITOR_ROLES.includes(role);
}

/** Persona con sesión iniciada (lo que devuelve getSessionUser). */
export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** Marcas que puede ver y tocar. Vacío = todas. */
  brandIds: string[];
  avatarUrl?: string | null;
}

/** true si la persona puede ver y tocar esa marca (lista vacía = todas; owner = todas). */
export function brandAllowed(
  user: Pick<SessionUser, "role" | "brandIds">,
  brandId: string | null | undefined
): boolean {
  if (user.role === "owner" || user.brandIds.length === 0) return true;
  return typeof brandId === "string" && user.brandIds.includes(brandId);
}

/** null = todas las marcas; si no, la lista a la que se limita la persona. */
export function brandScope(user: Pick<SessionUser, "role" | "brandIds">): string[] | null {
  return user.role === "owner" || user.brandIds.length === 0 ? null : [...user.brandIds];
}
