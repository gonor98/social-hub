// Reportes semanales/mensuales por marca. Solo lectura.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

export function registerReportTools(server: McpServer, client: HubClient): void {
  server.tool(
    "get_weekly_report",
    "Reporte por marca (semana o mes): seguidores y su cambio, alcance de la última sincronización, posts publicados contra la frecuencia objetivo, mejores posts, borradores esperando y qué hacer la próxima semana. Con ai=true el resumen lo escribe un modelo gratis (si hay llave); si no, plantilla. Sin brand_id devuelve todas las marcas. format=markdown lo devuelve listo para pegar.",
    {
      brand_id: z.string().optional().describe("ID de la marca (vacío = todas)."),
      period: z.enum(["semana", "mes"]).optional().describe("semana (7 días) o mes (30 días)."),
      ai: z.boolean().optional().describe("Resumen escrito por IA gratis (solo con brand_id)."),
      format: z.enum(["json", "markdown"]).optional().describe("json (por defecto) o markdown."),
    },
    async ({ brand_id, period, ai, format }) => {
      const q = new URLSearchParams({ period: period ?? "semana" });
      if (brand_id) q.set("brand_id", brand_id);
      if (ai) q.set("ai", "1");
      if (format === "markdown") q.set("format", "markdown");
      const data = await client.request("GET", `/api/reports?${q.toString()}`);
      // El markdown llega como texto: se devuelve tal cual, listo para pegar.
      if (typeof data === "string") return { content: [{ type: "text" as const, text: data }] };
      return jsonResult(data);
    }
  );
}
