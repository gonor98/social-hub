import { randomUUID } from "node:crypto";
import { APPROVER_ROLES, brandScope, callerBrandScope, requireCaller, requireRole } from "../../../lib/auth";
import { dbNotConfiguredResponse, getSql } from "../../../lib/db";
import type { Brand } from "../../../lib/types";

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function rowToBrand(row: Record<string, unknown>): Brand {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    color: String(row.color ?? "#c08a4b"),
    description: String(row.description ?? ""),
    created_at: String(row.created_at),
  };
}

/** GET /api/brands — lista de marcas (una persona limitada solo ve las suyas). */
export async function GET(req: Request) {
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const rows = (await sql`SELECT * FROM brands ORDER BY created_at ASC`) as Record<
    string,
    unknown
  >[];
  const scope = callerBrandScope(caller);
  const visible = scope ? rows.filter((r) => scope.includes(String(r.id))) : rows;
  return Response.json({ brands: visible.map(rowToBrand) });
}

/**
 * POST /api/brands — crear marca. Body: { name, description?, color? }
 * Solo owner o aprobador sin límite de marcas (los agentes no crean marcas).
 */
export async function POST(req: Request) {
  const user = await requireRole(req, APPROVER_ROLES);
  if (user instanceof Response) return user;
  if (brandScope(user)) {
    return Response.json(
      { error: "Crear marcas es de un owner o de un aprobador con acceso a todas las marcas." },
      { status: 403 }
    );
  }
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return Response.json({ error: "El nombre de la marca es obligatorio." }, { status: 400 });
  }
  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  const color =
    typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color)
      ? body.color
      : "#c08a4b";
  const slug = slugify(name);
  if (!slug) {
    return Response.json({ error: "No se pudo generar un slug para ese nombre." }, { status: 400 });
  }
  const id = `brand-${randomUUID()}`;
  try {
    const rows = (await sql`
      INSERT INTO brands (id, name, slug, color, description)
      VALUES (${id}, ${name}, ${slug}, ${color}, ${description})
      RETURNING *
    `) as Record<string, unknown>[];
    return Response.json({ brand: rowToBrand(rows[0]) }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error al crear la marca.";
    const conflict = msg.includes("duplicate") || msg.includes("unique");
    return Response.json(
      { error: conflict ? "Ya existe una marca con ese nombre/slug." : msg },
      { status: conflict ? 409 : 500 }
    );
  }
}
