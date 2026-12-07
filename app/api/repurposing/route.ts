// /api/repurposing — trabajos de repurposing.
//
// GET ?brand_id= — lista los trabajos de la marca (más recientes primero).
// POST — crea un trabajo en estado "draft" (nunca publica nada).
//   Body para video: { "brand_id", "source_kind": "video",
//     "source_ref": "<video_id o id de youtube_analyses>",
//     "analysis": { ...YouTubeAnalysis } }
//   Body para post: { "brand_id", "source_kind": "post",
//     "source_ref": "<id del post>", "post": { ...Post } }
//   Body con salidas ya armadas: { "brand_id", "source_kind", "source_ref",
//     "outputs": [{ "kind", "title", "notes" }] }
// Si no se pasa "analysis" ni "post" ni "outputs", se intenta leer el
// origen desde la BD (youtube_analyses por video_id, posts por id).

import { callerCanSeeBrand, denyBrandAccess, requireBrandWrite } from "@/lib/auth";
import { getSql, dbNotConfiguredResponse } from "@/lib/db";
import {
  repurposeFromVideo,
  repurposeFromPost,
  buildRepurposeJob,
  type RepurposeOutput,
} from "@/lib/repurposing";
import type { Post, RepurposeJob, YouTubeAnalysis } from "@/lib/types";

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
  const jobs = (await sql`
    SELECT id, brand_id, source_kind, source_ref, outputs, status, created_at
    FROM repurpose_jobs
    WHERE brand_id = ${brandId}
    ORDER BY created_at DESC
    LIMIT 100
  `) as unknown as RepurposeJob[];
  return Response.json({ brand_id: brandId, jobs });
}

export async function POST(request: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  const body = (await request.json().catch(() => null)) as {
    brand_id?: string;
    source_kind?: "video" | "post";
    source_ref?: string;
    analysis?: YouTubeAnalysis;
    post?: Post;
    outputs?: RepurposeOutput[];
  } | null;
  if (!body?.brand_id || !body?.source_kind || !body?.source_ref) {
    return Response.json(
      { error: "Faltan brand_id, source_kind (video|post) o source_ref en el body." },
      { status: 400 }
    );
  }
  const caller = await requireBrandWrite(request, body.brand_id);
  if (caller instanceof Response) return caller;

  let outputs: RepurposeOutput[];
  if (body.outputs && body.outputs.length > 0) {
    outputs = body.outputs;
  } else if (body.source_kind === "video") {
    let analysis = body.analysis;
    if (!analysis) {
      const rows = (await sql`
        SELECT id, video_id, title, channel, channel_id, views, likes,
          comments, duration_seconds, published_at, engagement_rate,
          retention_proxy, thumbnail_notes, title_patterns,
          transcript_summary, script_adapted, annotations, brand_id, created_at
        FROM youtube_analyses
        WHERE video_id = ${body.source_ref} OR id = ${body.source_ref}
        LIMIT 1
      `) as unknown as YouTubeAnalysis[];
      analysis = rows[0];
      // Un análisis ligado a una marca solo lo lee quien ve esa marca (sin marca = candidato compartido).
      // Se responde igual que si no existiera: no revela que es de otra marca.
      if (analysis?.brand_id && !callerCanSeeBrand(caller, String(analysis.brand_id))) analysis = undefined;
    }
    if (!analysis) {
      return Response.json(
        {
          error:
            "No se encontró el análisis del video. Analízalo primero con POST /api/youtube-lab/analyze o pasa \"analysis\" en el body.",
        },
        { status: 404 }
      );
    }
    outputs = repurposeFromVideo(analysis);
  } else {
    let post = body.post;
    if (!post) {
      const rows = (await sql`
        SELECT id, brand_id, account_ids, kind, text, media_ids, status,
          scheduled_at, published_at, approved, approved_at, external_ids,
          error, created_at, updated_at
        FROM posts
        WHERE id = ${body.source_ref}
        LIMIT 1
      `) as unknown as Post[];
      post = rows[0];
      // Una persona limitada no puede leer posts de otra marca por aquí.
      if (post && !callerCanSeeBrand(caller, String(post.brand_id))) post = undefined;
    }
    if (!post) {
      return Response.json(
        {
          error:
            "No se encontró el post. Pasa \"post\" en el body o crea el post primero.",
        },
        { status: 404 }
      );
    }
    outputs = repurposeFromPost(post);
  }

  const job = buildRepurposeJob(
    body.brand_id,
    body.source_kind,
    body.source_ref,
    outputs
  );
  const rows = (await sql`
    INSERT INTO repurpose_jobs (id, brand_id, source_kind, source_ref, outputs, status)
    VALUES (${job.id}, ${job.brand_id}, ${job.source_kind}, ${job.source_ref},
      ${JSON.stringify(job.outputs)}::jsonb, ${job.status})
    RETURNING id, brand_id, source_kind, source_ref, outputs, status, created_at
  `) as unknown as RepurposeJob[];
  return Response.json(rows[0] ?? job, { status: 201 });
}
