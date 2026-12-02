/** @type {import('next').NextConfig} */
const nextConfig = {
  // La app no necesita base de datos en tiempo de build: las rutas API
  // devuelven 503 claro cuando DATABASE_URL no está configurada.
  experimental: {
    serverComponentsExternalPackages: ["@neondatabase/serverless"],
  },
};

export default nextConfig;
