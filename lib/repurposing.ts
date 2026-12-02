// lib/repurposing.ts — Repurposing: un video o post → varias salidas.
//
// Genera PLANES de contenido como datos estructurados (no publica nada:
// todo nace como borrador y solo se publica con aprobación explícita de
// Gonzalo, ver lib/approval.ts). Los planes se guardan en repurpose_jobs
// con status "draft".
//
// HONESTIDAD: los timestamps de los shorts son ORIENTATIVOS, calculados
// dividiendo la duración total del video en tercios. No salen de la
// transcripción por segundo (la API pública no da retención ni marcas de
// tiempo del contenido); si hay transcripción, los ganchos citan su
// extracto real, y si no la hay, el plan lo dice y deja el hueco.
//
// Salidas de un video: 3 shorts + 1 carrusel (8–10 diapositivas) + 3 posts
// de texto. Salidas de un post: variantes adaptadas a otras redes.

import { randomUUID } from "crypto";
import type { Post, PostKind, RepurposeJob, YouTubeAnalysis } from "./types";
import { formatDuration } from "./youtube-lab";

export interface RepurposeOutput {
  kind: PostKind;
  title: string;
  notes: string;
}

/** Momentos orientativos: tercios de la duración total del video. */
function thirdTimestamps(durationSeconds: number): string[] {
  if (durationSeconds <= 0) {
    return ["0:00 (inicio)", "0:00 (mitad aprox.)", "0:00 (cierre aprox.)"];
  }
  const t1 = 0;
  const t2 = Math.floor(durationSeconds / 3);
  const t3 = Math.floor((durationSeconds * 2) / 3);
  return [
    `${formatDuration(t1)} (inicio)`,
    `${formatDuration(t2)} (tercio medio)`,
    `${formatDuration(t3)} (último tercio)`,
  ];
}

/**
 * Plan de salidas a partir de un análisis de YouTube: 3 shorts con
 * ganchos y timestamps orientativos, 1 carrusel de 8–10 diapositivas y
 * 3 posts de texto. Todo deriva del título, los patrones y (si existe)
 * la transcripción real del análisis; nada se inventa.
 */
