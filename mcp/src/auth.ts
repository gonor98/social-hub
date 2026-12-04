// Verificación del bearer de los agentes (MCP_TOKEN) en tiempo constante.
// La usan el modo HTTP local (index.ts) y la ruta remota de la app
// (web.ts → app/api/mcp/route.ts).

import { createHash, timingSafeEqual } from "node:crypto";

/** Largo mínimo del MCP_TOKEN (igual que en la app, lib/auth.ts). */
export const MIN_TOKEN_LENGTH = 32;

/** true si el token configurado tiene el largo mínimo. */
export function tokenConfigured(token: string | undefined): token is string {
  return typeof token === "string" && token.length >= MIN_TOKEN_LENGTH;
}

/**
 * Compara el header Authorization recibido con el token en tiempo constante:
 * se comparan los SHA-256 de ambos, así no se filtra ni el contenido ni el largo.
 */
export function bearerMatches(header: string | null | undefined, token: string): boolean {
  const match = /^Bearer\s+(.+)$/i.exec((header ?? "").trim());
  if (!match) return false;
  const a = createHash("sha256").update(match[1].trim()).digest();
  const b = createHash("sha256").update(token).digest();
  return timingSafeEqual(a, b);
}
