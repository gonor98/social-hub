// Bandeja con IA: clasificar hilos y dejar BORRADORES de respuesta. Nunca
// envía, no da like ni comenta: Gonzalo revisa y envía desde /inbox.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

export function registerAiInboxTools(server: McpServer, client: HubClient): void {
  server.tool(
    "triage_inbox_drafts",
    "Clasifica los hilos del inbox de una marca (venta, soporte, queja, spam, otro) con prioridad y sentimiento, y deja un BORRADOR de respuesta en la voz de la marca. Por defecto toma los hilos nuevos o con movimiento desde la última clasificación. No pisa un borrador escrito por una persona. Nunca envía nada.",
    {
      brand_id: z.string().describe("ID de la marca."),
      thread_ids: z.array(z.string()).max(30).optional().describe("Solo estos hilos (opcional)."),
      limit: z.number().int().min(1).max(30).optional().describe("Máximo de hilos (por defecto 20)."),
      all: z.boolean().optional().describe("true para reclasificar aunque ya estén clasificados."),
    },
    async ({ brand_id, thread_ids, limit, all }) =>
      jsonResult(await client.request("POST", "/api/inbox/triage", { brand_id, thread_ids, limit, all }))
  );
}
