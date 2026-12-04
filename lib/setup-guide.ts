// Textos del asistente /configuracion: qué variable va dónde y el paso exacto.
// Solo nombres de variables y enlaces a consolas oficiales (nada secreto).
// Todo es gratis: Vercel Hobby, Neon/Supabase Free y las apps de desarrollador
// de cada red (X está apagado por costo salvo que Gonzalo lo autorice).

import type { Platform } from "./types";

export interface NetworkGuide {
  id: Platform;
  label: string;
  envVars: string[];
  consoleUrl: string;
  consoleLabel: string;
  steps: string[];
}

export const NETWORK_GUIDES: NetworkGuide[] = [
  {
    id: "instagram",
    label: "Instagram (app de Meta)",
    envVars: ["META_APP_ID", "META_APP_SECRET"],
    consoleUrl: "https://developers.facebook.com/apps/",
    consoleLabel: "Meta for Developers",
    steps: [
      "Crea (o abre) tu app tipo Empresa en Meta for Developers con el producto Inicio de sesión con Facebook para empresas.",
      "En Configuración del inicio de sesión, pega la URL de callback de Instagram en «URI de redireccionamiento de OAuth válidos».",
      "Copia el Identificador de la app y la Clave secreta a META_APP_ID y META_APP_SECRET en Vercel (Settings > Environment Variables) y vuelve a desplegar.",
    ],
  },
  {
    id: "facebook",
    label: "Facebook (misma app de Meta)",
    envVars: ["META_APP_ID", "META_APP_SECRET"],
    consoleUrl: "https://developers.facebook.com/apps/",
    consoleLabel: "Meta for Developers",
    steps: [
      "Es la misma app de Meta que Instagram: no crees otra.",
      "Agrega también esta URL de callback en «URI de redireccionamiento de OAuth válidos» (Meta acepta varias).",
    ],
  },
  {
    id: "tiktok",
    label: "TikTok",
    envVars: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
    consoleUrl: "https://developers.tiktok.com/apps/",
    consoleLabel: "TikTok for Developers",
    steps: [
      "Crea una app en TikTok for Developers con Login Kit y Content Posting API.",
      "En Login Kit, pega la URL de callback en «Redirect URI».",
      "Copia Client key y Client secret a TIKTOK_CLIENT_KEY y TIKTOK_CLIENT_SECRET en Vercel y vuelve a desplegar.",
    ],
  },
  {
    id: "youtube",
    label: "YouTube (Google Cloud)",
    envVars: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
    consoleUrl: "https://console.cloud.google.com/apis/credentials",
    consoleLabel: "Google Cloud: Credenciales",
    steps: [
      "En Google Cloud habilita YouTube Data API v3 y YouTube Analytics API (gratis con cuota).",
      "Crea un ID de cliente OAuth tipo «Aplicación web» y pega la URL de callback en «URI de redireccionamiento autorizados».",
      "Copia ID de cliente y Secreto a YOUTUBE_CLIENT_ID y YOUTUBE_CLIENT_SECRET en Vercel y vuelve a desplegar.",
    ],
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    envVars: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
    consoleUrl: "https://www.linkedin.com/developers/apps",
    consoleLabel: "LinkedIn Developers",
    steps: [
      "Crea una app en LinkedIn Developers ligada a la página de la empresa y pide «Share on LinkedIn» y «Sign In with LinkedIn using OpenID Connect».",
      "En la pestaña Auth, pega la URL de callback en «Authorized redirect URLs».",
      "Copia Client ID y Client Secret a LINKEDIN_CLIENT_ID y LINKEDIN_CLIENT_SECRET en Vercel y vuelve a desplegar.",
    ],
  },
  {
    id: "x",
    label: "X (de pago: apagado por la regla $0)",
    envVars: ["X_CLIENT_ID", "X_CLIENT_SECRET", "X_PAID_API_OK"],
    consoleUrl: "https://developer.x.com/en/portal/dashboard",
    consoleLabel: "X Developer Portal",
    steps: [
      "La API de X cobra por uso. Solo Gonzalo decide activarla; mientras tanto déjala apagada.",
      "Si la autoriza: crea una app con OAuth 2.0 (tipo Web App) y pega la URL de callback en «Callback URI».",
      "Copia Client ID y Client Secret a X_CLIENT_ID y X_CLIENT_SECRET y pon X_PAID_API_OK=true en Vercel.",
    ],
  },
];

export interface SimpleGuide {
  id: string;
  label: string;
  envVars: string[];
  steps: string[];
  link?: { href: string; label: string };
}

