// Helper único contra SSRF (lib/safe-fetch.ts): https, IPs públicas, redirecciones
// validadas, tope de tamaño y de tiempo. La resolución DNS y el transporte se
// inyectan: nada sale a la red.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  SafeFetchError,
  assertSafeUrlSyntax,
  isBlockedIp,
  safeFetchBytes,
  type RawResponse,
  type Resolver,
  type Transport,
} from "../lib/safe-fetch";

const publico: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
const resolverPara = (mapa: Record<string, string>): Resolver => async (host) => {
  const address = mapa[host];
  if (!address) throw new Error("ENOTFOUND");
  return [{ address, family: address.includes(":") ? 6 : 4 }];
};

function resp(status: number, headers: Record<string, string>, ...chunks: string[]): RawResponse {
  return {
    status,
    headers,
    destroy() {},
    body: (async function* () {
      for (const c of chunks) yield new TextEncoder().encode(c);
    })(),
  };
}
const transporte = (f: (url: URL) => RawResponse | Promise<RawResponse>): Transport => async (url) => f(url);

async function fallaCon(p: Promise<unknown>, code?: string) {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof SafeFetchError, `esperaba SafeFetchError, llegó ${String(e)}`);
    if (code) assert.equal((e as SafeFetchError).code, code);
    return true;
  });
}

describe("isBlockedIp", () => {
  test("bloquea privadas, loopback, link-local, CGNAT y reservadas", () => {
    for (const ip of [
      "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255",
      "192.168.1.1", "198.18.0.1", "224.0.0.1", "255.255.255.255",
    ]) {
      assert.equal(isBlockedIp(ip), true, ip);
    }
  });

  test("bloquea IPv6 locales y las que esconden una IPv4 privada", () => {
    for (const ip of [
      "::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1",
      "::ffff:a9fe:a9fe", "64:ff9b::7f00:1", "2002:7f00:1::1",
    ]) {
      assert.equal(isBlockedIp(ip), true, ip);
    }
  });

  test("deja pasar direcciones públicas", () => {
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
      assert.equal(isBlockedIp(ip), false, ip);
    }
  });
});

describe("assertSafeUrlSyntax", () => {
  test("acepta https con nombre público", () => {
    assert.equal(assertSafeUrlSyntax("https://cdn.ejemplo.com/a.png").hostname, "cdn.ejemplo.com");
  });

  test("rechaza http, credenciales, localhost y nombres internos", () => {
    for (const u of [
      "http://cdn.ejemplo.com/a.png",
      "https://user:pass@cdn.ejemplo.com/a.png",
      "https://localhost/a.png",
      "https://servicio.local/a.png",
      "https://metadata.internal/a.png",
      "https://intranet/a.png",
      "https://127.0.0.1/a.png",
      "https://[::1]/a.png",
      "https://169.254.169.254/latest/meta-data",
      "file:///etc/passwd",
      "ftp://x.com/a",
      "no es una url",
    ]) {
      assert.throws(() => assertSafeUrlSyntax(u), SafeFetchError, u);
    }
  });
});

describe("safeFetchBytes", () => {
  test("descarga normal con resolución pública", async () => {
    const r = await safeFetchBytes("https://cdn.ejemplo.com/a.png", {
      resolver: publico,
      transport: transporte(() => resp(200, { "content-type": "image/png" }, "ho", "la")),
    });
    assert.equal(r.bytes.toString(), "hola");
    assert.equal(r.contentType, "image/png");
  });

  test("un nombre que resuelve a IP privada se rechaza sin conectar", async () => {
    let conexiones = 0;
    await fallaCon(
      safeFetchBytes("https://malo.ejemplo.com/x", {
        resolver: resolverPara({ "malo.ejemplo.com": "10.0.0.5" }),
        transport: transporte(() => {
          conexiones++;
          return resp(200, {}, "x");
        }),
      })
    );
    assert.equal(conexiones, 0);
  });

  test("si UNA de las direcciones resueltas es privada, se rechaza (DNS mixto)", async () => {
    const mixto: Resolver = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ];
    await fallaCon(safeFetchBytes("https://mixto.ejemplo.com/x", { resolver: mixto, transport: transporte(() => resp(200, {}, "x")) }));
  });

  test("rechaza metadata en la nube y IPv6 local aunque el nombre parezca normal", async () => {
    for (const ip of ["169.254.169.254", "::1", "fe80::1", "100.64.1.1"]) {
      await fallaCon(
        safeFetchBytes("https://x.ejemplo.com/x", { resolver: resolverPara({ "x.ejemplo.com": ip }), transport: transporte(() => resp(200, {}, "x")) })
      );
    }
  });

  test("sigue redirecciones públicas (máx. 3) y valida cada salto", async () => {
    const saltos: string[] = [];
    const r = await safeFetchBytes("https://a.ejemplo.com/1", {
      resolver: resolverPara({ "a.ejemplo.com": "93.184.216.34", "b.ejemplo.com": "93.184.216.35" }),
      transport: transporte((u) => {
        saltos.push(u.href);
        return u.hostname === "a.ejemplo.com" ? resp(302, { location: "https://b.ejemplo.com/2" }) : resp(200, {}, "fin");
      }),
    });
    assert.equal(r.bytes.toString(), "fin");
    assert.deepEqual(saltos, ["https://a.ejemplo.com/1", "https://b.ejemplo.com/2"]);
  });

  test("una redirección hacia IP privada, http o localhost se corta", async () => {
    for (const destino of ["https://interno.ejemplo.com/x", "http://b.ejemplo.com/x", "https://127.0.0.1/x", "https://localhost/x"]) {
      let llamadas = 0;
      await fallaCon(
        safeFetchBytes("https://a.ejemplo.com/1", {
          resolver: resolverPara({ "a.ejemplo.com": "93.184.216.34", "interno.ejemplo.com": "192.168.0.10", "b.ejemplo.com": "93.184.216.35" }),
          transport: transporte((u) => {
            llamadas++;
            return u.hostname === "a.ejemplo.com" ? resp(301, { location: destino }) : resp(200, {}, "secreto");
          }),
        })
      );
      assert.equal(llamadas, 1, destino);
    }
  });

  test("más de 3 redirecciones falla", async () => {
    await fallaCon(
      safeFetchBytes("https://a.ejemplo.com/0", {
        resolver: publico,
        transport: transporte((u) => resp(302, { location: `https://a.ejemplo.com/${Number(u.pathname.slice(1)) + 1}` })),
      })
    );
  });

  test("tope de tamaño: por content-length y por conteo real", async () => {
    await fallaCon(
      safeFetchBytes("https://a.ejemplo.com/x", {
        resolver: publico,
        maxBytes: 10,
        transport: transporte(() => resp(200, { "content-length": "999" }, "x")),
      })
    );
    await fallaCon(
      safeFetchBytes("https://a.ejemplo.com/x", {
        resolver: publico,
        maxBytes: 10,
        transport: transporte(() => resp(200, {}, "123456", "789012")),
      })
    );
  });

  test("tiempo máximo: una respuesta que nunca llega se corta", async () => {
    const colgado: Transport = (_u, _a, { signal }) =>
      new Promise((_res, rej) => signal.addEventListener("abort", () => rej(new Error("abortado"))));
    await fallaCon(safeFetchBytes("https://a.ejemplo.com/x", { resolver: publico, transport: colgado, timeoutMs: 50 }));
  });

  test("un estado de error no se trata como descarga buena", async () => {
    await fallaCon(safeFetchBytes("https://a.ejemplo.com/x", { resolver: publico, transport: transporte(() => resp(404, {}, "no")) }));
  });
});
