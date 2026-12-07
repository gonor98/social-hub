// Estado de configuración de Social Hub para el asistente /configuracion.
//
// REGLA: aquí solo salen booleanos (lista / falta) y URLs públicas. Nunca el
// valor de una variable, ni su largo, ni un fragmento: ni contraseñas, ni
// secretos, ni tokens, ni la cadena de conexión de la base de datos.

import { getEnv } from "./env";
import { getSql } from "./db";
import { encryptToken } from "./crypto";
import { isAgentAllowed } from "./auth";
import { pushConfig } from "./push";
import type { Platform } from "./types";

/** Tablas y columnas mínimas que confirman que db/schema.sql ya se aplicó. */
const REQUIRED_TABLES = [
  "brands",
  "social_accounts",
  "media_items",
  "posts",
  "inbox_threads",
  "inbox_messages",
  "metric_snapshots",
  "learning_notes",
  "youtube_analyses",
  "repurpose_jobs",
];
const REQUIRED_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ["posts", "approved_by"],
  ["inbox_threads", "draft_reply"],
];

/** Métodos de inicio de sesión opcionales: la fila solo aparece si existe alguna de sus variables. */
export const LOGIN_METHODS = {
  // Mismos nombres que usa el login (lib/session.ts y app/api/auth/*).
  google: [["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]],
  apple: [["APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"]],
  email: [["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"]],
} as const;
export type LoginMethod = keyof typeof LOGIN_METHODS;

/** Variables de la app OAuth de cada red (una app de Meta sirve a Instagram y Facebook). */
export const NETWORK_ENV: Record<Platform, readonly string[]> = {
  instagram: ["META_APP_ID", "META_APP_SECRET"],
  facebook: ["META_APP_ID", "META_APP_SECRET"],
  tiktok: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
  youtube: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
  linkedin: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
  x: ["X_CLIENT_ID", "X_CLIENT_SECRET"],
};

const NETWORK_IDS = Object.keys(NETWORK_ENV) as Platform[];

export interface NetworkStatus {
  /** Las variables de la app OAuth existen. */
  configured: boolean;
  /** Se puede conectar desde /cuentas (configurada y, en X, con el pago autorizado). */
  ready: boolean;
  /** URL de callback exacta para pegar en la consola de la red. */
  callbackUrl: string;
}

export interface SetupStatus {
  urls: {
    /** URL base usada para callbacks y MCP (NEXT_PUBLIC_APP_URL o, si falta, la de esta petición). */
    app: string;
    appFromEnv: boolean;
    /** false si NEXT_PUBLIC_APP_URL apunta a otro dominio que el que estás usando. */
    appMatchesRequest: boolean | null;
    mcp: string;
  };
  database: {
    configured: boolean;
    reachable: boolean | null;
    schemaApplied: boolean | null;
  };
  secrets: {
    ownerPassword: boolean;
    sessionSecret: boolean;
    encryptionKey: boolean;
    mcpToken: boolean;
    cronSecret: boolean;
    /** CRON_SECRET distinto de MCP_TOKEN (null si falta alguno). */
    cronDistinct: boolean | null;
  };
  agents: {
    /** El middleware deja pasar a los agentes a /api/mcp con MCP_TOKEN. */
    mcpRouteAllowed: boolean;
  };
  login: {
    password: boolean;
    /** null = ese método no está en uso (no existe ninguna de sus variables). */
    google: boolean | null;
    apple: boolean | null;
    email: boolean | null;
  };
  networks: Record<Platform, NetworkStatus>;
  /** Avisos push de la app instalable (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT válidas). */
  push: {
    configured: boolean;
  };
  extras: {
    xPaidApiAllowed: boolean;
    youtubeLabApiKey: boolean;
  };
}

function has(name: string): boolean {
  return getEnv(name) !== undefined;
}

function longEnough(name: string, min: number): boolean {
  const v = getEnv(name);
  return v !== undefined && v.length >= min;
}

function loginState(method: LoginMethod): boolean | null {
  const groups = LOGIN_METHODS[method] as ReadonlyArray<ReadonlyArray<string>>;
  const used = groups.some((g) => g.some(has));
  if (!used) return null;
  return groups.some((g) => g.every(has));
}

function encryptionKeyValid(): boolean {
  try {
    encryptToken("prueba");
    return true;
  } catch {
    return false;
  }
}

function normalizeBase(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function databaseStatus(): Promise<SetupStatus["database"]> {
  const sql = getSql();
  if (!sql) return { configured: false, reachable: null, schemaApplied: null };
  try {
    const rows = await withTimeout(
      sql`select table_name, column_name from information_schema.columns where table_schema = current_schema()`,
      5000
    );
    const tables = new Set(rows.map((r) => String(r.table_name)));
    const columns = new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
    const schemaApplied =
      REQUIRED_TABLES.every((t) => tables.has(t)) &&
      REQUIRED_COLUMNS.every(([t, c]) => columns.has(`${t}.${c}`));
    return { configured: true, reachable: true, schemaApplied };
  } catch {
    // No se devuelve el error: podría traer el host o el usuario de la base.
    return { configured: true, reachable: false, schemaApplied: null };
  }
}

/**
 * Calcula el estado de configuración. `requestOrigin` es el origen de la
 * petición (para avisar si NEXT_PUBLIC_APP_URL apunta a otro dominio).
 */
export async function getSetupStatus(
  requestOrigin?: string,
  options: { skipDatabase?: boolean } = {}
): Promise<SetupStatus> {
  const envBase = normalizeBase(getEnv("NEXT_PUBLIC_APP_URL"));
  const reqBase = normalizeBase(requestOrigin);
  const app = envBase ?? reqBase ?? "http://localhost:3000";

  const mcpToken = longEnough("MCP_TOKEN", 32);
  const cronSecret = longEnough("CRON_SECRET", 32);
  const xPaidApiAllowed = getEnv("X_PAID_API_OK") === "true";

  const networks = {} as Record<Platform, NetworkStatus>;
  for (const id of NETWORK_IDS) {
    const configured = NETWORK_ENV[id].every(has);
    networks[id] = {
      configured,
      ready: configured && (id !== "x" || xPaidApiAllowed),
      callbackUrl: `${app}/api/oauth/${id}/callback`,
    };
  }

  return {
    urls: {
      app,
      appFromEnv: envBase !== null,
      appMatchesRequest: envBase && reqBase ? new URL(envBase).origin === new URL(reqBase).origin : null,
      mcp: `${app}/api/mcp`,
    },
    database: options.skipDatabase
      ? { configured: getSql() !== null, reachable: null, schemaApplied: null }
      : await databaseStatus(),
    secrets: {
      ownerPassword: longEnough("OWNER_PASSWORD", 12),
      sessionSecret: longEnough("SESSION_SECRET", 32),
      encryptionKey: encryptionKeyValid(),
      mcpToken,
      cronSecret,
      cronDistinct: mcpToken && cronSecret ? getEnv("MCP_TOKEN") !== getEnv("CRON_SECRET") : null,
    },
    agents: {
      mcpRouteAllowed: isAgentAllowed("POST", "/api/mcp"),
    },
    login: {
      password: longEnough("OWNER_PASSWORD", 12) && longEnough("SESSION_SECRET", 32),
      google: loginState("google"),
      apple: loginState("apple"),
      email: loginState("email"),
    },
    networks,
    push: { configured: pushConfig() !== null },
    extras: {
      xPaidApiAllowed,
      youtubeLabApiKey: has("YOUTUBE_API_KEY"),
    },
  };
}
