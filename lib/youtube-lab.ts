// lib/youtube-lab.ts — Laboratorio de YouTube.
//
// Busca videos top de un nicho, analiza uno a fondo y genera un guion
// adaptado. Todo con la YouTube Data API v3 oficial (googleapis).
//
// CUOTA REAL DE LA API (Google Cloud, proyecto por defecto):
//   - 10,000 unidades de cuota al DÍA por proyecto.
//   - search.list cuesta 100 unidades por llamada.
//   - videos.list cuesta 1 unidad por llamada.
//   - Es decir: ~100 búsquedas al día como máximo si solo se busca, o
//     muchas más si se reutilizan videoIds ya guardados (videos.list es
//     casi gratis en cuota). El sync guarda candidatos para no re-buscar.
//   - Si se agota la cuota, la API responde 403 quotaExceeded y aquí se
//     devuelve un error claro, nunca datos falsos.
//
// LÍMITES DE HONESTIDAD (léelos antes de usar los resultados):
//   1. RETENCIÓN POR SEGUNDO NO EXISTE en la API pública. La curva de
//      retención absoluta solo vive en YouTube Studio del dueño del canal.
//      Aquí se calcula un PROXY (comentarios/vistas y likes/vistas) y se
//      etiqueta siempre como proxy, no como retención.
//   2. THUMBNAIL: la API solo da la URL y la resolución de la miniatura,
//      no su contenido. El análisis es OBSERVACIONAL (qué resoluciones
//      existen, si hay miniatura HD) y lo que se infiere del título y el
//      snippet. No hay visión por computador en la v1: nadie ha "visto" la
//      miniatura; no se afirma que tenga rostro, texto o contraste.
//   3. TRANSCRIPCIÓN: intento best-effort contra el endpoint de subtítulos
//      de YouTube (timedtext) con el videoId. Si el video no tiene
//      subtítulos (ni automáticos), el resumen es null y se dice claro.
//      No se inventa ninguna transcripción.
//   4. No se hace scraping de youtube.com: todo sale de la API oficial.
//
// Credenciales: YOUTUBE_API_KEY — API key de Google Cloud restringida a
// YouTube Data API v3. (No está en .env.example de la v1: añádela
// manualmente en Vercel. No uses la API key para métricas del canal propio;
// para eso está lib/analytics/youtube.ts con OAuth.)

import { randomUUID } from "crypto";
import { google } from "googleapis";
import { getEnv } from "./env";
import type { YouTubeAnalysis } from "./types";

/** Costes de cuota de la YouTube Data API v3 (unidades por llamada). */
export const YOUTUBE_QUOTA = {
  dailyUnits: 10_000,
  searchList: 100,
  videosList: 1,
} as const;

export interface TopVideoCandidate {
  videoId: string;
  title: string;
  channel: string;
  channelId: string | null;
  description: string;
  views: number;
  likes: number;
  comments: number;
  durationSeconds: number;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  engagementRate: number;
}

export interface TitlePatterns {
  lengthChars: number;
  lengthWords: number;
  hasNumber: boolean;
  isQuestion: boolean;
  uppercaseRatio: number; // 0–1 de letras en mayúscula.
  triggerWords: string[];
  summary: string;
}

const TRIGGER_WORDS = [
  "gratis",
  "gratis",
  "secreto",
  "error",
  "nunca",
  "siempre",
  "cómo",
  "como",
  "por qué",
  "porque",
  "mejor",
  "peor",
  "nuevo",
  "rápido",
  "fácil",
  "sin",
  "top",
  "guía",
  "paso a paso",
  "en 2026",
  "en 2025",
  "vs",
  "antes",
  "después",
  "todo",
  "nadie",
];

function getApiKey(): string {
  const key = getEnv("YOUTUBE_API_KEY");
  if (!key) {
    throw new Error(
      "Falta YOUTUBE_API_KEY: crea una API key en Google Cloud restringida a YouTube Data API v3 y añádela a las variables de entorno."
    );
  }
  return key;
}

