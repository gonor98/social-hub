import { randomUUID } from "node:crypto";
import { callerCanSeeBrand, denyBrandAccess, requireBrandWrite } from "../../../lib/auth";
import { dbNotConfiguredResponse, getSql } from "../../../lib/db";
import { assertSafeUrlSyntax, SafeFetchError } from "../../../lib/safe-fetch";
import type { MediaItem } from "../../../lib/types";

function rowToMedia(row: Record<string, unknown>): MediaItem {
  return {
    id: String(row.id),
    brand_id: String(row.brand_id),
    url: String(row.url),
    type: row.type === "video" ? "video" : "image",
    width: row.width === null || row.width === undefined ? null : Number(row.width),
    height:
      row.height === null || row.height === undefined ? null : Number(row.height),
    created_at: String(row.created_at),
  };
}

/** GET /api/media?brand_id= — medios de una marca. */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const brandId = searchParams.get("brand_id");
  const denied = await denyBrandAccess(req, brandId);
  if (denied) return denied;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  if (!brandId) {
    return Response.json(
      { error: "brand_id es obligatorio." },
      { status: 400 }
    );
  }
  const rows = (await sql`SELECT * FROM media_items WHERE brand_id = ${brandId} ORDER BY created_at DESC`) as Record<string, unknown>[];
  return Response.json({ media: rows.map(rowToMedia) });
}

/**
 * POST /api/media — registrar un medio por URL (v1: sin subida binaria
 * directa; el archivo debe estar ya alojado en una URL pública https).
 * Body: { brand_id, url, type: "image" | "video" }
 */
export async function POST(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }
  const brandId = typeof body.brand_id === "string" ? body.brand_id : "";
  const url = typeof body.url === "string" ? body.url.trim() : "";
  const type = body.type === "video" ? "video" : "image";
  if (!brandId) {
    return Response.json({ error: "brand_id es obligatorio." }, { status: 400 });
  }
  const caller = await requireBrandWrite(req, brandId);
  if (caller instanceof Response) return caller;
  // Solo https y hacia un host público (sin credenciales, "localhost" ni IPs
  // privadas): la URL se descarga al publicar (lib/safe-fetch.ts repite la
  // revisión con DNS y valida cada redirección).
  try {
    assertSafeUrlSyntax(url);
  } catch (e) {
    return Response.json(
      { error: e instanceof SafeFetchError ? e.message : "La URL del medio no es válida." },
      { status: 400 }
    );
  }
  const id = `media-${randomUUID()}`;
  const rows = (await sql`
    INSERT INTO media_items (id, brand_id, url, type)
    VALUES (${id}, ${brandId}, ${url}, ${type})
    RETURNING *
  `) as Record<string, unknown>[];
  return Response.json({ media: rowToMedia(rows[0]) }, { status: 201 });
}

/**
 * DELETE /api/media?id= — eliminar un medio registrado.
 * (Extra dentro de este mismo archivo: la biblioteca necesita borrar.)
 * Owner, aprobador o editor con acceso a la marca del medio.
 */
export async function DELETE(req: Request) {
  const caller = await requireBrandWrite(req, null);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return Response.json({ error: "id es obligatorio." }, { status: 400 });
  }
  const rows = (await sql`SELECT id, brand_id FROM media_items WHERE id = ${id}`) as Record<
    string,
    unknown
  >[];
  if (rows.length === 0 || !callerCanSeeBrand(caller, String(rows[0].brand_id))) {
    return Response.json({ error: "Medio no encontrado." }, { status: 404 });
  }
  await sql`DELETE FROM media_items WHERE id = ${id}`;
  return Response.json({ ok: true });
}
