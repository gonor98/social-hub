// Herramientas de analítica y aprendizajes: métricas por marca y notas de lo
// que funciona. Solo lectura. Datadog NO aparece aquí: es monitoreo de salud
// del propio sistema, no métricas sociales (ver docs/ARQUITECTURA.md).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

export function registerAnalyticsTools(server: McpServer, client: HubClient): void {
  server.tool(
    "get_analytics",
    "Obtiene las métricas de una marca: seguidores, alcance, impresiones, clics y gasto (Google Ads / GA4) por plataforma y fecha. Úsala para responder qué está funcionando, comparar plataformas y decidir qué contenido repetir. Los datos vienen de las APIs oficiales de cada plataforma y de Google Ads/GA4; si una cuenta no está conectada o la API no devuelve datos, ese tramo aparece vacío, no inventado.",
    {
      brand_id: z.string().describe("ID de la marca (ver list_brands)."),
      from: z.string().optional().describe("Fecha inicial YYYY-MM-DD (opcional)."),
      to: z.string().optional().describe("Fecha final YYYY-MM-DD (opcional)."),
      platform: z
        .enum(["instagram", "facebook", "tiktok", "youtube", "x", "linkedin", "google_ads", "google_analytics"])
        .optional()
        .describe("Filtra por una plataforma (opcional)."),
    },
    async ({ brand_id, from, to, platform }) => {
      const params = new URLSearchParams({ brand_id });
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (platform) params.set("platform", platform);
      return jsonResult(await client.request("GET", `/api/analytics?${params.toString()}`));
    }
  );

  server.tool(
    "get_learnings",
    "Lee las notas de aprendizaje guardadas de una marca: qué formatos, temas y horarios funcionaron, con su evidencia. Úsala antes de proponer contenido nuevo para no repetir lo que ya falló y para repetir lo que ya funcionó.",
    {
      brand_id: z.string().describe("ID de la marca (ver list_brands)."),
    },
    async ({ brand_id }) =>
      jsonResult(
        await client.request("GET", `/api/learnings?brand_id=${encodeURIComponent(brand_id)}`)
      )
  );
}
