// Herramientas del laboratorio de YouTube: buscar videos top de un tema y
// analizar uno a fondo (retención, miniatura, títulos, guion adaptado).
// Consumen cuota de la YouTube Data API v3: 10,000 unidades al día por
// proyecto de Google Cloud (ver docs/LIMITES.md). Solo lectura y análisis:
// nunca publica ni comenta en YouTube.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

/** Acepta un ID o una URL de YouTube (watch?v=, youtu.be/, shorts/, embed/). */
export function extractVideoId(input: string): string {
  const value = input.trim();
  try {
    const url = new URL(value);
    const v = url.searchParams.get("v");
    if (v) return v;
    const parts = url.pathname.split("/").filter(Boolean);
    if (url.hostname.endsWith("youtu.be") && parts[0]) return parts[0];
    const idx = parts.findIndex((p) => p === "shorts" || p === "embed" || p === "live");
    if (idx !== -1 && parts[idx + 1]) return parts[idx + 1];
  } catch {
    // No es URL: se asume que ya es el ID.
  }
  return value;
}

export function registerYouTubeTools(server: McpServer, client: HubClient): void {
  server.tool(
    "youtube_search",
    "Busca los videos con más vistas de YouTube sobre un tema para estudiar qué está funcionando en ese nicho. Devuelve título, canal, vistas, likes, comentarios y duración. Úsalo para investigar antes de grabar: qué títulos, miniaturas y duraciones dominan el tema.",
    {
      query: z.string().min(1).describe("Tema o palabras clave a buscar (p. ej. 'automatización con IA para inmobiliarias')."),
      max_results: z
        .number()
        .int()
        .min(1)
        .max(25)
        .optional()
        .describe("Cantidad de resultados, 1 a 25 (por defecto 10). Cada búsqueda consume cuota de la YouTube Data API."),
      brand_id: z
        .string()
        .optional()
        .describe("ID de la marca para la que se investiga (opcional, para guardar el contexto)."),
    },
    async ({ query, max_results, brand_id }) =>
      jsonResult(
        await client.request("POST", "/api/youtube-lab/search", {
          nicho: query,
          maxResultados: max_results,
          brand_id,
        })
      )
  );

  server.tool(
    "youtube_analyze",
    "Analiza un video de YouTube a fondo: métricas, estimación de retención, notas de miniatura, patrones del título y un guion adaptado a la marca de Gonzalo (la transcripción automática está apagada: solo APIs oficiales). El análisis se guarda para consultarlo después. No descarga el video ni interactúa con el canal.",
    {
      video_id_or_url: z
        .string()
        .min(1)
        .describe("ID del video de YouTube o su URL completa."),
      brand_id: z
        .string()
        .optional()
        .describe("ID de la marca para la que se adapta el guion (opcional)."),
    },
    async ({ video_id_or_url, brand_id }) =>
      jsonResult(
        await client.request("POST", "/api/youtube-lab/analyze", {
          videoId: extractVideoId(video_id_or_url),
          brand_id,
        })
      )
  );
}
