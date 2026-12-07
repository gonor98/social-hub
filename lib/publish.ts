// Procesador de la cola de publicación.
// Solo publica posts con status="scheduled", approved=true y scheduled_at
// vencido, aprobados por una PERSONA que hoy puede aprobar esa marca:
// posts.approved_by guarda el users.id de quien aprobó (owner o aprobador,
// activo, en la lista blanca y con acceso a la marca) o el valor viejo
// 'owner' (dueño de respaldo). La aprobación solo la fija una sesión humana
// (lib/approval.ts), nunca un agente ni este procesador; y se revisa otra
// vez al publicar: si a quien aprobó le quitan el permiso, su post no sale.
// Cada intento actualiza status, external_ids y error en la base de datos;
// los errores de la API se guardan tal cual (sin tokens) para que se vean en
// la cola.

import { decryptToken, encryptToken } from "./crypto";
import { getSql } from "./db";
import { approverCanPublish } from "./users";
import { refreshLongLivedToken } from "./connectors/meta";
import {
  getProvider,
  type PublishMedia,
  type PublishResult,
} from "./connectors/index";
import type { Platform, Post, PostKind } from "./types";

interface PostRow {
  id: string;
  brand_id: string;
  account_ids: unknown;
  kind: string;
  text: string;
  media_ids: unknown;
  status: string;
  scheduled_at: string | null;
  published_at: string | null;
  approved: boolean;
  approved_at: string | null;
  approved_by: string | null;
  external_ids: unknown;
  error: string | null;
}

interface AccountRow {
  id: string;
  brand_id: string;
  platform: string;
  display_name: string;
  handle: string;
  external_id: string;
  status: string;
  encrypted_access_token: string | null;
  encrypted_refresh_token: string | null;
  token_expires_at: string | null;
}

interface MediaRow {
  id: string;
  url: string;
  type: string;
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function asRecord(value: unknown): Record<string, string> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return asRecord(parsed);
    } catch {
      return {};
    }
  }
  return {};
}

export interface PublishOutcome {
  postId: string;
  outcome: "published" | "failed" | "manual" | "skipped";
  externalIds?: Record<string, string>;
  error?: string;
  manualSteps?: string[];
}

export interface RunDueSummary {
  processed: number;
  published: number;
  failed: number;
  manual: number;
  skipped: number;
  results: PublishOutcome[];
}

/**
 * Publica un solo post (ya aprobado) en todas sus cuentas.
 * Devuelve el resultado sin lanzar: el error queda en posts.error.
 */
