// Acceso a datos. Persistencia real: Postgres (Neon, plan gratuito) vía
// @neondatabase/serverless. En Vercel serverless NO se usa el sistema de
// archivos para persistir: todo vive en la base de datos.
// Sin DATABASE_URL, las rutas API devuelven 503 con un mensaje claro en
// lugar de fallar en build o de inventar datos.

import { neon } from "@neondatabase/serverless";

export type SqlClient = ReturnType<typeof neon> | null;

let cached: SqlClient | undefined;

export function getSql(): SqlClient {
  if (cached !== undefined) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) {
    cached = null;
    return cached;
  }
  cached = neon(url);
  return cached;
}

export function dbConfigured(): boolean {
  return getSql() !== null;
}

/** Respuesta 503 estándar cuando la base de datos no está configurada. */
export function dbNotConfiguredResponse() {
  return Response.json(
    {
      error:
        "Base de datos no configurada. Define DATABASE_URL (Neon Postgres, plan gratuito) en las variables de entorno. Ver docs/SETUP.md.",
    },
    { status: 503 }
  );
}
