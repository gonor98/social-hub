// Puerta de aprobación: NADA se publica, envía ni comenta sin el "sí" de
// Gonzalo, y ese "sí" solo cuenta si viene de SU sesión (cookie firmada,
// ver lib/auth.ts). Un agente que manda approved=true en el cuerpo o en un
// argumento de MCP NO aprueba nada: recibe 403.
//
// - Los agentes crean y editan borradores (approved=false).
// - Gonzalo aprueba/programa desde la Cola (PATCH /api/posts/[id]) o el
//   Compositor, y envía respuestas desde el Inbox.
// - Cada aprobación queda en posts.approved_by = 'owner' con fecha. La cola
//   (lib/publish.ts) solo publica posts con approved_by = 'owner'.
// - Editar un post aprobado (texto, tipo, cuentas, medios o fecha) le
//   quita la aprobación: hay que volver a aprobarlo.

import { getPrincipal, type Principal } from "./auth";
import type { Post, PostKind, PostStatus } from "./types";

export const APPROVER_OWNER = "owner";

export const OWNER_ONLY_MESSAGE =
  "Solo Gonzalo, con su sesión iniciada en Social Hub, puede aprobar, programar, publicar o enviar. Los agentes (MCP) solo crean y editan borradores.";

const KINDS: PostKind[] = ["post", "carousel", "story", "short", "video"];

export type Denied = { ok: false; status: 400 | 401 | 403 | 409; error: string };

/** Decide si una acción de envío real (publicar, responder) está aprobada. */
export function checkOwnerApproval(
  principal: Principal | null,
  body: unknown
): { ok: true } | Denied {
  if (principal === null) {
    return { ok: false, status: 401, error: "No autorizado: inicia sesión en /login." };
  }
  if (principal !== "owner") {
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
  return { ok: true };
}

export function deniedResponse(denied: Denied): Response {
  return Response.json({ error: denied.error }, { status: denied.status });
}

/** Para rutas que envían algo real: null si procede, o la respuesta 401/403. */
export async function requireOwnerApproval(
  request: Request,
  body: unknown
): Promise<Response | null> {
  const check = checkOwnerApproval(await getPrincipal(request.headers), body);
  return check.ok ? null : deniedResponse(check);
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

export interface PostCreatePlan {
  kind: PostKind;
  status: PostStatus;
  scheduled_at: string | null;
  approved: boolean;
  approved_at: string | null;
  approved_by: string | null;
}

/**
 * POST /api/posts. Todo nace borrador. Solo el dueño puede crear un post ya
 * aprobado (y programado si trae fecha). Si un agente propone fecha, se
 * guarda como fecha sugerida en el borrador; no se programa.
 */
export function planPostCreate(
  principal: Principal | null,
  body: Record<string, unknown>,
  nowIso: string
): { ok: true; plan: PostCreatePlan } | Denied {
  const wantsApprove = body.approved === true;
  if (wantsApprove && principal !== "owner") {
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
      approved_by: wantsApprove ? APPROVER_OWNER : null,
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
 * - Aprobar (approved=true) o programar (status=scheduled): solo el dueño.
 * - approved=false o status=draft (quitar aprobación / desprogramar): cualquiera
 *   autenticado, porque solo reduce riesgo.
 * - Cambiar texto, tipo, cuentas, medios o fecha de un post aprobado le quita
 *   la aprobación (y lo regresa a borrador), salvo que el dueño apruebe en la
 *   misma petición.
 * - Publicado o publicándose: no se edita.
 */
export function planPostPatch(
  current: Post,
  body: Record<string, unknown>,
  principal: Principal | null,
  nowIso: string
): { ok: true; plan: PostPatchPlan } | Denied {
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
  if ((wantsApprove || wantsSchedule) && principal !== "owner") {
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

  let approved = current.approved && current.approved_by === APPROVER_OWNER;
  let approvedAt = approved ? current.approved_at : null;
  let approvedBy = approved ? APPROVER_OWNER : null;
  if (wantsApprove) {
    approved = true;
    approvedAt = nowIso;
    approvedBy = APPROVER_OWNER;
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
