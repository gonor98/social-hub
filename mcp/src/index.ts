// Arranque del servidor MCP de Social Hub (proceso local).
//
// Este archivo SOLO arranca: stdio por defecto (clientes locales) o HTTP con
// MCP_TRANSPORT=http en MCP_HOST:MCP_PORT (por defecto 127.0.0.1:3001,
// endpoint /mcp, exige Authorization: Bearer <MCP_TOKEN>).
// Las herramientas viven en register.ts (lista TOOL_REGISTRARS) y el cliente
// HTTP en client.ts. La misma lista se sirve también desde la app, en
// https://<app>/api/mcp, sin correr nada local (ver docs/CONEXION-MCP.md).
//
// REGLA DE ORO: el MCP solo LEE y crea/edita BORRADORES. Aprobar, programar,
// publicar, responder y conectar cuentas lo hace Gonzalo en la web.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { bearerMatches, tokenConfigured } from "./auth.js";
import { createHubClient } from "./client.js";
import { createSocialHubServer } from "./register.js";

// Compatibilidad: herramientas viejas importaban esto de "../index.js".
// Importa de "./client.js" / "./auth.js" en código nuevo.
export { createHubClient, jsonResult, type HubClient } from "./client.js";
export { bearerMatches } from "./auth.js";

async function runStdio(): Promise<void> {
  const server = createSocialHubServer(createHubClient());
  await server.connect(new StdioServerTransport());
  console.error("[social-hub-mcp] Servidor MCP listo por stdio.");
}

async function runHttp(): Promise<void> {
  const port = Number(process.env.MCP_PORT ?? "3001");
  // Por defecto solo escucha en la propia máquina. Para exponerlo, pon
  // MCP_HOST=0.0.0.0 detrás de HTTPS (túnel o proxy), nunca en claro.
  const host = process.env.MCP_HOST ?? "127.0.0.1";
  const token = process.env.MCP_TOKEN;
  if (!tokenConfigured(token)) {
    console.error("[social-hub-mcp] MCP_TOKEN (32+ caracteres) es obligatorio en modo HTTP.");
    process.exit(1);
  }
  const server = createSocialHubServer(createHubClient());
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

async function main(): Promise<void> {
  const transport = (process.env.MCP_TRANSPORT ?? "stdio").toLowerCase();
  if (transport === "http") {
    await runHttp();
  } else if (transport === "stdio") {
    await runStdio();
  } else {
    console.error(`MCP_TRANSPORT inválido: "${transport}". Usa "stdio" o "http".`);
    process.exit(1);
  }
}

/** true solo cuando este archivo es el que se ejecutó (node dist/index.js). */
function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

// Importar este archivo (p. ej. desde una herramienta vieja) no arranca nada.
if (isEntryPoint()) {
  main().catch((err) => {
    console.error("[social-hub-mcp] No se pudo arrancar:", err);
    process.exit(1);
  });
}