export async function publishPost(postId: string): Promise<PublishOutcome> {
  const sql = getSql();
  if (!sql) {
    return {
      postId,
      outcome: "failed",
      error: "Base de datos no configurada (DATABASE_URL).",
    };
  }

  const postRows = (await sql`SELECT * FROM posts WHERE id = ${postId}`) as PostRow[];
  const post = postRows[0];
  if (!post) {
    return { postId, outcome: "failed", error: "Post no encontrado." };
  }
  if (!post.approved || !(await approverCanPublish(sql, post.approved_by, post.brand_id))) {
    return {
      postId,
      outcome: "skipped",
      error:
        "El post no tiene una aprobación vigente (owner o aprobador con acceso a la marca). Nada se publica sin aprobación humana desde la web.",
    };
  }
  if (post.status === "published") {
    return {
      postId,
      outcome: "skipped",
      error: "El post ya estaba publicado.",
    };
  }

  const accountIds = asStringArray(post.account_ids);
  const mediaIds = asStringArray(post.media_ids);
  if (accountIds.length === 0) {
    await markFailed(sql, postId, "El post no tiene cuentas asignadas.");
    return { postId, outcome: "failed", error: "El post no tiene cuentas asignadas." };
  }

  // Medios del post, en el orden de media_ids. Solo valen los de la MISMA marca
  // del post: si alguno es de otra marca (o ya no existe) el post no sale.
  let media: PublishMedia[] = [];
  if (mediaIds.length > 0) {
    // jsonb en vez de ANY($1): lib/db.ts manda los arreglos como texto JSON.
    const mediaRows = (await sql`SELECT * FROM media_items
      WHERE brand_id = ${post.brand_id}
        AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(mediaIds)}::jsonb))`) as MediaRow[];
    const byId = new Map(mediaRows.map((m) => [m.id, m]));
    if (new Set(mediaIds).size !== byId.size) {
      const msg = "Algunos medios del post no son de la marca del post o ya no existen. Corrige los medios y vuelve a aprobar.";
      await markFailed(sql, postId, msg);
      return { postId, outcome: "failed", error: msg };
    }
    media = mediaIds
      .map((id) => byId.get(id))
      .filter((m): m is MediaRow => Boolean(m))
      .map((m) => ({
        url: m.url,
        type: m.type === "video" ? ("video" as const) : ("image" as const),
      }));
  }

  // Solo cuentas de la misma marca del post: quien aprobó lo hizo para esa marca.
  const accountRows = (await sql`SELECT * FROM social_accounts
    WHERE id IN (SELECT jsonb_array_elements_text(${JSON.stringify(accountIds)}::jsonb))
      AND brand_id = ${post.brand_id}`) as AccountRow[];
  if (accountRows.length === 0) {
    const msg = "Las cuentas asignadas no existen, fueron desconectadas o son de otra marca.";
    await markFailed(sql, postId, msg);
    return { postId, outcome: "failed", error: msg };
  }

  // Toma el post de forma atómica: si otra ejecución (cron y dueño a la vez)
  // ya lo está publicando, esta no lo duplica.
  const claimed = (await sql`UPDATE posts SET status = 'publishing', updated_at = now()
    WHERE id = ${postId} AND status NOT IN ('publishing', 'published')
      AND approved = true AND approved_by = ${post.approved_by}
    RETURNING id`) as { id: string }[];
  if (claimed.length === 0) {
    return { postId, outcome: "skipped", error: "El post ya se está publicando o cambió de estado." };
  }

  const externalIds = asRecord(post.external_ids);
  const errors: string[] = [];
  const manualNotes: string[] = [];
  let anyPublished = false;

  for (const account of accountRows) {
    const platform = account.platform as Platform;
    // Reintento de una publicación parcial: no duplicar donde ya salió.
    if (externalIds[platform]) continue;
    const provider = getProvider(platform);
    if (!account.encrypted_access_token) {
      errors.push(`${platform}: cuenta desconectada (sin token).`);
      continue;
    }
    let accessToken: string;
    try {
      accessToken = decryptToken(account.encrypted_access_token);
    } catch {
      errors.push(`${platform}: no se pudo descifrar el token. Reconecta la cuenta.`);
      continue;
    }

    // Renovar el token si caducó y hay con qué hacerlo. Meta no tiene
    // refresh token: se re-intercambia el token de larga duración vigente.
    if (account.token_expires_at && new Date(account.token_expires_at) <= new Date()) {
      try {
        const refreshed = account.encrypted_refresh_token
          ? await provider.refreshToken(decryptToken(account.encrypted_refresh_token))
          : await refreshLongLivedToken(accessToken);
        accessToken = refreshed.accessToken;
        const expiresAt = refreshed.expiresInSeconds
          ? new Date(Date.now() + refreshed.expiresInSeconds * 1000).toISOString()
          : null;
        await sql`UPDATE social_accounts SET
          encrypted_access_token = ${encryptToken(refreshed.accessToken)},
          encrypted_refresh_token = ${refreshed.refreshToken ? encryptToken(refreshed.refreshToken) : account.encrypted_refresh_token},
          token_expires_at = ${expiresAt},
          status = 'connected'
          WHERE id = ${account.id}`;
      } catch (e) {
        errors.push(
          `${platform}: el token caducó y no se pudo renovar (${e instanceof Error ? e.message : "error desconocido"}). Reconecta la cuenta.`
        );
        await sql`UPDATE social_accounts SET status = 'expired' WHERE id = ${account.id}`;
        continue;
      }
    }

    let result: PublishResult;
    try {
      result = await provider.publish({
        text: post.text,
        kind: post.kind as PostKind,
        media,
        accessToken,
        accountExternalId: account.external_id,
      });
    } catch (e) {
      errors.push(`${platform}: ${e instanceof Error ? e.message : "error desconocido"}`);
      continue;
    }

    if (result.manual) {
      // Ej. stories de Instagram: la API no lo permite; se deja la nota
      // de pasos manuales en el error y NO se marca como publicado.
      const steps = (result.manualSteps ?? ["Publicación manual requerida."]).join(" ");
      manualNotes.push(`${platform}: ${steps}`);
      continue;
    }
    if (result.externalId) {
      externalIds[platform] = result.externalId;
      anyPublished = true;
    }
  }

  if (manualNotes.length > 0 && !anyPublished && errors.length === 0) {
    const note = `MANUAL: ${manualNotes.join(" ")}`;
    await sql`UPDATE posts SET status = 'failed', error = ${note}, external_ids = ${JSON.stringify(externalIds)}::jsonb, updated_at = now() WHERE id = ${postId}`;
    return { postId, outcome: "manual", error: note, manualSteps: manualNotes, externalIds };
  }

  if (errors.length > 0 && !anyPublished) {
    const message = errors.join(" ");
    await markFailed(sql, postId, message, externalIds);
    return { postId, outcome: "failed", error: message, externalIds };
  }

  // Publicación parcial: al menos una plataforma publicó; el resto queda
  // en el error para reintentarlo sin duplicar lo ya publicado.
  const status = errors.length > 0 || manualNotes.length > 0 ? "failed" : "published";
  const errorMsg =
    errors.length > 0 || manualNotes.length > 0
      ? [...errors, ...manualNotes.map((m) => `MANUAL: ${m}`)].join(" ")
      : null;
  if (anyPublished) {
    await sql`UPDATE posts SET status = ${status}, published_at = now(), error = ${errorMsg}, external_ids = ${JSON.stringify(externalIds)}::jsonb, updated_at = now() WHERE id = ${postId}`;
  } else {
    await sql`UPDATE posts SET status = ${status}, error = ${errorMsg}, external_ids = ${JSON.stringify(externalIds)}::jsonb, updated_at = now() WHERE id = ${postId}`;
  }
  return {
    postId,
    outcome: anyPublished ? "published" : "failed",
    externalIds,
    error: errorMsg ?? undefined,
    manualSteps: manualNotes.length > 0 ? manualNotes : undefined,
  };
}