export const BASE_GUIDES: Record<"database" | "schema" | "appUrl", SimpleGuide> = {
  database: {
    id: "base-de-datos",
    label: "Base de datos (Postgres gratis)",
    envVars: ["DATABASE_URL"],
    steps: [
      "Crea un proyecto gratis en Neon (o Supabase) y copia la cadena de conexión.",
      "Pégala en DATABASE_URL en Vercel (Settings > Environment Variables) y vuelve a desplegar.",
    ],
    link: { href: "https://console.neon.tech/", label: "Neon" },
  },
  schema: {
    id: "esquema",
    label: "Tablas de la base (db/schema.sql)",
    envVars: [],
    steps: [
      "En tu computadora, con DATABASE_URL en .env.local, corre: npm run db:migrate",
      "O pega db/schema.sql en el editor SQL de Neon/Supabase y ejecútalo. Es idempotente: puedes repetirlo.",
    ],
  },
  appUrl: {
    id: "url-publica",
    label: "URL pública de la app",
    envVars: ["NEXT_PUBLIC_APP_URL"],
    steps: [
      "Pon en NEXT_PUBLIC_APP_URL la URL de producción, sin barra final (p. ej. https://social-hub.vercel.app).",
      "Todas las URLs de callback y del MCP salen de aquí: si cambias de dominio, actualízalas en cada consola.",
    ],
    link: { href: "https://vercel.com/dashboard", label: "Vercel" },
  },
};

export const SECRET_GUIDES: Record<
  "ownerPassword" | "sessionSecret" | "encryptionKey" | "mcpToken" | "cronSecret",
  SimpleGuide
> = {
  ownerPassword: {
    id: "contrasena",
    label: "Contraseña de entrada",
    envVars: ["OWNER_PASSWORD"],
    steps: ["Una frase larga (12+ caracteres) que solo sepan Gonzalo y Nat. Se escribe en Vercel, nunca en el chat ni en el repo."],
  },
  sessionSecret: {
    id: "sesion",
    label: "Firma de la sesión",
    envVars: ["SESSION_SECRET"],
    steps: ["Genera uno con: openssl rand -hex 32 y pégalo en SESSION_SECRET. Cambiarlo cierra todas las sesiones."],
  },
  encryptionKey: {
    id: "cifrado",
    label: "Clave de cifrado de tokens",
    envVars: ["ENCRYPTION_KEY"],
    steps: [
      "Genera una con: openssl rand -hex 32 (64 caracteres hexadecimales) y pégala en ENCRYPTION_KEY.",
      "No la cambies después de conectar cuentas: los tokens guardados ya no se podrían leer y habría que reconectar.",
    ],
  },
  mcpToken: {
    id: "token-mcp",
    label: "Token de los agentes (MCP)",
    envVars: ["MCP_TOKEN"],
    steps: [
      "Genera uno con: openssl rand -hex 32 y pégalo en MCP_TOKEN.",
      "Ese mismo valor lo pones en cada agente como SOCIAL_HUB_TOKEN (variable de entorno de tu equipo). Solo lee y deja borradores.",
    ],
  },
  cronSecret: {
    id: "cron",
    label: "Token del cron de la cola",
    envVars: ["CRON_SECRET"],
    steps: ["Genera otro distinto con: openssl rand -hex 32 y pégalo en CRON_SECRET. Vercel Cron lo manda solo."],
  },
};

export const LOGIN_GUIDES: Record<"google" | "apple" | "email", SimpleGuide> = {
  google: {
    id: "login-google",
    label: "Entrar con Google",
    envVars: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "OWNER_EMAILS", "ALLOWED_EMAILS"],
    steps: [
      "En Google Cloud, en un proyecto solo para login (separado del de YouTube), configura la pantalla de consentimiento como External con openid, email y profile, y publícala.",
      "Crea un ID de cliente OAuth (Aplicación web) con la redirección <APP>/api/auth/google/callback y pega su ID y secreto en las variables.",
      "Pon tu correo en OWNER_EMAILS y el de Nat en ALLOWED_EMAILS: nadie más puede entrar.",
    ],
    link: { href: "https://console.cloud.google.com/apis/credentials", label: "Google Cloud" },
  },
  apple: {
    id: "login-apple",
    label: "Entrar con Apple",
    envVars: ["APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"],
    steps: ["Requiere Apple Developer Program (US$99 al año): rompe la regla de $0, lo decide Gonzalo. La alternativa gratis es Google o el enlace por correo."],
    link: { href: "https://developer.apple.com/account/resources/identifiers/list/serviceId", label: "Apple Developer" },
  },
  email: {
    id: "login-correo",
    label: "Entrar con enlace por correo",
    envVars: ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"],
    steps: ["Usa el SMTP de Gmail (smtp.gmail.com, puerto 465) con una contraseña de aplicación que crea Gonzalo, o el SMTP gratis de Brevo o Resend. El remitente va en SMTP_FROM."],
    link: { href: "https://myaccount.google.com/apppasswords", label: "Contraseñas de aplicación de Google" },
  },
};
