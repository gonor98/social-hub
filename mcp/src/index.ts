// Servidor MCP de Social Hub — centro de mando de redes sociales de Gonzalo Acuña.
// Expone las 4 marcas (ndg studio, PropMatch, Finple, marca personal) a Claude,
// Muse, OpenClaw, Hermes y Gemini como herramientas MCP.
//
// REGLA DE ORO: nada se publica, envía ni programa sin aprobación explícita de
// Gonzalo. Las herramientas de publicación y respuesta exigen `approved: true`
// (literal) y la app vuelve a verificarlo en el servidor (lib/approval.ts).
// Sin `approved: true`, todo lo que se crea nace como borrador.
//
// Transporte: stdio por defecto (clientes locales). Con MCP_TRANSPORT=http
// levanta un servidor HTTP en MCP_PORT (por defecto 3001) con endpoint /mcp.
// El servidor MCP NO habla con las redes sociales: llama por HTTP a la app
// Next.js (SOCIAL_HUB_URL, por defecto http://localhost:3000) con el header
// Authorization: Bearer MCP_TOKEN. Ver docs/CONEXION-MCP.md.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";

import { registerBrandTools } from "./tools/brands.js";
import { registerAccountTools } from "./tools/accounts.js";
import { registerPostTools } from "./tools/posts.js";
import { registerPublishTools } from "./tools/publish.js";
import { registerAnalyticsTools } from "./tools/analytics.js";
import { registerYouTubeTools } from "./tools/youtube.js";
import { registerInboxTools } from "./tools/inbox.js";
import { registerRepurposingTools } from "./tools/repurposing.js";

/** Cliente HTTP mínimo contra la API REST de la app Social Hub. */
export interface HubClient {
  request(method: string, path: string, body?: unknown): Promise<unknown>;
}

export function createHubClient(): HubClient {
  const baseUrl = (process.env.SOCIAL_HUB_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const token = process.env.MCP_TOKEN;

  return {
    async request(method: string, path: string, body?: unknown): Promise<unknown> {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;

      let res: Response;
      try {
        res = await fetch(`${baseUrl}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (err) {
        throw new Error(
          `No se pudo contactar la app Social Hub en ${baseUrl}${path}: ${(err as Error).message}. ¿Está corriendo (npm run dev)?`
        );
      }

      const text = await res.text();
      let data: unknown = text;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        // Respuesta no JSON: se devuelve el texto tal cual.
      }

      if (!res.ok) {
        const detail =
          data && typeof data === "object" && "error" in data
            ? String((data as { error: unknown }).error)
            : text || `HTTP ${res.status}`;
        throw new Error(`Social Hub respondió ${res.status} en ${method} ${path}: ${detail}`);
      }
      return data;
    },
  };
}

/** Devuelve el resultado de una herramienta como texto JSON legible. */
export function jsonResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function buildServer(client: HubClient): McpServer {
  const server = new McpServer({
    name: "social-hub-mcp",
    version: "0.1.0",
  });

  registerBrandTools(server, client);
  registerAccountTools(server, client);
  registerPostTools(server, client);
  registerPublishTools(server, client);
  registerAnalyticsTools(server, client);
  registerYouTubeTools(server, client);
  registerInboxTools(server, client);
  registerRepurposingTools(server, client);

  return server;
}

async function runStdio(): Promise<void> {
  const server = buildServer(createHubClient());
  await server.connect(new StdioServerTransport());
  console.error("[social-hub-mcp] Servidor MCP listo por stdio.");
}

async function runHttp(): Promise<void> {
  const port = Number(process.env.MCP_PORT ?? "3001");
  const server = buildServer(createHubClient());
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
  });
  await server.connect(transport);

  const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.url !== "/mcp" && req.url !== "/mcp/") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Ruta no encontrada. El endpoint MCP es POST /mcp" }));
      return;
    }
    if (req.method !== "POST" && req.method !== "GET" && req.method !== "DELETE") {
      res.writeHead(405, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Método no permitido" }));
      return;
    }

    let body: unknown;
    if (req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks).toString("utf8");
      try {
        body = raw ? JSON.parse(raw) : undefined;
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Cuerpo JSON inválido" }));
        return;
      }
    }

    try {
      await transport.handleRequest(req, res, body);
    } catch (err) {
      console.error("[social-hub-mcp] Error HTTP:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Error interno del servidor MCP" }));
      }
    }
  });

  httpServer.listen(port, () => {
    console.error(`[social-hub-mcp] Servidor MCP HTTP listo en http://localhost:${port}/mcp`);
  });
}

const transport = (process.env.MCP_TRANSPORT ?? "stdio").toLowerCase();
if (transport === "http") {
  await runHttp();
} else if (transport === "stdio") {
  await runStdio();
} else {
  console.error(`MCP_TRANSPORT inválido: "${transport}". Usa "stdio" o "http".`);
  process.exit(1);
}
