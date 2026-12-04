// MCP remoto de Social Hub: https://<tu-app>/api/mcp (Streamable HTTP).
//
// Claude Code, Claude.ai, Codex, Gemini CLI, Hermes, OpenClaw y cualquier
// cliente MCP con encabezados se conectan aquí con
//   Authorization: Bearer <MCP_TOKEN>
// sin correr nada en su máquina. Las herramientas son las mismas del servidor
// local (mcp/src/register.ts) y llaman a la API de esta misma app con el mismo
// token, así que solo pueden leer y dejar borradores: aprobar, programar,
// publicar, responder y conectar cuentas sigue siendo de Gonzalo en la web.

import { handleMcpWebRequest } from "@/mcp/src/web";
import { createHubClient } from "@/mcp/src/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request): Promise<Response> {
  const token = process.env.MCP_TOKEN;
  // Las herramientas llaman a la API del mismo despliegue que recibió la petición.
  const baseUrl = new URL(request.url).origin;
  return handleMcpWebRequest(request, {
    token,
    createClient: () => createHubClient({ baseUrl, token }),
  });
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
