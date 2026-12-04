// Herramientas de inbox: leer conversaciones y dejar BORRADORES de respuesta.
// El MCP nunca envía: comentarios y DMs nunca se automatizan. El agente deja
// el borrador en el hilo (draft_reply) y Gonzalo lo revisa y lo envía desde
// el Inbox de la web con su sesión. La app rechaza con 403 cualquier envío
// de un agente aunque mande approved=true.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

export function registerInboxTools(server: McpServer, client: HubClient): void {
  server.tool(
    "list_inbox",
    "Lista las conversaciones (threads) del inbox de una cuenta: contacto, último mensaje, si está sin leer y si necesita seguimiento. Úsala para el seguimiento diario de clientes y leads: primero revisa qué conversaciones están pendientes y luego lee el detalle con el hilo que te interese.",
    {
      account_id: z.string().describe("ID de la cuenta (ver list_accounts)."),
      only_unread: z
        .boolean()
        .optional()
        .describe("Si es true, solo muestra conversaciones sin leer (opcional)."),
      only_follow_up: z
        .boolean()
        .optional()
        .describe("Si es true, solo muestra conversaciones marcadas como 'necesita seguimiento' (opcional)."),
    },
    async ({ account_id, only_unread, only_follow_up }) => {
      const params = new URLSearchParams({ account_id });
      if (only_unread) params.set("unread", "true");
      if (only_follow_up) params.set("needs_follow_up", "true");
      return jsonResult(await client.request("GET", `/api/inbox?${params.toString()}`));
    }
  );

  server.tool(
    "draft_inbox_reply",
    "Guarda un BORRADOR de respuesta en una conversación del inbox. No envía nada: Gonzalo lo ve precargado en el Inbox de la web, lo corrige si hace falta y él da el clic de enviar. El texto debe estar en el idioma del contacto y no prometer nada que Gonzalo no haya confirmado (precios, fechas, entregas). Pasa text vacío para borrar el borrador.",
    {
      thread_id: z.string().describe("ID de la conversación (ver list_inbox)."),
      text: z.string().max(5000).describe("Texto propuesto de la respuesta (borrador)."),
    },
    async ({ thread_id, text }) =>
      jsonResult(
        await client.request("PATCH", `/api/inbox/${encodeURIComponent(thread_id)}`, {
          draft_reply: text,
        })
      )
  );
}
