// Herramienta de repurposing: convertir un video o post largo en varias
// piezas cortas (shorts, posts, carruseles) dentro de la misma marca.
// Solo crea los borradores: cada pieza resultante sigue necesitando la
// aprobación de Gonzalo antes de publicarse (ver publish.ts).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../index.js";
import { jsonResult } from "../index.js";

export function registerRepurposingTools(server: McpServer, client: HubClient): void {
  server.tool(
    "create_repurpose_job",
    "Crea un trabajo de repurposing: a partir de un video largo o un post existente, genera varias piezas derivadas (shorts, posts, carruseles) como borradores dentro de la misma marca. El resultado es un trabajo en estado draft con la lista de piezas propuestas; ninguna pieza se publica sola: cada una necesita approve_post + publish_post con el 'sí' de Gonzalo.",
    {
      brand_id: z.string().describe("ID de la marca (ver list_brands)."),
      source_kind: z
        .enum(["video", "post"])
        .describe("Tipo de fuente: video (largo) o post existente."),
      source_ref: z
        .string()
        .min(1)
        .describe("Referencia de la fuente: URL del video, ID del post o descripción del material."),
      target_kinds: z
        .array(z.enum(["post", "carousel", "story", "short", "video"]))
        .optional()
        .describe("Tipos de piezas a generar (opcional; por defecto la app decide según la fuente)."),
    },
    async ({ brand_id, source_kind, source_ref, target_kinds }) =>
      jsonResult(
        await client.request("POST", "/api/repurposing", {
          brand_id,
          source_kind,
          source_ref,
          target_kinds,
        })
      )
  );
}
