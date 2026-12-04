// /api/learnings — notas de aprendizaje por marca.
//
// GET ?brand_id= — lista las notas de la marca (más recientes primero).
// POST — crea una nota: { "brand_id", "title", "body", "evidence": "" }.
// "evidence" debe citar de dónde salió el aprendizaje (un análisis de
// YouTube, un snapshot de métricas, un experimento): sin evidencia es
// solo una opinión y se guarda como tal, pero el campo existe para
// obligar a pensar en la fuente.

import { randomUUID } from "crypto";
import { denyBrandAccess, requireBrandWrite } from "@/lib/auth";
import { getSql, dbNotConfiguredResponse } from "@/lib/db";
import type { LearningNote } from "@/lib/types";

export async function GET(request: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  const { searchParams } = new URL(request.url);
  const brandId = searchParams.get("brand_id");
  const denied = await denyBrandAccess(request, brandId);
  if (denied) return denied;
  if (!brandId) {
    return Response.json(
      { error: "Falta brand_id en la query (?brand_id=...)." },
      { status: 400 }
    );
  }
  const notes = (await sql`
    SELECT id, brand_id, title, body, evidence, created_at
    FROM learning_notes
    WHERE brand_id = ${brandId}
    ORDER BY created_at DESC
    LIMIT 100
  `) as unknown as LearningNote[];
  return Response.json({ brand_id: brandId, notes });
}

export async function POST(request: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  const body = (await request.json().catch(() => null)) as {
    brand_id?: string;
    title?: string;
    body?: string;
    evidence?: string;
  } | null;
  if (!body?.brand_id || !body?.title?.trim() || !body?.body?.trim()) {
    return Response.json(
      { error: "Faltan brand_id, title o body en el body." },
      { status: 400 }
    );
  }
  const caller = await requireBrandWrite(request, body.brand_id);
  if (caller instanceof Response) return caller;
  const id = randomUUID();
  const rows = (await sql`
    INSERT INTO learning_notes (id, brand_id, title, body, evidence)
    VALUES (${id}, ${body.brand_id}, ${body.title.trim()}, ${body.body.trim()},
      ${body.evidence ?? ""})
    RETURNING id, brand_id, title, body, evidence, created_at
  `) as unknown as LearningNote[];
  return Response.json(rows[0], { status: 201 });
}
