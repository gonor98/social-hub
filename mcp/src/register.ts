// Registro de TODAS las herramientas del servidor MCP de Social Hub.
// Lo usan el arranque local (index.ts: stdio y HTTP) y la ruta remota de la
// app (app/api/mcp/route.ts), así las dos puertas exponen lo mismo.
//
// REGLA DE ORO: el MCP solo LEE y crea/edita BORRADORES. No hay herramientas
// para aprobar, programar, publicar, enviar ni conectar cuentas: eso lo hace
// Gonzalo (o Nat) en la web con su sesión. La app responde 403 a cualquier
// agente que lo intente con MCP_TOKEN.
//
// Para sumar herramientas: crea mcp/src/tools/<tema>.ts con
//   export function registerXTools(server: McpServer, client: HubClient): void
// (importando HubClient y jsonResult de "../client.js") y agrega
// registerXTools a TOOL_REGISTRARS. Nada más.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HubClient } from "./client.js";

import { registerBrandTools } from "./tools/brands.js";
import { registerAccountTools } from "./tools/accounts.js";
import { registerPostTools } from "./tools/posts.js";
import { registerAnalyticsTools } from "./tools/analytics.js";
import { registerYouTubeTools } from "./tools/youtube.js";
import { registerInboxTools } from "./tools/inbox.js";
import { registerRepurposingTools } from "./tools/repurposing.js";
import { registerBrandProfileTools } from "./tools/brand-profile.js";
import { registerPlanningTools } from "./tools/planning.js";
import { registerAiInboxTools } from "./tools/ai-inbox.js";
import { registerReportTools } from "./tools/reports.js";

export type ToolRegistrar = (server: McpServer, client: HubClient) => void;

/** Lista de registradores, en orden. Agrega aquí los archivos nuevos de tools/. */
export const TOOL_REGISTRARS: readonly ToolRegistrar[] = [
  registerBrandTools,
  registerAccountTools,
  registerPostTools,
  registerAnalyticsTools,
  registerYouTubeTools,
  registerInboxTools,
  registerRepurposingTools,
  // Multimarca e IA (4-dic-2026): perfil y candados, calendario, mejores
  // horas, autopiloto, reciclaje, bandeja con IA y reportes. Solo borradores.
  registerBrandProfileTools,
  registerPlanningTools,
  registerAiInboxTools,
  registerReportTools,
];

export const SERVER_INFO = { name: "social-hub-mcp", version: "0.3.0" } as const;

export const SERVER_INSTRUCTIONS =
  "Social Hub: centro de mando de redes de Gonzalo Acuña (varias marcas). " +
  "Empieza con list_brands para obtener el brand_id. Todo lo que crees queda como BORRADOR: " +
  "no puedes aprobar, programar, publicar, responder ni conectar cuentas; eso lo hace Gonzalo o Nat en la web " +
  "(Cola, Inbox y Cuentas). Al terminar, di qué debe revisar y aprobar Gonzalo o Nat.";

/** Registra todas las herramientas de TOOL_REGISTRARS en el servidor. */
export function registerAllTools(server: McpServer, client: HubClient): void {
  for (const register of TOOL_REGISTRARS) register(server, client);
}

/** Crea un servidor MCP de Social Hub con todas las herramientas registradas. */
export function createSocialHubServer(client: HubClient): McpServer {
  const server = new McpServer({ ...SERVER_INFO }, { instructions: SERVER_INSTRUCTIONS });
  registerAllTools(server, client);
  return server;
}
