// Pruebas del cifrado de tokens (AES-256-GCM) y del registro de proveedores.

import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { decryptToken, encryptToken } from "../lib/crypto";
import { isSupportedProvider } from "../lib/connectors/index";

beforeEach(() => {
  process.env.ENCRYPTION_KEY = randomBytes(32).toString("hex");
});

describe("crypto", () => {
  test("cifra y descifra; cada cifrado usa un IV distinto", () => {
    const a = encryptToken("token-secreto");
    const b = encryptToken("token-secreto");
    assert.notEqual(a, b);
    assert.notEqual(a.split(":")[0], b.split(":")[0]);
    assert.equal(decryptToken(a), "token-secreto");
  });

  test("un texto cifrado alterado no se descifra", () => {
    const [iv, data, tag] = encryptToken("token-secreto").split(":");
    const flipped = (parseInt(data.slice(0, 2), 16) ^ 1).toString(16).padStart(2, "0") + data.slice(2);
    assert.throws(() => decryptToken(`${iv}:${flipped}:${tag}`));
  });

  test("un tag recortado se rechaza (sin falsificación por tags cortos)", () => {
    const [iv, data, tag] = encryptToken("token-secreto").split(":");
    assert.throws(() => decryptToken(`${iv}:${data}:${tag.slice(0, 8)}`), /inválido/);
  });

  test("otra clave no descifra", () => {
    const packed = encryptToken("token-secreto");
    process.env.ENCRYPTION_KEY = randomBytes(32).toString("hex");
    assert.throws(() => decryptToken(packed));
  });

  test("la clave de ejemplo (ceros) y claves mal formadas se rechazan", () => {
    process.env.ENCRYPTION_KEY = "0".repeat(64);
    assert.throws(() => encryptToken("x"), /ejemplo/);
    process.env.ENCRYPTION_KEY = "zz".repeat(32);
    assert.throws(() => encryptToken("x"), /hexadecimal/);
    delete process.env.ENCRYPTION_KEY;
    assert.throws(() => encryptToken("x"), /no configurada/);
  });
});

describe("proveedores OAuth", () => {
  test("solo plataformas reales, no propiedades heredadas", () => {
    assert.equal(isSupportedProvider("instagram"), true);
    assert.equal(isSupportedProvider("constructor"), false);
    assert.equal(isSupportedProvider("toString"), false);
    assert.equal(isSupportedProvider("__proto__"), false);
  });
});
