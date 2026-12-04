// Herramientas de planeación: calendario, mejores horas, autopiloto y
// reciclaje. Leen o crean BORRADORES (status draft, approved=false,
// ai_generated=true). Nunca aprueban, programan ni publican: eso es solo de
// Gonzalo con su sesión.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

const PLATFORMS = ["instagram", "facebook", "tiktok", "youtube", "linkedin", "x"] as const;
const YMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD");

export function registerPlanningTools(server: McpServer, client: HubClient): void {
  server.tool(
    "get_calendar",
    "Calendario de todas las marcas (o una) entre dos fechas: posts con estado, red, hora local, puntaje de candados y si los hizo IA, más huecos sugeridos según la frecuencia objetivo y las mejores horas. Úsalo antes de proponer contenido para no repetir días. Máximo 62 días.",
    {
      from: YMD.describe("Fecha inicial YYYY-MM-DD."),
      to: YMD.describe("Fecha final YYYY-MM-DD."),
      brand_id: z.string().optional().describe("Filtrar por marca."),
      platform: z.enum(PLATFORMS).optional().describe("Filtrar por red."),
      status: z.enum(["draft", "scheduled", "published", "failed"]).optional().describe("Filtrar por estado."),
      gaps: z.boolean().optional().describe("false para no calcular huecos (más rápido)."),
    },
    async ({ from, to, brand_id, platform, status, gaps }) => {
      const q = new URLSearchParams({ from, to });
      if (brand_id) q.set("brand_id", brand_id);
      if (platform) q.set("platform", platform);
      if (status) q.set("status", status);
      if (gaps === false) q.set("gaps", "0");
      return jsonResult(await client.request("GET", `/api/calendar?${q.toString()}`));
    }
  );

  server.tool(
    "suggest_best_times",
    "Mejores días y horas para publicar por red de una marca, calculados con sus propios posts publicados y métricas (si hay pocos datos se mezclan con valores por defecto documentados). Dice la fuente: propio, mezcla o por_defecto.",
    {
      brand_id: z.string().describe("ID de la marca."),
      platform: z.enum(PLATFORMS).optional().describe("Solo una red (opcional)."),
    },
    async ({ brand_id, platform }) => {
      const q = new URLSearchParams({ brand_id });
      if (platform) q.set("platform", platform);
      return jsonResult(await client.request("GET", `/api/best-times?${q.toString()}`));
    }
  );

  server.tool(
    "generate_week_drafts",
    "Autopiloto: arma el plan de N días de una marca (pilares, aprendizajes, lo que mejor funcionó, fechas especiales de México) y crea BORRADORES por red con fecha propuesta a la mejor hora. Usa IA gratis si hay llaves; si no, plantillas con marcadores [Agrega …]. No repite días que ya tienen post. Nada queda aprobado ni programado: Gonzalo revisa en la Cola.",
    {
      brand_id: z.string().describe("ID de la marca."),
      days: z.number().int().min(1).max(31).optional().describe("Días a planear (por defecto 7)."),
      start_date: YMD.optional().describe("Desde qué día (por defecto mañana)."),
      platforms: z.array(z.enum(PLATFORMS)).optional().describe("Redes (por defecto las de las cuentas de la marca)."),
    },
    async ({ brand_id, days, start_date, platforms }) =>
      jsonResult(await client.request("POST", "/api/autopilot", { brand_id, days, start_date, platforms }))
  );

  server.tool(
    "list_autopilot_runs",
    "Últimas corridas del autopiloto (quién, cuándo, cuántos borradores, qué proveedor de IA o plantilla, intentos fallidos) y qué proveedores de IA gratis están configurados (sin llaves).",
    { brand_id: z.string().optional().describe("Filtrar por marca.") },
    async ({ brand_id }) =>
      jsonResult(
        await client.request("GET", `/api/autopilot${brand_id ? `?brand_id=${encodeURIComponent(brand_id)}` : ""}`)
      )
  );

  server.tool(
    "suggest_recycles",
    "Posts publicados hace más de 60 días que funcionaron arriba del promedio de su red y aún no se han reciclado. Úsalo para proponer versiones nuevas con create_recycle_draft.",
    { brand_id: z.string().describe("ID de la marca.") },
    async ({ brand_id }) =>
      jsonResult(await client.request("GET", `/api/recycle?brand_id=${encodeURIComponent(brand_id)}`))
  );

  server.tool(
    "create_recycle_draft",
    "Crea una VERSIÓN NUEVA (borrador, con otro gancho) de un post viejo que funcionó, con fecha propuesta a la mejor hora libre de los próximos 7 días. Queda ligada al original (source_post_id). No aprueba ni publica.",
    {
      brand_id: z.string().describe("ID de la marca."),
      post_id: z.string().describe("ID del post original (ver suggest_recycles)."),
      platform: z.enum(PLATFORMS).optional().describe("Red destino (por defecto la del original)."),
    },
    async ({ brand_id, post_id, platform }) =>
      jsonResult(await client.request("POST", "/api/recycle", { brand_id, post_id, platform }))
  );
}
