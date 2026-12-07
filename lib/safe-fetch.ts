// Descarga segura de URLs que NO controlamos (las que registra una persona o un
// agente como "medio" de un post). Protege contra SSRF: que alguien registre
// https://169.254.169.254/... o un dominio propio que apunte a una IP interna y
// haga que el servidor lea la red de adentro (metadatos de la nube, la base...).
//
// Reglas:
//   - Solo https:, sin usuario ni contraseña en la URL.
//   - Se resuelve el DNS y TODAS las direcciones deben ser públicas: se
//     rechazan loopback, privadas (10/8, 172.16/12, 192.168/16), link-local
//     (169.254/16), CGNAT (100.64/10), reservadas, multicast, IPv6 locales
//     (::1, fc00::/7, fe80::/10...), IPv4 dentro de IPv6 (::ffff:, NAT64, 6to4)
//     y nombres como "localhost", "*.local" o "*.internal".
//   - La conexión se ancla a la IP ya validada (no se resuelve de nuevo): un
//     DNS que cambia entre la revisión y la descarga ("rebinding") no sirve.
//   - Las redirecciones no se siguen a ciegas: cada salto se vuelve a validar
//     (máximo 3).
//   - Límite de tiempo y de tamaño (se corta la descarga al pasarse).
//
// NO es para las APIs oficiales de las redes (graph.facebook.com, googleapis,
// api.linkedin.com...): esas URLs las pone el código, no una persona.
// DNS y transporte se pueden inyectar para probar sin red.

import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { LookupFunction } from "node:net";

export const SAFE_FETCH_DEFAULTS = {
  timeoutMs: 30_000,
  maxBytes: 25 * 1024 * 1024,
  maxRedirects: 3,
} as const;

/** Error con mensaje en español, seguro de mostrar (nunca trae IPs internas ni tokens). */
export class SafeFetchError extends Error {
  constructor(
    message: string,
    readonly code: "url" | "blocked" | "dns" | "redirects" | "timeout" | "size" | "http" | "network"
  ) {
    super(message);
    this.name = "SafeFetchError";
  }
}

// ---------------------------------------------------------------------------
// Direcciones IP

function parseIPv4(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

function blockedIPv4(o: number[]): boolean {
  const [a, b, c] = o;
  if (a === 0) return true; // 0.0.0.0/8 "esta red"
  if (a === 10) return true; // privada
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local (metadatos de la nube)
  if (a === 172 && b >= 16 && b <= 31) return true; // privada
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // documentación
  if (a === 192 && b === 168) return true; // privada
  if (a === 198 && (b === 18 || b === 19)) return true; // pruebas de red 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // documentación
  if (a === 203 && b === 0 && c === 113) return true; // documentación
  if (a >= 224) return true; // multicast y reservadas (incluye 255.255.255.255)
  return false;
}

/** Ocho grupos de 16 bits de una IPv6, o null si no es válida. */
function parseIPv6(input: string): number[] | null {
  let ip = input;
  const zone = ip.indexOf("%");
  if (zone !== -1) ip = ip.slice(0, zone);
  if (isIP(ip) !== 6) return null;
  // Cola IPv4 ("::ffff:1.2.3.4") -> dos grupos hex.
  const dotted = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(ip);
  if (dotted) {
    const v4 = parseIPv4(dotted[1]);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    ip = ip.slice(0, ip.length - dotted[1].length) + `${hi}:${lo}`;
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 0) return null;
  const groups = [...head, ...(halves.length === 2 ? Array(missing).fill("0") : []), ...tail];
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

function v4FromGroups(hi: number, lo: number): number[] {
  return [hi >> 8, hi & 255, lo >> 8, lo & 255];
}

function blockedIPv6(g: number[]): boolean {
  const allZeroUntil = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (allZeroUntil(7) && (g[7] === 0 || g[7] === 1)) return true; // :: y ::1
  // ::ffff:a.b.c.d (IPv4 mapeada) y ::a.b.c.d (compatible, obsoleta): se juzga la IPv4.
  if (allZeroUntil(5) && (g[5] === 0xffff || g[5] === 0)) return blockedIPv4(v4FromGroups(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b) return true; // NAT64 64:ff9b::/96 y 64:ff9b:1::/48
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // 100::/64 descartar
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 locales únicas
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (obsoleta)
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentación
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
  if (g[0] === 0x2002) return blockedIPv4(v4FromGroups(g[1], g[2])); // 6to4: se juzga la IPv4 que lleva
  return false;
}

/** true si la IP (v4 o v6) NO es una dirección pública de internet. Lo que no se entiende, se bloquea. */
export function isBlockedIp(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, "");
  const kind = isIP(bare.split("%")[0]);
  if (kind === 4) {
    const o = parseIPv4(bare);
    return o ? blockedIPv4(o) : true;
  }
  if (kind === 6) {
    const g = parseIPv6(bare);
    return g ? blockedIPv6(g) : true;
  }
  return true;
}

// ---------------------------------------------------------------------------
// URL y nombres de host

const BLOCKED_SUFFIXES = [".localhost", ".local", ".localdomain", ".internal", ".intranet", ".lan", ".home", ".corp"];

/**
 * Revisión SIN red: esquema https, sin credenciales, y un host que no sea
 * "localhost", un nombre interno ni una IP privada escrita a mano. Sirve para
 * rechazar rápido al registrar un medio; la descarga repite la revisión con DNS.
 * Devuelve la URL ya parseada o lanza SafeFetchError.
 */
export function assertSafeUrlSyntax(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SafeFetchError("La URL del medio no es válida.", "url");
  }
  if (url.protocol !== "https:") {
    throw new SafeFetchError("La URL del medio debe empezar por https://.", "url");
  }
  if (url.username || url.password) {
    throw new SafeFetchError("La URL del medio no puede llevar usuario ni contraseña.", "url");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  if (!host) throw new SafeFetchError("La URL del medio no es válida.", "url");
  if (isIP(host.split("%")[0])) {
    if (isBlockedIp(host)) throw new SafeFetchError("La URL del medio apunta a una dirección no permitida.", "blocked");
    return url;
  }
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s)) || !host.includes(".")) {
    throw new SafeFetchError("La URL del medio apunta a una dirección no permitida.", "blocked");
  }
  return url;
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

