// Puerta MCP remota para runtimes con Request/Response web (la ruta
// app/api/mcp/route.ts de Next.js, Vercel). Usa el transporte oficial
// Streamable HTTP del SDK en modo sin sesión: cada POST crea un servidor y
// un transporte nuevos, responde en JSON y se cierra. Así funciona en
// funciones serverless, donde no hay memoria entre peticiones.
//
// Exige Authorization: Bearer <MCP_TOKEN> (comparación en tiempo constante).
// Las herramientas llaman a la API de la propia app con ese mismo token, así
// que el agente tiene exactamente los permisos de MCP_TOKEN: leer y dejar
// borradores. Aprobar, publicar, responder y conectar cuentas siguen
// siendo solo de Gonzalo en la web (la app responde 403).

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearerMatches, tokenConfigured } from "./auth.js";
import type { HubClient } from "./client.js";
import { createSocialHubServer } from "./register.js";

export interface WebMcpOptions {
  /** MCP_TOKEN de la app. Sin él (o con menos de 32 caracteres) la puerta responde 503. */
  token: string | undefined;
  /** Crea el cliente que las herramientas usan para llamar a la API de la app. */
  createClient: () => HubClient;
}

function jsonRpcError(status: number, message: string, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders },
  });
}

/** Atiende una petición MCP (Streamable HTTP, sin sesión) y devuelve la respuesta. */
export async function handleMcpWebRequest(request: Request, options: WebMcpOptions): Promise<Response> {
  if (!tokenConfigured(options.token)) {
    return jsonRpcError(
      503,
      "MCP remoto no configurado: define MCP_TOKEN (32+ caracteres) en las variables de entorno de la app."
    );
  }
  if (!bearerMatches(request.headers.get("authorization"), options.token)) {
    return jsonRpcError(401, "No autorizado: manda Authorization: Bearer <MCP_TOKEN>.", {
      "WWW-Authenticate": 'Bearer realm="social-hub"',
    });
  }
  if (request.method !== "POST") {
    // Sin sesión no hay flujo SSE abierto (GET) ni sesión que cerrar (DELETE).
    return jsonRpcError(405, "Método no permitido: este servidor MCP solo acepta POST (Streamable HTTP sin sesión).", {
      Allow: "POST",
    });
  }

  const server = createSocialHubServer(options.createClient());
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 1_000_000,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (err) {
    console.error("[social-hub-mcp] Error en /api/mcp:", err instanceof Error ? err.message : err);
    return jsonRpcError(500, "Error interno del servidor MCP.");
  } finally {
    // Con respuestas JSON el cuerpo ya está completo: se puede cerrar.
    void server.close().catch(() => undefined);
  }
}
