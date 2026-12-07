// Variables de entorno. Ningún valor real vive en el repo: .env.example solo
// trae nombres y placeholders. En Vercel se configuran en el dashboard del
// proyecto (nunca en el código).

export function getEnv(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v : undefined;
}

export function requireEnv(name: string): string {
  const v = getEnv(name);
  if (!v) throw new Error(`Variable de entorno faltante: ${name}`);
  return v;
}

/** Nombres de variables que la app reconoce (ver .env.example). */
export const ENV_DOCS: Record<string, string> = {
  DATABASE_URL: "Postgres (Neon, plan gratuito) para persistencia.",
  ENCRYPTION_KEY: "Clave de 32 bytes en hex para cifrar tokens OAuth.",
  NEXT_PUBLIC_APP_URL: "URL pública de la app en Vercel.",
  VAPID_PUBLIC_KEY: "Llave pública VAPID para los avisos push (npx web-push generate-vapid-keys).",
  VAPID_PRIVATE_KEY: "Llave privada VAPID de los avisos push. Secreta: solo en Vercel.",
  VAPID_SUBJECT: "Contacto de los avisos push: mailto:tu@correo o https://tu-app.vercel.app.",
  OWNER_PASSWORD:
    "Contraseña de respaldo para /login (12+ caracteres). Entra como el primer correo de OWNER_EMAILS.",
  OWNER_EMAILS: "Correos (coma) que siempre son owner. No se degradan desde /equipo.",
  ALLOWED_EMAILS: "Correos (coma) del equipo que pueden entrar. Entran como lector (solo miran) la primera vez, hasta que un owner les asigne rol y marcas en /equipo.",
  GOOGLE_CLIENT_ID: "ID de cliente OAuth (Web) de Google Cloud para \"Continuar con Google\".",
  GOOGLE_CLIENT_SECRET: "Secreto del cliente OAuth de Google para el login.",
  APPLE_CLIENT_ID: "Services ID de Apple para \"Continuar con Apple\" (requiere Apple Developer Program, US$99/año).",
  APPLE_TEAM_ID: "Team ID de Apple Developer.",
  APPLE_KEY_ID: "Key ID de la llave de Sign in with Apple.",
  APPLE_PRIVATE_KEY: "Llave .p8 de Sign in with Apple (una línea, saltos como \\n).",
  SMTP_HOST: "Servidor SMTP para mandar el enlace de acceso por correo.",
  SMTP_PORT: "Puerto SMTP: 587 (STARTTLS, por defecto) o 465 (TLS).",
  SMTP_USER: "Usuario SMTP.",
  SMTP_PASS: "Contraseña SMTP (p. ej. contraseña de aplicación de Gmail).",
  SMTP_FROM: "Remitente del correo de acceso.",
  SESSION_SECRET: "Firma de la cookie de sesión (32+ caracteres). Cambiarla cierra todas las sesiones.",
  CRON_SECRET: "Bearer del cron que corre /api/queue/run (32+ caracteres, distinto de MCP_TOKEN).",
  META_APP_ID: "App de Meta (developers.facebook.com) para Instagram/Facebook.",
  META_APP_SECRET: "Secreto de la app de Meta.",
  TIKTOK_CLIENT_KEY: "App de TikTok for Developers (Content Posting API).",
  TIKTOK_CLIENT_SECRET: "Secreto de la app de TikTok.",
  YOUTUBE_CLIENT_ID: "Credenciales OAuth de Google Cloud (YouTube Data API v3).",
  YOUTUBE_CLIENT_SECRET: "Secreto OAuth de Google Cloud.",
  YOUTUBE_API_KEY: "API key restringida a YouTube Data API v3 (Laboratorio).",
  YOUTUBE_REFRESH_TOKEN:
    "Refresh token OAuth del dueño del canal (youtube.readonly + yt-analytics.readonly).",
  YOUTUBE_PRIVACY_STATUS:
    "private (por defecto), unlisted o public. Privacidad con la que se suben los videos.",
  META_AD_ACCOUNT_ID: "ID de la cuenta de anuncios de Meta para el gasto.",
  GOOGLE_ADS_DEVELOPER_TOKEN: "Token de desarrollador de Google Ads API.",
  GOOGLE_ADS_CLIENT_ID: "OAuth de Google Cloud para Google Ads.",
  GOOGLE_ADS_CLIENT_SECRET: "Secreto OAuth de Google Cloud para Google Ads.",
  GOOGLE_ADS_REFRESH_TOKEN: "Refresh token con acceso a la cuenta 123-456-7890.",
  GOOGLE_ADS_CUSTOMER_ID: "ID de cliente de Google Ads (123-456-7890).",
  GA4_PROPERTY_ID: "ID de la propiedad de Google Analytics 4.",
  GA4_SERVICE_ACCOUNT_JSON:
    "JSON de la cuenta de servicio con acceso a GA4 (o usa OAuth).",
  X_PAID_API_OK:
    "true solo si Gonzalo acepta pagar la API de X (pago por uso desde feb-2026). Por defecto apagado.",
  X_CLIENT_ID: "App de X (Twitter) Developer Portal.",
  X_CLIENT_SECRET: "Secreto de la app de X.",
  LINKEDIN_CLIENT_ID: "App de LinkedIn Developers.",
  LINKEDIN_CLIENT_SECRET: "Secreto de la app de LinkedIn.",
  DATADOG_API_KEY:
    "Opcional. Solo salud del propio sistema (monitoreo de infra), NO métricas sociales.",
  MCP_TOKEN:
    "Token de los agentes (32+ caracteres): solo leen y crean/editan borradores. Protege el MCP remoto /api/mcp y /mcp en modo HTTP local.",
  GEMINI_API_KEY:
    "Opcional. Llave gratis de Google AI Studio para que la IA redacte borradores. Sin llaves se usan plantillas.",
  GEMINI_MODEL: "Opcional. Modelo de Gemini (por defecto gemini-3.1-flash-lite, del nivel gratis).",
  GROQ_API_KEY: "Opcional. Llave gratis de Groq (respaldo si Gemini da 429/5xx). Límite ~8K tokens/min.",
  GROQ_MODEL: "Opcional. Modelo de Groq (por defecto llama-3.3-70b-versatile).",
  OPENROUTER_API_KEY: "Opcional. Llave de OpenRouter; solo se usan modelos que terminan en :free.",
  OPENROUTER_MODEL:
    "Opcional. Modelo :free de OpenRouter (por defecto meta-llama/llama-3.3-70b-instruct:free). Uno sin :free se ignora.",
  AI_TIMEOUT_MS: "Opcional. Tiempo máximo por llamada a un modelo antes de pasar al siguiente (por defecto 20000).",
};
