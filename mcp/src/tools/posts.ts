// Herramientas de publicaciones: crear borradores, listarlos y editarlos.
// NADA se aprueba ni se publica desde el MCP: create_post siempre crea un
// BORRADOR (approved=false). Gonzalo lo revisa, lo aprueba y lo programa
// desde la Cola de la web, con su sesión. La app rechaza con 403 cualquier
// intento de un agente de aprobar, programar o publicar.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

const kindSchema = z
  .enum(["post", "carousel", "story", "short", "video"])
  .describe("Tipo de contenido: post, carousel, story, short o video.");

export function registerPostTools(server: McpServer, client: HubClient): void {
  server.tool(
    "create_post",
    "Crea un post como BORRADOR (approved=false) dentro de una marca. Nunca publica ni programa nada: el borrador queda en la Cola de la web para que Gonzalo lo revise, lo apruebe y lo programe con su sesión. Verifica antes con list_accounts que las cuentas destino existan y estén conectadas. Las historias de Instagram en v1 son manuales: si kind es story, el post se crea para seguimiento manual.",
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
        .describe("Fecha y hora SUGERIDA en ISO 8601 (opcional). Se guarda en el borrador; el post solo se programa cuando Gonzalo lo aprueba en la web."),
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
    "Edita un borrador (texto, tipo, cuentas, medios o fecha sugerida). Si el post ya estaba aprobado o programado y cambias algo, la app le quita la aprobación y lo regresa a borrador: Gonzalo tiene que volver a aprobarlo en la web. Un post publicado no se edita.",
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
        .describe("Nueva fecha sugerida en ISO 8601, o null para quitarla (opcional)."),
    },
    async ({ id, ...patch }) =>
      jsonResult(await client.request("PATCH", `/api/posts/${encodeURIComponent(id)}`, patch))
  );
}
