// Cifrado de tokens OAuth en reposo (AES-256-GCM). La clave vive SOLO en la
// variable de entorno ENCRYPTION_KEY (32 bytes en hexadecimal). Nunca se
// guarda ningún token en texto plano ni en el repo.

import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

function getKey(): Buffer {
  const hex = process.env.ENCRYPTION_KEY;
  if (!hex) {
    throw new Error(
      "ENCRYPTION_KEY no configurada. Genera una con: openssl rand -hex 32"
    );
  }
  const key = Buffer.from(hex, "hex");
  if (key.length !== 32) {
    throw new Error("ENCRYPTION_KEY debe ser 32 bytes en hexadecimal (64 caracteres).");
  }
  return key;
}

/** Devuelve "iv:ciphertext:tag" en hexadecimal. */
export function encryptToken(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${encrypted.toString("hex")}:${tag.toString("hex")}`;
}

export function decryptToken(packed: string): string {
  const [ivHex, dataHex, tagHex] = packed.split(":");
  if (!ivHex || !dataHex || !tagHex) {
    throw new Error("Formato de token cifrado inválido.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    getKey(),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const out = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return out.toString("utf8");
}