function youtubeClient() {
  return google.youtube({ version: "v3", auth: getApiKey() });
}

/** Convierte una duración ISO 8601 (PT12M34S) a segundos. */
export function parseISO8601Duration(
  iso: string | null | undefined
): number {
  if (!iso) return 0;
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (
    Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
  );
}

export function formatDuration(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** (likes + comentarios) / vistas * 100. 0 si no hay vistas. */
export function computeEngagementRate(
  likes: number,
  comments: number,
  views: number
): number {
  if (views <= 0) return 0;
  return Number((((likes + comments) / views) * 100).toFixed(2));
}

/**
 * Patrones observables del título: longitud, números, pregunta,
 * proporción de mayúsculas y palabras gatillo. Es descripción, no juicio
 * de calidad: un título con números no es "mejor", solo tiene números.
 */
export function analyzeTitlePatterns(title: string): TitlePatterns {
  const words = title.split(/\s+/).filter(Boolean);
  const letters = title.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, "");
  const upper = (letters.match(/[A-ZÁÉÍÓÚÜÑ]/g) ?? []).length;
  const lower = title.toLowerCase();
  const triggerWords = Array.from(new Set(TRIGGER_WORDS)).filter((w) =>
    lower.includes(w)
  );
  const hasNumber = /\d/.test(title);
  const isQuestion = title.includes("?");
  const parts: string[] = [];
  parts.push(`${title.length} caracteres, ${words.length} palabras`);
  if (hasNumber) parts.push("incluye número(s)");
  if (isQuestion) parts.push("es pregunta");
  if (triggerWords.length > 0)
    parts.push(`palabras gatillo: ${triggerWords.join(", ")}`);
  if (upper > 0 && letters.length > 0)
    parts.push(`${Math.round((upper / letters.length) * 100)}% mayúsculas`);
  return {
    lengthChars: title.length,
    lengthWords: words.length,
    hasNumber,
    isQuestion,
    uppercaseRatio:
      letters.length > 0 ? Number((upper / letters.length).toFixed(2)) : 0,
    triggerWords,
    summary: parts.join("; ") + ".",
  };
}

/**
 * Notas OBSERVACIONALES de miniatura: solo lo que la API expone (qué
 * resoluciones existen y su URL). No hay visión por computador en la v1:
 * no se afirma nada sobre rostro, texto en la imagen ni contraste real.
 * Si Gonzalo quiere ese análisis, hay que descargar la imagen y pasarla
 * por un modelo de visión (fuera de la v1).
 */
export function thumbnailNotesFromApi(
  thumbnails:
    | {
        default?: { url?: string; width?: number; height?: number };
        medium?: { url?: string; width?: number; height?: number };
        high?: { url?: string; width?: number; height?: number };
        standard?: { url?: string; width?: number; height?: number };
        maxres?: { url?: string; width?: number; height?: number };
      }
    | undefined
    | null,
  title: string
): string {
  if (!thumbnails) {
    return "La API no devolvió miniaturas para este video.";
  }
  const available = (["default", "medium", "high", "standard", "maxres"] as const).filter(
    (k) => thumbnails[k]?.url
  );
  const best = thumbnails.maxres ?? thumbnails.standard ?? thumbnails.high;
  const notes: string[] = [
    `Miniatura disponible en: ${available.join(", ") || "ninguna"}.`,
  ];
  if (best?.width && best?.height) {
    notes.push(
      `La mayor resolución es ${best.width}x${best.height} (${best.width >= 1280 ? "HD, apta para portada" : "baja resolución"}).`
    );
  }
  notes.push(
    "Análisis observacional (v1): la API no revela el contenido de la imagen. No se puede afirmar si hay rostro, texto o contraste sin verla; eso requiere visión por computador, fuera de la v1."
  );
  const titleWords = title.split(/\s+/).filter((w) => w.length > 3);
  if (titleWords.length > 0) {
    notes.push(
      `El título usa palabras como "${titleWords.slice(0, 3).join('", "')}": si la miniatura repite alguna, hay coherencia título-miniatura; si no, es un dato a verificar viendo la imagen.`
    );
  }
  return notes.join(" ");
}

