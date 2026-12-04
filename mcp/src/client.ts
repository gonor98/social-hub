// Cliente HTTP mínimo contra la API REST de la app Social Hub y utilidades
// que comparten todas las herramientas. Este módulo NO arranca nada: lo
// importan el servidor local (index.ts), el registro de herramientas
// (register.ts) y la ruta remota de la app (app/api/mcp/route.ts).
//
// Las herramientas nuevas deben importar de aquí:
//   import type { HubClient } from "../client.js";
//   import { jsonResult } from "../client.js";
// (no de "../index.js", que es el punto de arranque).

/** Cliente HTTP mínimo contra la API REST de la app Social Hub. */
export interface HubClient {
  request(method: string, path: string, body?: unknown): Promise<unknown>;
}

export interface HubClientOptions {
  /** URL base de la app (sin barra final). Por defecto SOCIAL_HUB_URL o http://localhost:3000. */
  baseUrl?: string;
  /** Bearer de agente (MCP_TOKEN). Por defecto process.env.MCP_TOKEN. */
  token?: string;
  /** fetch a usar (las pruebas pasan uno simulado). Por defecto globalThis.fetch. */
  fetchImpl?: typeof fetch;
}

export function createHubClient(options: HubClientOptions = {}): HubClient {
  const baseUrl = (options.baseUrl ?? process.env.SOCIAL_HUB_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const token = options.token ?? process.env.MCP_TOKEN;

  return {
    async request(method: string, path: string, body?: unknown): Promise<unknown> {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;
      const doFetch = options.fetchImpl ?? globalThis.fetch;

      // cache: "no-store" evita que el fetch parcheado de Next.js guarde
      // respuestas de la API cuando esto corre dentro de la app (/api/mcp).
      const init = {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store" as const,
      };

      let res: Response;
      try {
        res = await doFetch(`${baseUrl}${path}`, init);
      } catch (err) {
        throw new Error(
          `No se pudo contactar la app Social Hub en ${baseUrl}${path}: ${(err as Error).message}. ¿Está corriendo (npm run dev) o desplegada?`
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
