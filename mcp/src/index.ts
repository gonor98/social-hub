// Servidor MCP de Social Hub — centro de mando de redes sociales de Gonzalo Acuña.
// Expone las 4 marcas (ndg studio, PropMatch, Finple, marca personal) a Claude,
// Muse, OpenClaw, Hermes y Gemini como herramientas MCP.
//
// REGLA DE ORO: el MCP solo LEE y crea/edita BORRADORES. No hay herramientas
// para aprobar, programar, publicar ni enviar: eso lo hace Gonzalo en la web
// con su sesión. Aunque un agente intentara llamar esas rutas con MCP_TOKEN,
// la app responde 403 (middleware.ts y lib/approval.ts).
//
// Transporte: stdio por defecto (clientes locales). Con MCP_TRANSPORT=http
// levanta un servidor HTTP en MCP_HOST:MCP_PORT (por defecto 127.0.0.1:3001)
// con endpoint /mcp, que exige Authorization: Bearer <MCP_TOKEN>.
// El servidor MCP NO habla con las redes sociales: llama por HTTP a la app
// Next.js (SOCIAL_HUB_URL, por defecto http://localhost:3000) con el header
// Authorization: Bearer MCP_TOKEN. Ver docs/CONEXION-MCP.md.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

import { registerBrandTools } from "./tools/brands.js";
import { registerAccountTools } from "./tools/accounts.js";
import { registerPostTools } from "./tools/posts.js";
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

/** Compara el bearer recibido con MCP_TOKEN en tiempo constante. */
export function bearerMatches(header: string | undefined, token: string): boolean {
  const match = /^Bearer\s+(.+)$/i.exec((header ?? "").trim());
  if (!match) return false;
  const a = createHash("sha256").update(match[1].trim()).digest();
  const b = createHash("sha256").update(token).digest();
  return timingSafeEqual(a, b);
}

async function runHttp(): Promise<void> {
  const port = Number(process.env.MCP_PORT ?? "3001");
  // Por defecto solo escucha en la propia máquina. Para exponerlo, pon
  // MCP_HOST=0.0.0.0 detrás de HTTPS (túnel o proxy), nunca en claro.
  const host = process.env.MCP_HOST ?? "127.0.0.1";
  const token = process.env.MCP_TOKEN ?? "";
  if (token.length < 32) {
    console.error("[social-hub-mcp] MCP_TOKEN (32+ caracteres) es obligatorio en modo HTTP.");
    process.exit(1);
  }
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
    if (!bearerMatches(req.headers.authorization, token)) {
      res.writeHead(401, { "Content-Type": "application/json", "WWW-Authenticate": "Bearer" });
      res.end(JSON.stringify({ error: "No autorizado: falta Authorization: Bearer <MCP_TOKEN>." }));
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
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > 1_000_000) {
          res.writeHead(413, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Cuerpo demasiado grande." }));
          return;
        }
        chunks.push(chunk as Buffer);
      }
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

  httpServer.listen(port, host, () => {
    console.error(`[social-hub-mcp] Servidor MCP HTTP listo en http://${host}:${port}/mcp (requiere Bearer MCP_TOKEN)`);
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