/** Resolución real (todas las direcciones del nombre). */
export const defaultResolver: Resolver = async (hostname) => {
  const rows = await dnsLookup(hostname, { all: true, verbatim: true });
  return rows.map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }));
};

/** Valida la URL y devuelve las direcciones públicas a las que se puede conectar. */
export async function resolvePublicTarget(
  value: string,
  resolver: Resolver = defaultResolver
): Promise<{ url: URL; addresses: ResolvedAddress[] }> {
  const url = assertSafeUrlSyntax(value);
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host.split("%")[0])) {
    return { url, addresses: [{ address: host, family: isIP(host) === 6 ? 6 : 4 }] };
  }
  let addresses: ResolvedAddress[];
  try {
    addresses = await resolver(host);
  } catch {
    throw new SafeFetchError("No se pudo resolver el dominio de la URL del medio.", "dns");
  }
  if (addresses.length === 0) {
    throw new SafeFetchError("No se pudo resolver el dominio de la URL del medio.", "dns");
  }
  // Basta una dirección interna para rechazar: un dominio "mixto" es sospechoso.
  if (addresses.some((a) => isBlockedIp(a.address))) {
    throw new SafeFetchError("La URL del medio apunta a una dirección no permitida.", "blocked");
  }
  return { url, addresses };
}

// ---------------------------------------------------------------------------
// Transporte (inyectable)

export interface RawResponse {
  status: number;
  headers: Record<string, string | undefined>;
  /** Cuerpo en trozos; el consumidor corta cuando se pasa del límite. */
  body: AsyncIterable<Uint8Array>;
  /** Cierra la conexión sin leer el resto. */
  destroy(): void;
}

export type Transport = (
  url: URL,
  addresses: ResolvedAddress[],
  opts: { signal: AbortSignal; headers: Record<string, string> }
) => Promise<RawResponse>;

/** LookupFunction que SOLO devuelve las direcciones ya validadas. */
function pinnedLookup(addresses: ResolvedAddress[]): LookupFunction {
  return ((_host: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) => {
    if (options && options.all) cb(null, addresses.map((a) => ({ address: a.address, family: a.family })));
    else cb(null, addresses[0].address, addresses[0].family);
  }) as unknown as LookupFunction;
}