/**
 * Proxy de retención: la API pública NO da retención por segundo.
 * Se aproxima con comentarios/vistas y likes/vistas, que correlacionan
 * con interacción pero NO miden cuántos segundos ve la gente.
 */
export function retentionProxyText(
  likes: number,
  comments: number,
  views: number,
  durationSeconds: number
): string {
  if (views <= 0) {
    return "Sin vistas registradas: no se puede calcular ni el proxy de retención.";
  }
  const likeRate = ((likes / views) * 100).toFixed(2);
  const commentRate = ((comments / views) * 100).toFixed(2);
  return (
    `PROXY (no es retención real): likes/vistas ${likeRate}%, comentarios/vistas ${commentRate}%. ` +
    `Duración ${formatDuration(durationSeconds)}. ` +
    `La retención por segundo NO la publica la API: solo el dueño del canal la ve en YouTube Studio. ` +
    `Un video largo con muchos comentarios suele indicar que la gente llegó lejos, pero eso es una inferencia, no una medición.`
  );
}

function stripXmlTags(text: string): string {
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resumen de transcripción, best-effort, vía el endpoint de subtítulos de
 * YouTube (timedtext). Intenta español y luego inglés. Devuelve null si el
 * video no tiene subtítulos (ni automáticos): en ese caso NO se inventa
 * ningún resumen. El resumen es un extracto real de los subtítulos, no una
 * paráfrasis generada: primeros ~1,200 caracteres + conteo de palabras.
 */
export async function fetchTranscriptSummary(
  videoId: string
): Promise<{ summary: string | null; note: string }> {
  for (const lang of ["es", "en"]) {
    try {
      const res = await fetch(
        `https://video.google.com/timedtext?lang=${lang}&v=${encodeURIComponent(videoId)}`,
        { headers: { "User-Agent": "SocialHub/1.0" } }
      );
      if (!res.ok) continue;
      const xml = await res.text();
      const texts = Array.from(
        xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)
      )
        .map((m) => stripXmlTags(m[1] ?? ""))
        .filter(Boolean);
      if (texts.length === 0) continue;
      const full = texts.join(" ");
      const wordCount = full.split(/\s+/).filter(Boolean).length;
      const excerpt =
        full.length > 1200 ? full.slice(0, 1200).trim() + "…" : full;
      return {
        summary: excerpt,
        note: `Subtítulos en "${lang}" (${wordCount} palabras aprox.). Extracto literal del inicio de la transcripción; no es un resumen redactado.`,
      };
    } catch {
      continue;
    }
  }
  return {
    summary: null,
    note: "Sin subtítulos disponibles (ni automáticos) para este video: no se pudo obtener transcripción y no se inventó ninguna.",
  };
}

/**
 * Busca los videos con más vistas de un nicho.
 * Cuota: search.list = 100 unidades + videos.list = 1 unidad por llamada.
 * Con la cuota diaria de 10,000 unidades, ~100 búsquedas al día como
 * máximo. Guarda los candidatos en youtube_analyses desde la ruta API
 * para no gastar cuota re-buscando lo mismo.
 */
