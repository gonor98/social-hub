// Herramientas de cuentas sociales conectadas (Instagram, Facebook, TikTok,
// YouTube, X, LinkedIn). Solo lectura: conectar una cuenta es un flujo OAuth
// que Gonzalo hace en la web (ver docs/OAUTH-APPS.md); el MCP nunca crea
// cuentas ni pasa verificaciones por él.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HubClient } from "../client.js";
import { jsonResult } from "../client.js";

export function registerAccountTools(server: McpServer, client: HubClient): void {
  server.tool(
    "list_accounts",
    "Lista las cuentas sociales conectadas de una marca (o de todas si no se pasa brand_id): plataforma, handle, estado (connected/expired/disconnected/error) y fecha de expiración del token. Úsala para verificar que la cuenta existe y está conectada ANTES de crear o publicar un post en ella. Si el estado es expired o disconnected, avisa a Gonzalo: debe reconectar la cuenta en la web.",
    {
      brand_id: z
        .string()
        .optional()
        .describe("ID de la marca (p. ej. brand-ndg). Si se omite, lista las cuentas de todas las marcas."),
    },
    async ({ brand_id }) => {
      const path = brand_id
        ? `/api/accounts?brand_id=${encodeURIComponent(brand_id)}`
        : "/api/accounts";
      return jsonResult(await client.request("GET", path));
    }
  );
}
