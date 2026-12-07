// POST /api/youtube-lab/search — busca videos top de un nicho y guarda
// los candidatos en youtube_analyses.
//
// Body: { "nicho": "agencias web México", "maxResultados": 10, "brand_id": "brand-ndg" }
// Cuota: cada búsqueda cuesta 100 unidades de las 10,000 diarias. Los
// candidatos se guardan con sus estadísticas REALES (vistas, likes,
// comentarios, engagement calculado) y con retention_proxy marcado como
// "pendiente de análisis completo": nunca se inventan cifras. El guion y
// la transcripción solo se generan en /analyze.

import { randomUUID } from "crypto";
import { callerCanSeeBrand, requireBrandWrite, type Caller } from "@/lib/auth";
import { getSql, dbNotConfiguredResponse } from "@/lib/db";
import {
  buscarTopVideos,
  analyzeTitlePatterns,
  type TopVideoCandidate,
} from "@/lib/youtube-lab";
import type { YouTubeAnalysis } from "@/lib/types";

async function saveCandidate(
  sql: NonNullable<ReturnType<typeof getSql>>,
  candidate: TopVideoCandidate,
  brandId: string | null
): Promise<YouTubeAnalysis> {
  const id = randomUUID();
  const rows = (await sql`
    INSERT INTO youtube_analyses
      (id, video_id, title, channel, channel_id, views, likes, comments,
       duration_seconds, published_at, engagement_rate, retention_proxy,
       thumbnail_notes, title_patterns, transcript_summary, script_adapted,
       annotations, brand_id)
    VALUES (
      ${id}, ${candidate.videoId}, ${candidate.title}, ${candidate.channel},
      ${candidate.channelId}, ${candidate.views}, ${candidate.likes},
      ${candidate.comments}, ${candidate.durationSeconds},
      ${candidate.publishedAt}, ${candidate.engagementRate},
      'Pendiente: análisis completo no realizado aún. Usa POST /api/youtube-lab/analyze para calcular el proxy de retención, la transcripción y el guion.',
      ${"Miniatura no analizada en la búsqueda: solo se guardó su URL. Ver POST /api/youtube-lab/analyze."},
      ${analyzeTitlePatterns(candidate.title).summary},
      NULL, NULL, '', ${brandId}
    )
    ON CONFLICT (video_id) DO UPDATE SET
      title = EXCLUDED.title,
      channel = EXCLUDED.channel,
      views = EXCLUDED.views,
      likes = EXCLUDED.likes,
      comments = EXCLUDED.comments,
      duration_seconds = EXCLUDED.duration_seconds,
      engagement_rate = EXCLUDED.engagement_rate,
      title_patterns = EXCLUDED.title_patterns,
      brand_id = COALESCE(youtube_analyses.brand_id, EXCLUDED.brand_id)
    RETURNING id, video_id, title, channel, channel_id, views, likes,
      comments, duration_seconds, published_at, engagement_rate,
      retention_proxy, thumbnail_notes, title_patterns, transcript_summary,
      script_adapted, annotations, brand_id, created_at
  `) as unknown as YouTubeAnalysis[];
  return rows[0] as YouTubeAnalysis;
}

/**
 * Si el video ya tenía el análisis de OTRA marca (el upsert devuelve esa fila),
 * quien busca solo ve los datos públicos de YouTube: nada del guion, la
 * transcripción, las notas ni la marca.
 */
function visibleTo(caller: Caller, row: YouTubeAnalysis): YouTubeAnalysis {
  if (!row.brand_id || callerCanSeeBrand(caller, row.brand_id)) return row;
  return {
    ...row,
    brand_id: null,
    transcript_summary: null,
    script_adapted: null,
    annotations: "",
    retention_proxy: "",
    thumbnail_notes: "",
  };
}

export async function POST(request: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();

  const raw = (await request.json().catch(() => null)) as {
    nicho?: string;
    query?: string;
    maxResultados?: number;
    max_results?: number;
    brand_id?: string | null;
  } | null;
  // La UI manda "query" y el MCP "nicho": se aceptan ambos nombres.
  const body = raw
    ? {
        nicho: typeof raw.nicho === "string" ? raw.nicho : raw.query,
        maxResultados: raw.maxResultados ?? raw.max_results,
        brand_id: raw.brand_id,
      }
    : null;
  if (typeof body?.nicho !== "string" || !body.nicho.trim()) {
    return Response.json(
      { error: "Falta nicho en el body." },
      { status: 400 }
    );
  }
  const caller = await requireBrandWrite(request, body.brand_id ?? null);
  if (caller instanceof Response) return caller;

  try {
    const candidates = await buscarTopVideos(
      body.nicho,
      body.maxResultados ?? 10
    );
    const saved: YouTubeAnalysis[] = [];
    for (const c of candidates) {
      saved.push(visibleTo(caller, await saveCandidate(sql, c, body.brand_id ?? null)));
    }
    return Response.json({
      nicho: body.nicho,
      cuota_nota:
        "Cada búsqueda cuesta 100 unidades de las 10,000 diarias de la YouTube Data API v3. Los candidatos quedan guardados para no re-buscar.",
      candidates: saved,
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Error buscando videos." },
      { status: 502 }
    );
  }
}
