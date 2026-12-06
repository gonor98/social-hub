// Aplica db/schema.sql con el mismo controlador que usa la app (Neon, `pg` o
// pglite). Es idempotente: se puede correr cada vez que se actualiza el código.
//   DATABASE_URL=... npm run db:migrate
// En Vercel corre solo antes de cada build (script vercel-build).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getSql } from "../lib/db";

/** Separa el SQL en sentencias (`;` al final de línea) y quita comentarios sueltos. */
export function splitStatements(schema: string): string[] {
  return schema
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s && !s.split("\n").every((l) => l.trim() === "" || l.trim().startsWith("--")));
}

export async function migrate(): Promise<number> {
  const sql = getSql();
  if (!sql) throw new Error("Falta DATABASE_URL.");
  const path = fileURLToPath(new URL("../db/schema.sql", import.meta.url));
  const statements = splitStatements(readFileSync(path, "utf8"));
  for (const stmt of statements) {
    const strings = Object.assign([stmt], { raw: [stmt] }) as unknown as TemplateStringsArray;
    await sql(strings);
  }
  return statements.length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // --si-hay-base: en el build de Vercel, sin DATABASE_URL no hace nada (vistas
  // previas sin base); con DATABASE_URL aplica el esquema y, si falla, detiene
  // el build para no publicar una app sin tablas.
  if (process.argv.includes("--si-hay-base") && !process.env.DATABASE_URL) {
    console.log("Sin DATABASE_URL: no se aplica el esquema.");
    process.exit(0);
  }
  migrate()
    .then((n) => {
      console.log(`Esquema aplicado: ${n} sentencias.`);
      process.exit(0);
    })
    .catch((e) => {
      // Solo el mensaje: nunca la URL de conexión.
      console.error(`No se pudo aplicar el esquema: ${e instanceof Error ? e.message : e}`);
      process.exit(1);
    });
}
