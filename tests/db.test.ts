// Pruebas del acceso a datos: elección de controlador, armado de consultas y
// una ida y vuelta real contra Postgres en proceso (pglite) con el esquema.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { detectDriver, getSql, resetSqlForTests, toQuery } from "../lib/db";
import { migrate } from "../scripts/migrate";

describe("db", () => {
  test("elige el controlador por la URL", () => {
    assert.equal(detectDriver("postgres://u:p@ep-x.us-east-2.aws.neon.tech/db", ""), "neon");
    assert.equal(detectDriver("postgres://u:p@aws-0-us-east-1.pooler.supabase.com:6543/postgres", ""), "pg");
    assert.equal(detectDriver("pglite:", ""), "pglite");
    assert.equal(detectDriver("postgres://u:p@localhost:5432/db", "neon"), "neon");
  });

  test("convierte la plantilla en $1, $2 y manda arreglos/objetos como JSON", () => {
    const strings = Object.assign(["SELECT ", " , ", ""], { raw: ["SELECT ", " , ", ""] });
    const q = toQuery(strings as unknown as TemplateStringsArray, [["a"], { b: 1 }]);
    assert.equal(q.text, "SELECT $1 , $2");
    assert.deepEqual(q.params, ['["a"]', '{"b":1}']);
  });

  test("aplica el esquema y guarda/lee con pglite", async () => {
    process.env.DATABASE_URL = "pglite:";
    resetSqlForTests();
    const n = await migrate();
    assert.ok(n > 10);
    await migrate(); // idempotente
    const sql = getSql()!;
    const brands = await sql`SELECT id FROM brands ORDER BY id`;
    assert.ok(brands.some((b) => b.id === "brand-ndg"));
    await sql`INSERT INTO posts (id, brand_id, kind, account_ids) VALUES (${"p-db"}, ${"brand-ndg"}, ${"post"}, ${["x"]})`;
    const [row] = await sql`SELECT account_ids FROM posts WHERE id = ${"p-db"}`;
    assert.deepEqual(row.account_ids, ["x"]);
    // Fechas como texto (igual que Neon), no como objetos Date.
    const [b] = await sql`SELECT created_at, CURRENT_DATE AS hoy FROM brands LIMIT 1`;
    assert.equal(typeof b.created_at, "string");
    assert.match(String(b.hoy), /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(!Number.isNaN(new Date(String(b.created_at)).getTime()));
    delete process.env.DATABASE_URL;
    resetSqlForTests();
  });
});