export async function buscarTopVideos(
  nicho: string,
  maxResultados = 10
): Promise<TopVideoCandidate[]> {
  const cleanNicho = nicho.trim();
  if (!cleanNicho) {
    throw new Error("Falta el nicho: escribe un tema para buscar videos top.");
  }
  const limit = Math.min(Math.max(maxResultados, 1), 50);
  const yt = youtubeClient();
  let search;
  try {
    search = await yt.search.list({
      part: ["snippet"],
      q: cleanNicho,
      type: ["video"],
      order: "viewCount",
      maxResults: limit,
      regionCode: "MX",
      relevanceLanguage: "es",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error desconocido";
    if (msg.includes("quotaExceeded") || msg.includes("403")) {
      throw new Error(
        `Cuota de YouTube Data API agotada o denegada (10,000 unidades/día; cada búsqueda cuesta 100). Detalle: ${msg}`
      );
    }
    throw new Error(`YouTube Data API devolvió un error: ${msg}`);
  }
  const ids = (search.data.items ?? [])
    .map((it) => it.id?.videoId)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return [];

  const videos = await yt.videos.list({
    part: ["snippet", "statistics", "contentDetails"],
    id: ids,
  });

  return (videos.data.items ?? []).map((v) => {
    const stats = v.statistics ?? {};
    const views = Number(stats.viewCount ?? 0);
    const likes = Number(stats.likeCount ?? 0);
    const comments = Number(stats.commentCount ?? 0);
    return {
      videoId: v.id ?? "",
      title: v.snippet?.title ?? "Sin título",
      channel: v.snippet?.channelTitle ?? "Sin canal",
      channelId: v.snippet?.channelId ?? null,
      description: v.snippet?.description ?? "",
      views,
      likes,
      comments,
      durationSeconds: parseISO8601Duration(v.contentDetails?.duration),
      publishedAt: v.snippet?.publishedAt ?? null,
      thumbnailUrl:
        v.snippet?.thumbnails?.maxres?.url ??
        v.snippet?.thumbnails?.high?.url ??
        v.snippet?.thumbnails?.medium?.url ??
        null,
      engagementRate: computeEngagementRate(likes, comments, views),
    };
  });
}

/**
 * Analiza un video a fondo: engagement, proxy de retención, patrones de
 * título, notas de miniatura, resumen de transcripción y guion adaptado.
 * Devuelve un YouTubeAnalysis listo para guardar (brand_id se asigna en
 * la ruta API).
 */
export async function analyzeVideo(
  videoId: string,
  brandId: string | null = null
): Promise<YouTubeAnalysis> {
  const cleanId = videoId.trim();
  if (!cleanId) throw new Error("Falta el videoId de YouTube.");
  const yt = youtubeClient();
  const res = await yt.videos.list({
    part: ["snippet", "statistics", "contentDetails"],
    id: [cleanId],
  });
  const v = res.data.items?.[0];
  if (!v) {
    throw new Error(
      `No se encontró el video ${cleanId} en YouTube (puede ser privado, eliminado o el ID es incorrecto).`
    );
  }
  const stats = v.statistics ?? {};
  const views = Number(stats.viewCount ?? 0);
  const likes = Number(stats.likeCount ?? 0);
  const comments = Number(stats.commentCount ?? 0);
  const title = v.snippet?.title ?? "Sin título";
  const durationSeconds = parseISO8601Duration(v.contentDetails?.duration);
  const patterns = analyzeTitlePatterns(title);
  const transcript = await fetchTranscriptSummary(cleanId);

  return {
    id: randomUUID(),
    video_id: cleanId,
    title,
    channel: v.snippet?.channelTitle ?? "Sin canal",
    channel_id: v.snippet?.channelId ?? null,
    views,
    likes,
    comments,
    duration_seconds: durationSeconds,
    published_at: v.snippet?.publishedAt ?? null,
    engagement_rate: computeEngagementRate(likes, comments, views),
    retention_proxy: retentionProxyText(likes, comments, views, durationSeconds),
    thumbnail_notes: thumbnailNotesFromApi(
      v.snippet?.thumbnails as
        | {
            default?: { url?: string; width?: number; height?: number };
            medium?: { url?: string; width?: number; height?: number };
            high?: { url?: string; width?: number; height?: number };
            standard?: { url?: string; width?: number; height?: number };
            maxres?: { url?: string; width?: number; height?: number };
          }
        | undefined,
      title
    ),
    title_patterns: patterns.summary,
    transcript_summary: transcript.summary
      ? `${transcript.note}\n\n${transcript.summary}`
      : transcript.note,
    script_adapted: buildAdaptedScript({
      title,
      channel: v.snippet?.channelTitle ?? "Sin canal",
      views,
      likes,
      comments,
      durationSeconds,
      patterns,
      transcriptExcerpt: transcript.summary,
    }),
    annotations: "",
    brand_id: brandId,
    created_at: new Date().toISOString(),
  };
}

interface ScriptInput {
  title: string;
  channel: string;
  views: number;
  likes: number;
  comments: number;
  durationSeconds: number;
  patterns: TitlePatterns;
  transcriptExcerpt: string | null;
}

/**
 * Guion adaptado con estructura gancho-desarrollo-cierre, derivado SOLO
 * de los datos reales del análisis (título, patrones, transcripción si la
 * hay). No inventa datos del video original: donde no hay transcripción
 * lo dice y deja el hueco para que Gonzalo lo complete.
 */
export function buildAdaptedScript(input: ScriptInput): string {
  const { title, channel, views, patterns, transcriptExcerpt } = input;
  const lines: string[] = [];
  lines.push(`GUION ADAPTADO — basado en "${title}" (${channel}).`);
  lines.push(
    `Referencia real: ${views.toLocaleString("es-MX")} vistas. Patrón de título observado: ${patterns.summary}`
  );
  lines.push("");
  lines.push("1) GANCHO (primeros 5–10 segundos)");
  lines.push(
    `   Abre con la promesa del título original, en tus palabras: "${title}". ` +
      `Si el título es pregunta, responde la pregunta en la primera frase; si tiene número, anuncia el número ("3 errores…", "5 pasos…"). ` +
      `No presentes tu nombre antes del gancho: primero el beneficio, luego quién habla.`
  );
  lines.push("");
  lines.push("2) DESARROLLO (cuerpo)");
  if (transcriptExcerpt) {
    lines.push(
      "   El video original desarrolla estos puntos (extracto real de sus subtítulos):"
    );
    lines.push(`   "${transcriptExcerpt.slice(0, 600)}${transcriptExcerpt.length > 600 ? "…" : ""}"`);
    lines.push(
      "   Adapta cada punto a tu caso real (ndg / PropMatch / Finple / marca personal): cambia los ejemplos por clientes o proyectos tuyos, con cifras que puedas comprobar. No repitas afirmaciones del original que no puedas verificar."
    );
  } else {
    lines.push(
      "   [SIN TRANSCRIPCIÓN: el video original no tiene subtítulos disponibles. Mira el video y anota aquí sus 3–5 puntos principales antes de grabar.]"
    );
  }
  lines.push(
    "   Estructura sugerida: un punto por bloque, con un ejemplo concreto por bloque y una frase de transición entre bloques."
  );
  lines.push("");
  lines.push("3) CIERRE (últimos 15–20 segundos)");
  lines.push(
    "   Resume en una frase lo que el espectador ya puede hacer, y cierra con UNA sola llamada a la acción (comentar, seguir o visitar ndg.com.mx). No pidas tres cosas a la vez."
  );
  lines.push("");
  lines.push("GUÍA DE ESTILO (para todos tus videos de este nicho)");
  lines.push(
    `   - Títulos: ${patterns.hasNumber ? "los números funcionan en este nicho; úsalos cuando sean reales." : "este nicho no abusa de números en el título; no fuerces uno."} ${patterns.isQuestion ? "Las preguntas también aparecen: úsalas cuando tengas la respuesta en el video." : ""}`
  );
  lines.push(
    "   - Duración: apunta a la duración del video original solo si tu contenido la llena; un video corto y completo rinde más que uno largo con relleno."
  );
  lines.push(
    "   - Miniatura: coherente con el título (misma promesa en imagen y texto), texto grande y legible en móvil. La v1 no analiza la imagen; verifícala a ojo antes de publicar."
  );
  return lines.join("\n");
}
