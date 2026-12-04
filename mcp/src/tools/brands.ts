// Herramientas de marcas: ndg studio, PropMatch, Finple y marca personal.
// Todo el contenido de Social Hub pertenece a UNA marca: el compositor, la
// cola y el repurposing siempre operan dentro de la marca elegida para que
// nunca se cruce contenido entre marcas (ver lib/types.ts).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

export function registerBrandTools(server: McpServer, client: HubClient): void {
  server.tool(
    "list_brands",
    "Lista las marcas de Gonzalo Acuña en Social Hub (ndg studio, PropMatch, Finple y marca personal) con su id, slug y color. Úsala antes de cualquier otra acción para obtener el brand_id correcto: todo post, cuenta, analítica y repurposing se hace dentro de una marca.",
    {},
    async () => jsonResult(await client.request("GET", "/api/brands"))
  );
}
