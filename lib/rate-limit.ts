// Límite simple de intentos, en memoria (por instancia del servidor). En
// Vercel cada instancia lleva su propia cuenta: frena abusos tontos, no un
// ataque distribuido (para eso, el firewall de Vercel). Sin dependencias.

export interface RateLimiter {
  /** true si el intento cabe en la ventana (y lo cuenta); false si ya se pasó. */
  hit(key: string, now?: number): boolean;
  reset(): void;
}

export function createRateLimiter(opts: { limit: number; windowMs: number; maxKeys?: number }): RateLimiter {
  const hits = new Map<string, number[]>();
  const maxKeys = opts.maxKeys ?? 5000;
  return {
    hit(key, now = Date.now()) {
      const since = now - opts.windowMs;
      const recent = (hits.get(key) ?? []).filter((t) => t > since);
      if (recent.length >= opts.limit) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      if (hits.size > maxKeys) {
        // Limpieza barata: tira las llaves sin intentos recientes; si aún
        // sobran, las más viejas.
        const stale: string[] = [];
        hits.forEach((times, k) => {
          if (times.every((t) => t <= since)) stale.push(k);
        });
        for (const k of stale) hits.delete(k);
        while (hits.size > maxKeys) {
          const oldest = hits.keys().next().value;
          if (oldest === undefined) break;
          hits.delete(oldest);
        }
      }
      return true;
    },
    reset() {
      hits.clear();
    },
  };
}

/** IP de quien llama según los headers del proxy (Vercel pone x-forwarded-for). */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return (headers.get("x-real-ip") ?? "desconocida").slice(0, 64);
}

/** Límites de las rutas de acceso (compartidos por todas las peticiones de la instancia). */
export const loginLimits = {
  /** Contraseña de respaldo: 10 intentos por IP cada 15 min. */
  passwordByIp: createRateLimiter({ limit: 10, windowMs: 15 * 60_000 }),
  /** Pedir enlace por correo: 5 por correo y 20 por IP cada 15 min. */
  emailByAddress: createRateLimiter({ limit: 5, windowMs: 15 * 60_000 }),
  emailByIp: createRateLimiter({ limit: 20, windowMs: 15 * 60_000 }),
  /** Usar un enlace: 30 por IP cada 15 min. */
  verifyByIp: createRateLimiter({ limit: 30, windowMs: 15 * 60_000 }),
};
