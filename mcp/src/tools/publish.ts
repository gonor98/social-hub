// Herramienta de publicación. Puerta de aprobación en dos pasos:
// 1) el post debe estar aprobado (approve_post) y 2) esta herramienta exige
// `approved: true` en la llamada. Sin el "sí" explícito de Gonzalo no hay
// publicación: la app rechaza la petición con 403 (lib/approval.ts).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../index.js";
import { jsonResult } from "../index.js";

export function registerPublishTools(server: McpServer, client: HubClient): void {
  server.tool(
    "publish_post",
    "Publica (o programa) un post ya aprobado en sus cuentas destino. SOLO debe llamarse cuando Gonzalo lo aprobó explícitamente: el parámetro approved debe ser exactamente true y representa su 'sí'. Sin aprobación, la app rechaza la publicación. Antes de publicar, verifica con list_accounts que cada cuenta esté connected y que la plataforma admita publicación automática en v1 (las historias de Instagram son manuales). Si la publicación falla, la app devuelve el error de la plataforma y el post queda en estado failed.",
    {
      post_id: z.string().describe("ID del post aprobado a publicar."),
      approved: z
        .literal(true)
        .describe("Debe ser exactamente true. Representa la aprobación explícita de Gonzalo para publicar este post ahora. Sin este valor la herramienta no se ejecuta."),
    },
    async ({ post_id, approved }) =>
      jsonResult(await client.request("POST", "/api/publish", { post_id, approved }))
  );
}
