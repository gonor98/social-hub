// GET /api/youtube-lab/[id] — lee un análisis guardado.
// PATCH /api/youtube-lab/[id] — actualiza sus anotaciones.
//
// PATCH body: { "annotations": "texto libre de Gonzalo" }
// Solo se edita el campo annotations: los datos medidos (vistas, likes,
// engagement…) son de la API y no se reescriben a mano.

import { getSql, dbNotConfiguredResponse } from "@/lib/db";
import type { YouTubeAnalysis } from "@/lib/types";

interface RouteParams {
  params: { id: string };
}

export async function GET(_request: Request, { params }: RouteParams) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  const rows = (await sql`
    SELECT id, video_id, title, channel, channel_id, views, likes,
      comments, duration_seconds, published_at, engagement_rate,
      retention_proxy, thumbnail_notes, title_patterns, transcript_summary,
      script_adapted, annotations, brand_id, created_at
    FROM youtube_analyses
    WHERE id = ${params.id}
  `) as unknown as YouTubeAnalysis[];
  if (!rows[0]) {
    return Response.json(
      { error: `No hay análisis con id ${params.id}.` },
      { status: 404 }
    );
  }
  return Response.json(rows[0]);
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  const body = (await request.json().catch(() => null)) as {
    annotations?: string;
  } | null;
  if (typeof body?.annotations !== "string") {
    return Response.json(
      { error: "Falta annotations (string) en el body." },
      { status: 400 }
    );
  }

  const rows = (await sql`
    UPDATE youtube_analyses
    SET annotations = ${body.annotations}
    WHERE id = ${params.id}
    RETURNING id, video_id, title, channel, channel_id, views, likes,
      comments, duration_seconds, published_at, engagement_rate,
      retention_proxy, thumbnail_notes, title_patterns, transcript_summary,
      script_adapted, annotations, brand_id, created_at
  `) as unknown as YouTubeAnalysis[];
  if (!rows[0]) {
    return Response.json(
      { error: `No hay análisis con id ${params.id}.` },
      { status: 404 }
    );
  }
  return Response.json(rows[0]);
}
