// POST /api/youtube-lab/analyze — analiza un video a fondo y lo guarda.
//
// Body: { "videoId": "dQw4w9WgXcQ", "brand_id": "brand-ndg" }
// Calcula engagement, proxy de retención (NO retención real: la API
// pública no la da), patrones de título, notas de miniatura, resumen de
// transcripción (best-effort, null si no hay subtítulos) y guion adaptado.
// Cuota: videos.list cuesta 1 unidad.
// La tabla guarda un análisis por video (video_id único). Si el video ya tiene
// el análisis de OTRA marca, no se reescribe: 409. Un análisis sin marca (un
// candidato de la búsqueda) sí lo adopta la marca que lo analiza.

import { requireBrandWrite } from "@/lib/auth";
import { getSql, dbNotConfiguredResponse } from "@/lib/db";
import { analyzeVideo } from "@/lib/youtube-lab";
import type { YouTubeAnalysis } from "@/lib/types";

export async function POST(request: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  const body = (await request.json().catch(() => null)) as {
    videoId?: string;
    brand_id?: string | null;
  } | null;
  if (!body?.videoId?.trim()) {
    return Response.json(
      { error: "Falta videoId en el body." },
      { status: 400 }
    );
  }
  const caller = await requireBrandWrite(request, body.brand_id ?? null);
  if (caller instanceof Response) return caller;

  try {
    const analysis = await analyzeVideo(
      body.videoId,
      body.brand_id ?? null
    );
    const rows = (await sql`
      INSERT INTO youtube_analyses
        (id, video_id, title, channel, channel_id, views, likes, comments,
         duration_seconds, published_at, engagement_rate, retention_proxy,
         thumbnail_notes, title_patterns, transcript_summary, script_adapted,
         annotations, brand_id)
      VALUES (
        ${analysis.id}, ${analysis.video_id}, ${analysis.title},
        ${analysis.channel}, ${analysis.channel_id}, ${analysis.views},
        ${analysis.likes}, ${analysis.comments}, ${analysis.duration_seconds},
        ${analysis.published_at}, ${analysis.engagement_rate},
        ${analysis.retention_proxy}, ${analysis.thumbnail_notes},
        ${analysis.title_patterns}, ${analysis.transcript_summary},
        ${analysis.script_adapted}, ${analysis.annotations}, ${analysis.brand_id}
      )
      ON CONFLICT (video_id) DO UPDATE SET
        title = EXCLUDED.title,
        channel = EXCLUDED.channel,
        channel_id = EXCLUDED.channel_id,
        views = EXCLUDED.views,
        likes = EXCLUDED.likes,
        comments = EXCLUDED.comments,
        duration_seconds = EXCLUDED.duration_seconds,
        published_at = EXCLUDED.published_at,
        engagement_rate = EXCLUDED.engagement_rate,
        retention_proxy = EXCLUDED.retention_proxy,
        thumbnail_notes = EXCLUDED.thumbnail_notes,
        title_patterns = EXCLUDED.title_patterns,
        transcript_summary = EXCLUDED.transcript_summary,
        script_adapted = EXCLUDED.script_adapted,
        brand_id = COALESCE(youtube_analyses.brand_id, EXCLUDED.brand_id)
      WHERE youtube_analyses.brand_id IS NULL
         OR youtube_analyses.brand_id = EXCLUDED.brand_id
      RETURNING id, video_id, title, channel, channel_id, views, likes,
        comments, duration_seconds, published_at, engagement_rate,
        retention_proxy, thumbnail_notes, title_patterns, transcript_summary,
        script_adapted, annotations, brand_id, created_at
    `) as unknown as YouTubeAnalysis[];
    if (!rows[0]) {
      // El WHERE del upsert no dejó actualizar: el video es de otra marca.
      return Response.json(
        {
          error:
            "Este video ya tiene un análisis guardado de otra marca y no se puede reescribir. Si de verdad lo necesita tu marca, pídelo a un owner.",
        },
        { status: 409 }
      );
    }
    return Response.json(rows[0]);
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Error analizando el video." },
      { status: 502 }
    );
  }
}
