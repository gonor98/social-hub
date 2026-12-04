// Correo del enlace para entrar (SMTP con nodemailer). Lo dispara la misma
// persona que quiere entrar, desde /login: no es un envío de un agente ni
// un mensaje a clientes. SMTP gratis: Gmail con contraseña de aplicación,
// Brevo, Zoho, etc. (ver docs/SETUP.md).
//
// Sin SMTP:
//   - en desarrollo (NODE_ENV !== "production") el enlace se imprime SOLO en
//     la consola del servidor;
//   - en producción el acceso por correo queda apagado (nunca se imprime).
// Las credenciales SMTP nunca se imprimen ni se registran.

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export function smtpConfigured(): boolean {
  return Boolean(env("SMTP_HOST") && env("SMTP_FROM"));
}

/** true si se puede entrar por correo (SMTP listo, o desarrollo con enlace en consola). */
export function emailLoginAvailable(): boolean {
  return smtpConfigured() || process.env.NODE_ENV !== "production";
}

export type SendLoginLink = (to: string, link: string) => Promise<void>;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function loginEmailContent(link: string): { subject: string; text: string; html: string } {
  const subject = "Tu enlace para entrar a Social Hub";
  const text = [
    "Hola:",
    "",
    "Usa este enlace para entrar a Social Hub:",
    link,
    "",
    "Vence en 15 minutos y sirve una sola vez.",
    "Si tú no lo pediste, ignora este correo: nadie entra sin abrirlo.",
  ].join("\n");
  const safe = escapeHtml(link);
  const html = `<!doctype html><html lang="es-MX"><body style="margin:0;background:#f4f1ea;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#0d0f0e">
<div style="max-width:480px;margin:0 auto;padding:32px 20px">
<p style="font-size:18px;font-weight:700;margin:0 0 16px">Social Hub</p>
<p style="margin:0 0 20px">Toca el botón para entrar. El enlace vence en 15 minutos y sirve una sola vez.</p>
<p style="margin:0 0 24px"><a href="${safe}" style="display:inline-block;background:#0d0f0e;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">Entrar a Social Hub</a></p>
<p style="font-size:13px;color:#57534e;margin:0 0 8px">Si el botón no abre, copia esta dirección en tu navegador:</p>
<p style="font-size:13px;word-break:break-all;margin:0 0 24px"><a href="${safe}" style="color:#9b5b2f">${safe}</a></p>
<p style="font-size:13px;color:#57534e;margin:0">Si tú no lo pediste, ignora este correo: nadie entra sin abrirlo.</p>
</div></body></html>`;
  return { subject, text, html };
}

/** Envía el enlace por SMTP. Lanza si falla (sin datos sensibles en el mensaje). */
export const sendLoginLinkSmtp: SendLoginLink = async (to, link) => {
  const nodemailer = await import("nodemailer");
  const port = Number(env("SMTP_PORT") ?? "587");
  const user = env("SMTP_USER");
  const pass = process.env.SMTP_PASS;
  const transport = nodemailer.createTransport({
    host: env("SMTP_HOST"),
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  const content = loginEmailContent(link);
  await transport.sendMail({ from: env("SMTP_FROM"), to, ...content });
};

/** En desarrollo sin SMTP: el enlace sale solo en la consola del servidor. */
export const printLoginLinkDev: SendLoginLink = async (to, link) => {
  console.info(
    `\n[social-hub] Enlace para entrar (${to}) — solo desarrollo, sin SMTP:\n${link}\n`
  );
};

/** El envío que toca según la configuración, o null si el correo está apagado. */
export function defaultLoginLinkSender(): SendLoginLink | null {
  if (smtpConfigured()) return sendLoginLinkSmtp;
  if (process.env.NODE_ENV !== "production") return printLoginLinkDev;
  return null;
}
