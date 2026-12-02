// Herramientas de publicaciones: crear borradores, listar, editar y aprobar.
// NADA se publica desde aquí: create_post siempre crea un BORRADOR
// (approved=false). Para que un post salga, Gonzalo debe aprobarlo
// explícitamente con approve_post (approved=true) y luego publish_post
// (mcp/src/tools/publish.ts) también con approved=true.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../index.js";
import { jsonResult } from "../index.js";

const kindSchema = z
  .enum(["post", "carousel", "story", "short", "video"])
  .describe("Tipo de contenido: post, carousel, story, short o video.");

export function registerPostTools(server: McpServer, client: HubClient): void {
  server.tool(
    "create_post",
    "Crea un post como BORRADOR (approved=false) dentro de una marca. Nunca publica nada: el borrador queda en la cola para que Gonzalo lo revise y lo apruebe. Verifica antes con list_accounts que las cuentas destino existan y estén conectadas. Las historias de Instagram en v1 son manuales: si kind es story, el post se crea para seguimiento manual, no se publica automático.",
    {
      brand_id: z.string().describe("ID de la marca (ver list_brands, p. ej. brand-ndg)."),
      account_ids: z
        .array(z.string())
        .min(1)
        .describe("IDs de las cuentas destino (ver list_accounts). Todas deben pertenecer a la misma marca."),
      kind: kindSchema,
      text: z.string().min(1).describe("Texto del post (caption)."),
      media_ids: z
        .array(z.string())
        .optional()
        .describe("IDs de medios ya subidos a la app (opcional)."),
      scheduled_at: z
        .string()
        .optional()
        .describe("Fecha y hora programada en ISO 8601 (opcional). El post queda en estado scheduled, pero sigue sin publicarse sin aprobación."),
    },
    async ({ brand_id, account_ids, kind, text, media_ids, scheduled_at }) =>
      jsonResult(
        await client.request("POST", "/api/posts", {
          brand_id,
          account_ids,
          kind,
          text,
          media_ids: media_ids ?? [],
          scheduled_at: scheduled_at ?? null,
        })
      )
  );

  server.tool(
    "list_posts",
    "Lista los posts de una marca, opcionalmente filtrados por estado (draft, scheduled, publishing, published, failed). Útil para revisar la cola de borradores pendientes de aprobación antes de programar o publicar.",
    {
      brand_id: z.string().describe("ID de la marca (ver list_brands)."),
      status: z
        .enum(["draft", "scheduled", "publishing", "published", "failed"])
        .optional()
        .describe("Filtra por estado (opcional)."),
    },
    async ({ brand_id, status }) => {
      const params = new URLSearchParams({ brand_id });
      if (status) params.set("status", status);
      return jsonResult(await client.request("GET", `/api/posts?${params.toString()}`));
    }
  );

  server.tool(
    "update_post",
    "Edita un borrador o post programado (texto, tipo, cuentas, medios o fecha programada). No cambia el estado de aprobación: si el post ya estaba aprobado y se edita, Gonzalo debe volver a aprobarlo con approve_post antes de publicar.",
    {
      id: z.string().describe("ID del post a editar."),
      text: z.string().optional().describe("Nuevo texto del post (opcional)."),
      kind: kindSchema.optional(),
      account_ids: z.array(z.string()).optional().describe("Nuevas cuentas destino (opcional)."),
      media_ids: z.array(z.string()).optional().describe("Nuevos medios (opcional)."),
      scheduled_at: z
        .string()
        .nullable()
        .optional()
        .describe("Nueva fecha programada en ISO 8601, o null para quitar la programación (opcional)."),
    },
    async ({ id, ...patch }) =>
      jsonResult(await client.request("PATCH", `/api/posts/${encodeURIComponent(id)}`, patch))
  );

  server.tool(
    "approve_post",
    "Aprueba un post (approved=true) para que pueda publicarse o programarse. SOLO debe llamarse cuando Gonzalo lo aprobó explícitamente en el chat o en la app: la aprobación es su 'sí', no una decisión del agente. La app registra la fecha de aprobación. Aprobar NO publica: después hay que llamar a publish_post, también con approved=true.",
    {
      id: z.string().describe("ID del post a aprobar."),
      approved: z
        .literal(true)
        .describe("Debe ser exactamente true. Representa la aprobación explícita de Gonzalo. Sin este valor la herramienta no se ejecuta."),
    },
    async ({ id, approved }) =>
      jsonResult(
        await client.request("PATCH", `/api/posts/${encodeURIComponent(id)}`, { approved })
      )
  );
}
