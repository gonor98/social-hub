// Puerta de aprobación: NADA se publica, envía ni comenta sin el "sí" de una
// PERSONA con permiso de aprobar (rol owner o aprobador), y ese "sí" solo
// cuenta si viene de su sesión (cookie firmada + usuario vigente en la base,
// ver lib/auth.ts). Un agente que manda approved=true en el cuerpo o en un
// argumento de MCP NO aprueba nada: recibe 403. Un editor tampoco.
//
// - Agentes y editores crean y editan borradores (approved=false).
// - owner/aprobador aprueban/programan desde la Cola o el Compositor, y
//   envían respuestas desde el Inbox, solo en sus marcas.
// - Cada aprobación queda en posts.approved_by = <id del usuario> con fecha
//   ('owner' para el dueño de respaldo con contraseña y posts viejos). La
//   cola (lib/publish.ts) solo publica si ese usuario SIGUE teniendo permiso
//   de aprobar en esa marca.
// - Editar un post aprobado (texto, tipo, cuentas, medios o fecha) le
//   quita la aprobación: hay que volver a aprobarlo.

import {
  brandAllowed,
  canApprove,
  canEdit,
  type SessionUser,
} from "./roles";
import { getCaller, type Caller } from "./users";
import type { Post, PostKind, PostStatus } from "./types";

/** Valor viejo de approved_by (y el del dueño de respaldo): la cola lo sigue aceptando. */
export const APPROVER_OWNER = "owner";

export const OWNER_ONLY_MESSAGE =
  "Solo una persona con rol owner o aprobador, con su sesión iniciada en Social Hub, puede aprobar, programar, publicar o enviar. Los agentes (MCP) y los editores solo crean y editan borradores.";

export const READ_ONLY_MESSAGE = "Tu rol es lector: puedes ver, pero no crear ni editar.";
export const BRAND_MESSAGE = "No tienes acceso a esta marca.";

const KINDS: PostKind[] = ["post", "carousel", "story", "short", "video"];

/**
 * Quién actúa: una persona (SessionUser con rol vigente), un agente, el cron
 * o nadie. Las cadenas "agent"/"cron" se aceptan como antes; una persona
 * SIEMPRE llega como SessionUser (nunca como la cadena "owner").
 */
export type Actor = SessionUser | "agent" | "cron" | null;

export type Denied = { ok: false; status: 400 | 401 | 403 | 404 | 409; error: string };

function human(actor: Actor): SessionUser | null {
  return actor !== null && typeof actor === "object" ? actor : null;
}

/** Convierte lo que devuelve getCaller en un Actor. */
export function actorFromCaller(caller: Caller | null): Actor {
  if (!caller) return null;
  return caller.kind === "human" ? caller.user : caller.kind;
}

export async function getActor(headers: Headers): Promise<Actor> {
  return actorFromCaller(await getCaller(headers));
}

/** Decide si una acción de envío real (publicar, responder) está aprobada. */
export function checkApproval(
  actor: Actor,
  body: unknown
): { ok: true; user: SessionUser } | Denied {
  if (actor === null) {
    return { ok: false, status: 401, error: "No autorizado: inicia sesión en /login." };
  }
  const user = human(actor);
  if (!user || !canApprove(user.role)) {
    return { ok: false, status: 403, error: OWNER_ONLY_MESSAGE };
  }
  const approved =
    body !== null && typeof body === "object" && (body as Record<string, unknown>).approved === true;
  if (!approved) {
    return {
      ok: false,
      status: 403,
      error: "Falta confirmar la aprobación explícita (approved=true). Nada se envía solo.",
    };
  }
  return { ok: true, user };
}

/** Nombre viejo (antes solo existía Gonzalo). */
export const checkOwnerApproval = checkApproval;

export function deniedResponse(denied: Denied): Response {
  return Response.json({ error: denied.error }, { status: denied.status });
}

/**
 * Para rutas que envían algo real: devuelve la persona que aprueba o la
 * respuesta 401/403 lista para devolver. La ruta aún debe revisar la marca.
 */
