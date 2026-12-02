// Herramientas de inbox: leer conversaciones y responder.
// Leer es libre; RESPONDER exige aprobación explícita de Gonzalo
// (approved=true), igual que publicar: un mensaje enviado es un envío real
// y la app lo rechaza sin ese "sí" (lib/approval.ts).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../index.js";
import { jsonResult } from "../index.js";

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
    "reply_inbox",
    "Envía una respuesta en una conversación del inbox. SOLO debe llamarse cuando Gonzalo aprobó explícitamente el texto de la respuesta: el parámetro approved debe ser exactamente true y representa su 'sí'. Sin aprobación, la app rechaza el envío. El texto debe estar en el idioma del contacto y no prometer nada que Gonzalo no haya confirmado (precios, fechas, entregas).",
    {
      thread_id: z.string().describe("ID de la conversación (ver list_inbox)."),
      text: z.string().min(1).describe("Texto exacto de la respuesta a enviar."),
      approved: z
        .literal(true)
        .describe("Debe ser exactamente true. Representa la aprobación explícita de Gonzalo para enviar esta respuesta. Sin este valor la herramienta no se ejecuta."),
    },
    async ({ thread_id, text, approved }) =>
      jsonResult(
        await client.request("POST", `/api/inbox/${encodeURIComponent(thread_id)}/reply`, {
          text,
          approved,
        })
      )
  );
}