async function markFailed(
  sql: NonNullable<ReturnType<typeof getSql>>,
  postId: string,
  message: string,
  externalIds: Record<string, string> = {}
): Promise<void> {
  await sql`UPDATE posts SET status = 'failed', error = ${message}, external_ids = ${JSON.stringify(externalIds)}::jsonb, updated_at = now() WHERE id = ${postId}`;
}

/**
 * Toma los posts programados, aprobados y vencidos y los publica. Es la
 * función que ejecuta el endpoint POST /api/queue/run y el servidor MCP.
 * `brands`: una marca, una lista de marcas (persona limitada) o nada (todas).
 */
export async function runDuePosts(brands?: string | readonly string[] | null): Promise<RunDueSummary> {
  const sql = getSql();
  if (!sql) {
    return {
      processed: 0,
      published: 0,
      failed: 0,
      manual: 0,
      skipped: 0,
      results: [
        {
          postId: "",
          outcome: "failed",
          error: "Base de datos no configurada (DATABASE_URL).",
        },
      ],
    };
  }

  const scope = brands == null ? null : typeof brands === "string" ? [brands] : [...brands];
  if (scope && scope.length === 0) {
    return { processed: 0, published: 0, failed: 0, manual: 0, skipped: 0, results: [] };
  }
  // Primer filtro en SQL (quien aprobó sigue activo y con permiso para esa
  // marca); publishPost lo vuelve a revisar con la lista blanca.
  const due = (
    scope
      ? await sql`SELECT p.id FROM posts p LEFT JOIN users u ON u.id = p.approved_by
          WHERE p.brand_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(scope)}::jsonb))
            AND p.status = 'scheduled' AND p.approved = true
            AND p.scheduled_at IS NOT NULL AND p.scheduled_at <= now()
            AND (p.approved_by = 'owner' OR (u.id IS NOT NULL AND u.disabled_at IS NULL
              AND (u.role = 'owner' OR (u.role = 'aprobador'
                AND (u.brand_ids = '[]'::jsonb OR u.brand_ids @> jsonb_build_array(p.brand_id))))))
          ORDER BY p.scheduled_at ASC`
      : await sql`SELECT p.id FROM posts p LEFT JOIN users u ON u.id = p.approved_by
          WHERE p.status = 'scheduled' AND p.approved = true
            AND p.scheduled_at IS NOT NULL AND p.scheduled_at <= now()
            AND (p.approved_by = 'owner' OR (u.id IS NOT NULL AND u.disabled_at IS NULL
              AND (u.role = 'owner' OR (u.role = 'aprobador'
                AND (u.brand_ids = '[]'::jsonb OR u.brand_ids @> jsonb_build_array(p.brand_id))))))
          ORDER BY p.scheduled_at ASC`
  ) as { id: string }[];

  const results: PublishOutcome[] = [];
  for (const row of due) {
    results.push(await publishPost(row.id));
  }

  return {
    processed: results.length,
    published: results.filter((r) => r.outcome === "published").length,
    failed: results.filter((r) => r.outcome === "failed").length,
    manual: results.filter((r) => r.outcome === "manual").length,
    skipped: results.filter((r) => r.outcome === "skipped").length,
    results,
  };
}

export type { Post };
