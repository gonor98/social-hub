// El controlador `pg` de verdad (Supabase, Postgres local). `unwrapPg` se
// prueba siempre; la ida y vuelta solo corre si TEST_PG_URL apunta a un
// Postgres de pruebas (p. ej. postgres://u:p@127.0.0.1:5432/db).

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { getSql, resetSqlForTests, unwrapPg } from "../lib/db";
import { migrate } from "../scripts/migrate";

describe("controlador pg", () => {
  test("acepta el módulo con las clases arriba (webpack) o en default (Node ESM)", () => {
    class Pool {}
    const real = { Pool, types: {} } as unknown as typeof import("pg");
    assert.equal(unwrapPg(real as never), real);
    assert.equal(unwrapPg({ default: real } as never), real);
  });

  test("carga pg con import() nativo y encuentra Pool", async () => {
    const pg = unwrapPg(await import("pg"));
    assert.equal(typeof pg.Pool, "function");
    assert.equal(typeof pg.types.getTypeParser, "function");
  });

  const url = process.env.TEST_PG_URL;
  test("aplica el esquema y guarda/lee en un Postgres real", { skip: !url }, async () => {
    process.env.DATABASE_URL = url;
    resetSqlForTests();
    try {
      assert.ok((await migrate()) > 10);
      await migrate(); // idempotente
      const sql = getSql()!;
      const id = `p-pg-${Date.now()}`;
      await sql`INSERT INTO posts (id, brand_id, kind, account_ids) VALUES (${id}, ${"brand-ndg"}, ${"post"}, ${["x", "y"]})`;
      const [row] = await sql`SELECT account_ids, created_at FROM posts WHERE id = ${id}`;
      assert.deepEqual(row.account_ids, ["x", "y"]);
      assert.equal(typeof row.created_at, "string", "fechas como texto, igual que Neon");
      const ids = await sql`SELECT jsonb_array_elements_text(${JSON.stringify(["a", "b"])}::jsonb) AS v`;
      assert.deepEqual(ids.map((r) => r.v), ["a", "b"]);
      await sql`DELETE FROM posts WHERE id = ${id}`;
    } finally {
      delete process.env.DATABASE_URL;
      resetSqlForTests();
    }
  });
});