export function repurposeFromVideo(
  analysis: YouTubeAnalysis
): RepurposeOutput[] {
  const stamps = thirdTimestamps(analysis.duration_seconds);
  const hasTranscript =
    analysis.transcript_summary !== null &&
    !analysis.transcript_summary.startsWith("Sin subtítulos");
  const hookBase = analysis.title.replace(/[?¿!¡]+/g, "").trim();
  const engagement = analysis.engagement_rate;

  const shorts: RepurposeOutput[] = [0, 1, 2].map((i) => ({
    kind: "short" as PostKind,
    title: `Short ${i + 1} — "${hookBase}" (parte ${i + 1}/3)`,
    notes: [
      `Gancho (primeros 3 s): "${hookBase}" — la misma promesa del video original, en tus palabras.`,
      `Momento orientativo del video original: ${stamps[i]} de ${formatDuration(analysis.duration_seconds)} (timestamp calculado por tercios, no es una marca real de la transcripción).`,
      `Dato real del original: ${analysis.views.toLocaleString("es-MX")} vistas, engagement ${engagement}%.`,
      hasTranscript
        ? "Usa el extracto de la transcripción del análisis para citar una frase literal del original."
        : "Sin transcripción disponible: mira ese tramo del video y transcribe la frase exacta antes de grabar.",
      "Formato: vertical 9:16, subtítulos quemados, una sola idea por short, cierre con una llamada a la acción.",
    ].join("\n"),
  }));

  const carousel: RepurposeOutput = {
    kind: "carousel",
    title: `Carrusel — "${hookBase}" (8–10 diapositivas)`,
    notes: [
      "Diapositiva 1 (portada): el título del video original, sin clickbait que el contenido no cumpla.",
      "Diapositivas 2–3: el problema que el video resuelve, con un ejemplo real tuyo.",
      "Diapositivas 4–7: los puntos principales del video (uno por diapositiva).",
      hasTranscript
        ? "Diapositiva 8: una cita literal de la transcripción del análisis."
        : "Diapositiva 8: [sin transcripción: extrae una cita viendo el video].",
      "Diapositiva 9: qué puede hacer el lector hoy (paso concreto).",
      "Diapositiva 10 (cierre): una sola llamada a la acción + tu marca.",
      `Base real: video de ${analysis.channel} con ${analysis.views.toLocaleString("es-MX")} vistas. Patrones de título observados: ${analysis.title_patterns}`,
      "Si el video tiene menos de 4 puntos claros, usa 8 diapositivas (no rellenes hasta 10).",
    ].join("\n"),
  };

  const posts: RepurposeOutput[] = [
    {
      kind: "post",
      title: `Post 1 — La idea central de "${hookBase}"`,
      notes: `Texto corto (Instagram/LinkedIn): resume la idea central del video en 3–5 líneas y cierra preguntando a la audiencia. Dato real: ${analysis.views.toLocaleString("es-MX")} vistas en el original.`,
    },
    {
      kind: "post",
      title: `Post 2 — El error que el video corrige`,
      notes: `Texto medio: nombra el error o mito que el video desmonta, con un ejemplo real tuyo (cliente o proyecto). Sin transcripción no cites frases del original; ${hasTranscript ? "puedes citar el extracto del análisis." : "no hay transcripción: no cites frases que no verificaste."}`,
    },
    {
      kind: "post",
      title: "Post 3 — Detrás de cámaras / tu versión",
      notes:
        "Texto personal: cuenta cómo aplicarías tú lo del video en ndg / PropMatch / Finple, o qué harías distinto. Es tu opinión, no un resumen: aquí sí vale tu criterio.",
    },
  ];

  return [...shorts, carousel, ...posts];
}

/**
 * Variantes de un post existente para otras redes. Adapta longitud y
 * formato sin cambiar el mensaje: X/Threads corto, LinkedIn largo,
 * Instagram carrusel y YouTube Short con guion.
 */
export function repurposeFromPost(post: Post): RepurposeOutput[] {
  const base = post.text.trim();
  const excerpt = base.length > 120 ? base.slice(0, 120).trim() + "…" : base;
  return [
    {
      kind: "post",
      title: "Variante X / Threads — versión corta",
      notes: `Máximo 280 caracteres, una sola idea. Texto original: "${excerpt}". Quita contexto, deja el gancho y la conclusión.`,
    },
    {
      kind: "post",
      title: "Variante LinkedIn — versión larga",
      notes: `Expande el post original a 5–8 líneas con un ejemplo profesional real y una pregunta final. Texto original: "${excerpt}".`,
    },
    {
      kind: "carousel",
      title: "Variante Instagram — carrusel",
      notes: `Convierte el post en 5–7 diapositivas: portada con la idea central, un punto por diapositiva, cierre con llamada a la acción. Texto original: "${excerpt}".`,
    },
    {
      kind: "short",
      title: "Variante YouTube Short — guion de 30–60 s",
      notes: `Guion vertical: gancho con la primera frase del post ("${excerpt}"), desarrollo en 2–3 frases y cierre con una sola llamada a la acción.`,
    },
  ];
}

/** Arma un RepurposeJob listo para guardar (status "draft" siempre). */
export function buildRepurposeJob(
  brandId: string,
  sourceKind: "video" | "post",
  sourceRef: string,
  outputs: RepurposeOutput[]
): RepurposeJob {
  return {
    id: randomUUID(),
    brand_id: brandId,
    source_kind: sourceKind,
    source_ref: sourceRef,
    outputs: outputs.map((o) => ({
      kind: o.kind,
      title: o.title,
      notes: o.notes,
    })),
    status: "draft",
    created_at: new Date().toISOString(),
  };
}