/** Transporte real: node:https anclado a las IPs validadas (el certificado se verifica contra el nombre). */
export const nodeTransport: Transport = (url, addresses, { signal, headers }) =>
  new Promise<RawResponse>((resolve, reject) => {
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    const req = httpsRequest(
      {
        protocol: "https:",
        hostname,
        port: Number(url.port) || 443,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers,
        lookup: pinnedLookup(addresses),
        signal,
      },
      (res) => {
        const flat: Record<string, string | undefined> = {};
        for (const [k, v] of Object.entries(res.headers)) flat[k] = Array.isArray(v) ? v.join(", ") : v;
        resolve({
          status: res.statusCode ?? 0,
          headers: flat,
          body: res as AsyncIterable<Uint8Array>,
          destroy: () => res.destroy(),
        });
      }
    );
    req.on("error", reject);
    req.end();
  });

// ---------------------------------------------------------------------------
// Descarga

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Solo para pruebas (o para fijar otro DNS). */
  resolver?: Resolver;
  /** Solo para pruebas. */
  transport?: Transport;
  headers?: Record<string, string>;
}

export interface SafeFetchResult {
  bytes: Buffer;
  contentType: string | null;
  /** URL final, después de las redirecciones validadas. */
  finalUrl: string;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/**
 * Descarga (GET) una URL externa con todas las reglas de arriba. Lanza
 * SafeFetchError (mensaje en español, sin datos internos) si algo falla.
 */
export async function safeFetchBytes(value: string, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const timeoutMs = opts.timeoutMs ?? SAFE_FETCH_DEFAULTS.timeoutMs;
  const maxBytes = opts.maxBytes ?? SAFE_FETCH_DEFAULTS.maxBytes;
  const maxRedirects = opts.maxRedirects ?? SAFE_FETCH_DEFAULTS.maxRedirects;
  const resolver = opts.resolver ?? defaultResolver;
  const transport = opts.transport ?? nodeTransport;
  const headers = { "user-agent": "SocialHub-media-fetch/1.0", accept: "*/*", ...(opts.headers ?? {}) };

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    let current = value;
    for (let hop = 0; ; hop++) {
      const { url, addresses } = await resolvePublicTarget(current, resolver);
      let res: RawResponse;
      try {
        res = await transport(url, addresses, { signal: controller.signal, headers });
      } catch {
        if (timedOut) throw new SafeFetchError("La descarga del medio tardó demasiado.", "timeout");
        throw new SafeFetchError("No se pudo descargar el medio desde su URL.", "network");
      }

      if (REDIRECTS.has(res.status)) {
        res.destroy();
        const location = res.headers.location;
        if (!location) throw new SafeFetchError("La URL del medio redirige sin destino.", "redirects");
        if (hop >= maxRedirects) {
          throw new SafeFetchError(`La URL del medio redirige demasiadas veces (máximo ${maxRedirects}).`, "redirects");
        }
        let next: URL;
        try {
          next = new URL(location, url);
        } catch {
          throw new SafeFetchError("La URL del medio redirige a un destino inválido.", "redirects");
        }
        current = next.toString(); // la siguiente vuelta lo valida entero (https, IP pública...)
        continue;
      }

      if (res.status < 200 || res.status > 299) {
        res.destroy();
        throw new SafeFetchError(`No se pudo descargar el medio desde su URL (HTTP ${res.status}).`, "http");
      }
      const declared = Number(res.headers["content-length"]);
      if (Number.isFinite(declared) && declared > maxBytes) {
        res.destroy();
        throw new SafeFetchError(sizeMessage(maxBytes), "size");
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        for await (const chunk of res.body) {
          total += chunk.byteLength;
          if (total > maxBytes) {
            res.destroy();
            throw new SafeFetchError(sizeMessage(maxBytes), "size");
          }
          chunks.push(chunk);
        }
      } catch (e) {
        if (e instanceof SafeFetchError) throw e;
        if (timedOut) throw new SafeFetchError("La descarga del medio tardó demasiado.", "timeout");
        throw new SafeFetchError("Se cortó la descarga del medio.", "network");
      }
      return {
        bytes: Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))),
        contentType: res.headers["content-type"] ?? null,
        finalUrl: url.toString(),
      };
    }
  } finally {
    clearTimeout(timer);
  }
}

function sizeMessage(maxBytes: number): string {
  return `El medio pesa más del límite permitido (${Math.round(maxBytes / (1024 * 1024))} MB).`;
}
