// Acceso a datos. Persistencia real: Postgres en un plan gratuito.
// En Vercel serverless NO se usa el sistema de archivos para persistir: todo
// vive en la base de datos.
//
// Funciona con tres controladores, elegidos por DATABASE_URL (o DB_DRIVER):
//   - Neon (host *.neon.tech): @neondatabase/serverless por HTTP.
//   - Cualquier otro Postgres (Supabase con el pooler 6543, uno local): `pg`.
//   - `pglite:` o `pglite:./carpeta`: Postgres en proceso (WASM), solo para
//     desarrollo y pruebas. No se instala en producción (devDependency).
// Sin DATABASE_URL, las rutas API devuelven 503 con un mensaje claro en
// lugar de fallar en build o de inventar datos.

import { neon } from "@neondatabase/serverless";

export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Row[]>;
export type SqlClient = Sql | null;
export type DbDriver = "neon" | "pg" | "pglite";

let cached: SqlClient | undefined;

/** Decide el controlador a partir de la URL (DB_DRIVER manda si está definido). */
export function detectDriver(url: string, override = process.env.DB_DRIVER): DbDriver {
  if (override === "neon" || override === "pg" || override === "pglite") return override;
  if (url.startsWith("pglite:")) return "pglite";
  try {
    const host = new URL(url).hostname;
    if (host.endsWith(".neon.tech")) return "neon";
  } catch {
    // URL rara: que `pg` dé el error claro al conectar.
  }
  return "pg";
}

/** Convierte una plantilla `sql` en texto con $1, $2… y su lista de valores. */
export function toQuery(strings: TemplateStringsArray, values: unknown[]): { text: string; params: unknown[] } {
  let text = strings[0];
  for (let i = 0; i < values.length; i++) text += `$${i + 1}${strings[i + 1]}`;
  return { text, params: values.map(serialize) };
}

// Fechas como texto, igual que Neon por HTTP: date (1082), timestamp (1114),
// timestamptz (1184) y time (1083). Así la app ve el mismo formato con los
// tres controladores (con `pg` y pglite llegarían como objetos Date).
export const TEXT_DATE_OIDS = [1082, 1083, 1114, 1184] as const;
const asText = (v: string) => v;
const PGLITE_TEXT_DATES = Object.fromEntries(TEXT_DATE_OIDS.map((oid) => [oid, asText]));

// `pg` convierte arreglos de JS en arreglos de Postgres; las columnas JSONB de
// este esquema esperan JSON, igual que con Neon. Objetos y arreglos van como JSON.
function serialize(v: unknown): unknown {
  if (v === undefined) return null;
  if (v === null || v instanceof Date || typeof v !== "object") return v;
  return JSON.stringify(v);
}

type PgModule = typeof import("pg");

/**
 * `pg` es CommonJS: con webpack las clases llegan arriba y con Node (ESM,
 * tsx, el build de Vercel) llegan dentro de `default`. Se aceptan las dos formas.
 */
export function unwrapPg(mod: PgModule & { default?: PgModule }): PgModule {
  return typeof mod.Pool === "function" ? mod : (mod.default ?? mod);
}

function pgClient(url: string): Sql {
  let pool: import("pg").Pool | undefined;
  return async (strings, ...values) => {
    if (!pool) {
      const { Pool, types: pgTypes } = unwrapPg(await import("pg"));
      const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
      // TLS siempre verificado fuera de localhost. Si el proveedor firma con
      // su propia CA (Supabase), se pega su certificado en DATABASE_CA_CERT.
      const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
      pool = new Pool({
        connectionString: url,
        max: 3,
        ssl: local ? undefined : ca ? { ca } : true,
        types: {
          getTypeParser: ((oid: number, format?: "text" | "binary") =>
            (TEXT_DATE_OIDS as readonly number[]).includes(oid)
              ? asText
              : pgTypes.getTypeParser(oid, (format ?? "text") as "text")) as typeof pgTypes.getTypeParser,
        },
      });
    }
    const { text, params } = toQuery(strings, values);
    const res = await pool.query(text, params);
    return res.rows as Row[];
  };
}

function pgliteClient(url: string): Sql {
  let db: Promise<import("@electric-sql/pglite").PGlite> | undefined;
  const dataDir = url.slice("pglite:".length).trim() || undefined;
  return async (strings, ...values) => {
    if (!db) {
      // El nombre va en una variable para que el empaquetador de Next no lo
      // incluya en producción.
      const mod = "@electric-sql/pglite";
      db = import(/* webpackIgnore: true */ mod).then(
        (m: typeof import("@electric-sql/pglite")) => new m.PGlite(dataDir)
      );
    }
    const { text, params } = toQuery(strings, values);
    const res = await (await db).query(text, params, { parsers: PGLITE_TEXT_DATES });
    return res.rows as Row[];
  };
}

export function getSql(): SqlClient {
  if (cached !== undefined) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) {
    cached = null;
    return cached;
  }
  const driver = detectDriver(url);
  if (driver === "neon") cached = neon(url) as unknown as Sql;
  else if (driver === "pglite") cached = pgliteClient(url);
  else cached = pgClient(url);
  return cached;
}

/** Solo para pruebas: olvida el cliente para releer DATABASE_URL. */
export function resetSqlForTests(): void {
  cached = undefined;
}

export function dbConfigured(): boolean {
  return getSql() !== null;
}

/** Respuesta 503 estándar cuando la base de datos no está configurada. */
export function dbNotConfiguredResponse() {
  return Response.json(
    {
      error:
        "Base de datos no configurada. Define DATABASE_URL (Neon o Supabase, plan gratuito) en las variables de entorno. Ver docs/SETUP.md.",
    },
    { status: 503 }
  );
}