export async function requireApproval(
  request: Request,
  body: unknown
): Promise<SessionUser | Response> {
  const check = checkApproval(await getActor(request.headers), body);
  return check.ok ? check.user : deniedResponse(check);
}

/** Igual que requireApproval, con la forma vieja: null si procede. */
export async function requireOwnerApproval(
  request: Request,
  body: unknown
): Promise<Response | null> {
  const r = await requireApproval(request, body);
  return r instanceof Response ? r : null;
}

function parseIsoDate(value: unknown): string | null | undefined | "invalid" {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? "invalid" : new Date(ms).toISOString();
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** 401 sin nadie; 403 al lector y a quien no ve la marca (404 si se pide `hide`). */
function checkCanTouch(actor: Actor, brandId: string, hide = false): Denied | null {
  if (actor === null) return { ok: false, status: 401, error: "No autorizado: inicia sesión en /login." };
  if (actor === "cron") return { ok: false, status: 403, error: "CRON_SECRET solo sirve para /api/queue/run." };
  const user = human(actor);
  if (!user) return null; // agente: solo borradores (las reglas de abajo lo limitan)
  if (!brandAllowed(user, brandId)) {
    return hide
      ? { ok: false, status: 404, error: "Post no encontrado." }
      : { ok: false, status: 403, error: BRAND_MESSAGE };
  }
  if (!canEdit(user.role)) return { ok: false, status: 403, error: READ_ONLY_MESSAGE };
  return null;
}

function approverId(actor: Actor): string | null {
  const user = human(actor);
  return user && canApprove(user.role) ? user.id : null;
}

export interface PostCreatePlan {
  kind: PostKind;
  status: PostStatus;
  scheduled_at: string | null;
  approved: boolean;
  approved_at: string | null;
  approved_by: string | null;
}

/**
 * POST /api/posts. Todo nace borrador. Solo owner/aprobador (con acceso a la
 * marca) pueden crear un post ya aprobado (y programado si trae fecha). Si
 * un agente o un editor proponen fecha, se guarda como fecha sugerida en el
 * borrador; no se programa. El lector no crea.
 */
export function planPostCreate(
  actor: Actor,
  body: Record<string, unknown>,
  nowIso: string
): { ok: true; plan: PostCreatePlan } | Denied {
  const brandId = typeof body.brand_id === "string" ? body.brand_id : "";
  const denied = checkCanTouch(actor, brandId);
  if (denied) return denied;
  const wantsApprove = body.approved === true;
  const approver = approverId(actor);
  if (wantsApprove && !approver) {
    return { ok: false, status: 403, error: OWNER_ONLY_MESSAGE };
  }
  if (body.kind !== undefined && !(KINDS as unknown[]).includes(body.kind)) {
    return { ok: false, status: 400, error: `kind inválido. Usa: ${KINDS.join(", ")}.` };
  }
  const scheduled = parseIsoDate(body.scheduled_at);
  if (scheduled === "invalid") {
    return { ok: false, status: 400, error: "scheduled_at no es una fecha ISO 8601 válida." };
  }
  const scheduledAt = scheduled ?? null;
  return {
    ok: true,
    plan: {
      kind: (body.kind as PostKind | undefined) ?? "post",
      status: wantsApprove && scheduledAt ? "scheduled" : "draft",
      scheduled_at: scheduledAt,
      approved: wantsApprove,
      approved_at: wantsApprove ? nowIso : null,
      approved_by: wantsApprove ? approver : null,
    },
  };
}

export interface PostPatchPlan {
  kind: PostKind;
  text: string;
  account_ids: string[];
  media_ids: string[];
  status: PostStatus;
  scheduled_at: string | null;
  approved: boolean;
  approved_at: string | null;
  approved_by: string | null;
}

/**
 * PATCH /api/posts/[id].
 * - Aprobar (approved=true) o programar (status=scheduled): solo owner o
 *   aprobador con acceso a la marca; queda approved_by = su id.
 * - approved=false o status=draft (quitar aprobación / desprogramar):
 *   agentes, editores y aprobadores, porque solo reduce riesgo.
 * - Cambiar texto, tipo, cuentas, medios o fecha de un post aprobado le quita
 *   la aprobación (y lo regresa a borrador), salvo que quien aprueba lo haga
 *   en la misma petición.
 * - Lector: nada. Persona sin acceso a la marca: 404 (no ve el post).
 * - Publicado o publicándose: no se edita.
 */
export function planPostPatch(
  current: Post,
  body: Record<string, unknown>,
  actor: Actor,
  nowIso: string
): { ok: true; plan: PostPatchPlan } | Denied {
  const denied = checkCanTouch(actor, current.brand_id, true);
  if (denied) return denied;
  if (current.status === "published" || current.status === "publishing") {
    return {
      ok: false,
      status: 409,
      error: "Este post ya se publicó o se está publicando: no se edita. Crea uno nuevo.",
    };
  }
  const wantsApprove = body.approved === true;
  const wantsUnapprove = body.approved === false;
  const wantsSchedule = body.status === "scheduled";
  const approver = approverId(actor);
  if ((wantsApprove || wantsSchedule) && !approver) {
    return { ok: false, status: 403, error: OWNER_ONLY_MESSAGE };
  }
  if (body.kind !== undefined && !(KINDS as unknown[]).includes(body.kind)) {
    return { ok: false, status: 400, error: `kind inválido. Usa: ${KINDS.join(", ")}.` };
  }
  const scheduled = parseIsoDate(body.scheduled_at);
  if (scheduled === "invalid") {
    return { ok: false, status: 400, error: "scheduled_at no es una fecha ISO 8601 válida." };
  }

  const nextText = typeof body.text === "string" ? body.text : current.text;
  const nextKind = (body.kind as PostKind | undefined) ?? current.kind;
  const nextAccounts = Array.isArray(body.account_ids)
    ? body.account_ids.map(String)
    : current.account_ids;
  const nextMedia = Array.isArray(body.media_ids) ? body.media_ids.map(String) : current.media_ids;
  const nextScheduledAt = scheduled === undefined ? current.scheduled_at : scheduled;

  const contentChanged =
    nextText !== current.text ||
    nextKind !== current.kind ||
    !sameList(nextAccounts, current.account_ids) ||
    !sameList(nextMedia, current.media_ids) ||
    (scheduled !== undefined &&
      (nextScheduledAt === null || current.scheduled_at === null
        ? nextScheduledAt !== current.scheduled_at
        : Date.parse(nextScheduledAt) !== Date.parse(current.scheduled_at)));

  // Una aprobación sin approved_by (de antes de la revisión del 3-dic) no cuenta.
  let approved = current.approved && Boolean(current.approved_by);
  let approvedAt = approved ? current.approved_at : null;
  let approvedBy = approved ? current.approved_by : null;
  if (wantsApprove) {
    approved = true;
    approvedAt = nowIso;
    approvedBy = approver;
  } else if (wantsUnapprove || contentChanged) {
    approved = false;
    approvedAt = null;
    approvedBy = null;
  }

  let status: PostStatus;
  if (wantsSchedule) status = "scheduled";
  else if (body.status === "draft") status = "draft";
  else if (!approved && (current.status === "scheduled" || current.status === "failed")) status = "draft";
  else status = current.status;

  if (status === "scheduled") {
    if (!approved) {
      return { ok: false, status: 403, error: OWNER_ONLY_MESSAGE };
    }
    if (!nextScheduledAt) {
      return { ok: false, status: 400, error: "Para programar hace falta scheduled_at." };
    }
  }

  return {
    ok: true,
    plan: {
      kind: nextKind,
      text: nextText,
      account_ids: nextAccounts,
      media_ids: nextMedia,
      status,
      scheduled_at: nextScheduledAt ?? null,
      approved,
      approved_at: approvedAt,
      approved_by: approvedBy,
    },
  };
}
