// Cifrado de tokens OAuth en reposo (AES-256-GCM). La clave vive SOLO en la
// variable de entorno ENCRYPTION_KEY (32 bytes en hexadecimal). Nunca se
// guarda ningún token en texto plano ni en el repo.
//
// Formato: "iv:ciphertext:tag" en hex. IV aleatorio de 12 bytes por cada
// cifrado (nunca se reutiliza) y tag de autenticación de 16 bytes, que se
// exige completo al descifrar (un tag recortado se rechaza).

import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEX = /^[0-9a-f]+$/i;

function getKey(): Buffer {
  const hex = process.env.ENCRYPTION_KEY?.trim();
  if (!hex) {
    throw new Error(
      "ENCRYPTION_KEY no configurada. Genera una con: openssl rand -hex 32"
    );
  }
  if (hex.length !== 64 || !HEX.test(hex)) {
    throw new Error("ENCRYPTION_KEY debe ser 32 bytes en hexadecimal (64 caracteres).");
  }
  const key = Buffer.from(hex, "hex");
  // La clave de ejemplo (puros ceros) o cualquier byte repetido es pública o
  // trivial: se rechaza para no cifrar tokens con una clave conocida.
  if (key.every((b) => b === key[0])) {
    throw new Error(
      "ENCRYPTION_KEY es una clave de ejemplo (un solo byte repetido). Genera una real con: openssl rand -hex 32"
    );
  }
  return key;
}

/** Devuelve "iv:ciphertext:tag" en hexadecimal. */
export function encryptToken(plain: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv, { authTagLength: TAG_BYTES });
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${encrypted.toString("hex")}:${tag.toString("hex")}`;
}

export function decryptToken(packed: string): string {
  const parts = packed.split(":");
  const [ivHex, dataHex, tagHex] = parts;
  if (
    parts.length !== 3 ||
    !ivHex || !dataHex || !tagHex ||
    !HEX.test(ivHex) || !HEX.test(dataHex) || !HEX.test(tagHex) ||
    ivHex.length !== IV_BYTES * 2 ||
    tagHex.length !== TAG_BYTES * 2
  ) {
    throw new Error("Formato de token cifrado inválido.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    getKey(),
    Buffer.from(ivHex, "hex"),
    { authTagLength: TAG_BYTES }
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const out = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return out.toString("utf8");
}
