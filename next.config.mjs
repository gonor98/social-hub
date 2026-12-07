// Cabeceras de seguridad para TODAS las rutas: nadie puede meter la app en un
// marco (clickjacking), el navegador no adivina tipos de archivo y no se manda
// el origen en el Referer. No es una CSP completa de scripts (a propósito).
export const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // La app no necesita base de datos en tiempo de build: las rutas API
  // devuelven 503 claro cuando DATABASE_URL no está configurada.
  experimental: {
    serverComponentsExternalPackages: ["@neondatabase/serverless", "web-push"],
    // El servidor MCP (mcp/src, ESM de Node) importa sus módulos como
    // "./archivo.js" aunque el fuente sea .ts. /api/mcp lo reutiliza tal cual.
    extensionAlias: {
      ".js": [".ts", ".tsx", ".js"],
    },
  },
  async headers() {
    return [
      { source: "/(.*)", headers: SECURITY_HEADERS },
      {
        // El service worker siempre se revisa en la red (actualizaciones al momento).
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Content-Type", value: "application/manifest+json" }],
      },
    ];
  },
};

export default nextConfig;
