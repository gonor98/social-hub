# Setup de Social Hub

Paso a paso para dejar Social Hub corriendo en local y desplegado en Vercel.
Tiempo estimado: 30–45 minutos sin contar las apps OAuth (esas van en
`docs/OAUTH-APPS.md` y pueden tardar días en aprobarse).

## Requisitos

- Node.js 20 o superior (`node -v` para comprobarlo).
- Git.
- Cuenta en [Neon](https://neon.tech) (plan gratuito) para la base de datos.
- Cuenta en [Vercel](https://vercel.com) (plan Hobby, gratuito) para el despliegue.
- Una terminal. Todo lo demás se hace en el navegador.

## 1. Clonar e instalar

```bash
git clone <repo> social-hub
cd social-hub
npm install
```

## 2. Crear la base de datos en Neon

1. Entra a [Neon](https://neon.tech) y crea un proyecto (nombre sugerido:
   `social-hub`).
2. En el dashboard del proyecto, copia la **connection string** de Postgres
   (empieza por `postgresql://...`). Es el valor de `DATABASE_URL`.
3. Abre el **SQL Editor** de Neon, pega todo el contenido de `db/schema.sql`
   y ejecútalo. Esto crea las tablas (`brands`, `social_accounts`, `posts`,
   `inbox_threads`, `metric_snapshots`, `learning_notes`,
   `youtube_analyses`, `repurpose_jobs`) y las 4 marcas iniciales:
   ndg studio, PropMatch, Finple y Gonzalo Acuña.

   Alternativa con `psql` (si lo tienes instalado):

   ```bash
   psql "$DATABASE_URL" -f db/schema.sql
   ```

4. Verifica que las marcas existen: en el SQL Editor ejecuta
   `SELECT id, name, slug FROM brands;` — deben aparecer 4 filas.

## 3. Generar ENCRYPTION_KEY

La clave cifra los tokens OAuth guardados (AES-256-GCM, ver
`docs/ARQUITECTURA.md`). Genera 32 bytes en hexadecimal:

```bash
openssl rand -hex 32
```

Copia el resultado (64 caracteres hexadecimales). **Guárdala en un gestor
de contraseñas**: si se pierde, los tokens guardados no se pueden
recuperar y habrá que reconectar cada cuenta.

## 4. Variables de entorno

```bash
cp .env.example .env.local
```

Edita `.env.local` y rellena como mínimo:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | La connection string de Neon (paso 2) |
| `ENCRYPTION_KEY` | El hex de 64 caracteres (paso 3) |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` en local |
| `MCP_TOKEN` | Un token largo y aleatorio, p. ej. `openssl rand -hex 32` (el MCP lo usará para autenticarse con la app) |

El resto de variables (Meta, TikTok, YouTube, X, LinkedIn, Google Ads,
GA4, Datadog) se rellenan cuando se cree cada app OAuth; la app arranca
sin ellas, pero esas plataformas no se podrán conectar hasta entonces.
Ver `docs/OAUTH-APPS.md`.

> Nunca subas `.env.local` al repo: está en `.gitignore`. `.env.example`
> trae solo nombres y placeholders, nunca valores reales.

## 5. Correr en local

```bash
npm run dev
```

Abre http://localhost:3000. Deberías ver el panel de Social Hub con las
4 marcas. Si la página falla, revisa la terminal: los errores más comunes
son `DATABASE_URL` mal copiada o `ENCRYPTION_KEY` ausente o con longitud
incorrecta.

Comandos útiles:

```bash
npm run build      # compila la app (lo mismo que hace Vercel)
npm run typecheck  # tsc --noEmit
npm start          # sirve la build de producción en local
```

## 6. Servidor MCP en local

En otra terminal:

```bash
cd mcp
npm install
npm run build
SOCIAL_HUB_URL=http://localhost:3000 MCP_TOKEN=<el-mismo-de-.env.local> npm start
```

El servidor queda listo por stdio. Para conectarlo a Claude, Muse,
OpenClaw, Hermes o Gemini, sigue `docs/CONEXION-MCP.md`. Desde la raíz
también puedes arrancarlo con `npm run mcp`.

## 7. Despliegue en Vercel Hobby

1. Sube el repo a GitHub (si aún no está).
2. En [Vercel](https://vercel.com), **Add New → Project** e importa el
   repositorio. Framework: Next.js (se detecta solo). No cambies el
   directorio raíz: es la raíz del repo (el MCP no se despliega en Vercel).
3. En **Environment Variables**, añade las mismas variables de `.env.local`,
   con estos cambios:
   - `NEXT_PUBLIC_APP_URL`: la URL que te asigne Vercel
     (p. ej. `https://social-hub.vercel.app`).
   - `DATABASE_URL` y `ENCRYPTION_KEY`: los mismos valores de local.
   - `MCP_TOKEN`: el mismo token (el servidor MCP remoto lo usará).
4. **Deploy.** Vercel corre `npm run build` y publica la app.
5. Comprueba la app en su URL y que las 4 marcas aparecen.

### Servidor MCP remoto (opcional)

El MCP no corre en Vercel: si lo quieres accesible desde fuera de tu
máquina (p. ej. para Gemini en la nube), levántalo en un servidor o VPS
con:

```bash
cd mcp
npm install && npm run build
MCP_TRANSPORT=http MCP_PORT=3001 \
  SOCIAL_HUB_URL=https://social-hub.vercel.app \
  MCP_TOKEN=<el-mismo-token> npm start
```

El endpoint queda en `http://<tu-servidor>:3001/mcp`. Sírvelo detrás de
HTTPS (proxy inverso o túnel) y no expongas el puerto en HTTP plano.
Ver `mcp/README.md`.

## 8. Checklist final

- [ ] `npm run dev` abre el panel con las 4 marcas.
- [ ] `SELECT * FROM brands;` devuelve 4 filas en Neon.
- [ ] `npm run build` pasa sin errores (app y `mcp/`).
- [ ] El MCP lista 14 herramientas (`node /tmp/smoke-mcp.mjs`, ver `mcp/README.md`).
- [ ] Al menos una cuenta conectada por OAuth (ver `docs/OAUTH-APPS.md`).
- [ ] Un borrador creado desde la UI o desde el MCP aparece en la cola.

## Problemas comunes

| Síntoma | Causa probable | Arreglo |
|---|---|---|
| `ENCRYPTION_KEY debe ser 32 bytes` | Clave con longitud incorrecta | `openssl rand -hex 32` y pégala completa (64 caracteres) |
| La app no conecta a la DB | `DATABASE_URL` con `?sslmode=` faltante o mal copiada | Copia la connection string tal cual la da Neon |
| El MCP responde "No se pudo contactar la app" | La app no está corriendo o `SOCIAL_HUB_URL` apunta a otro puerto | Arranca `npm run dev` y revisa la URL |
| El MCP recibe 401/403 de la app | `MCP_TOKEN` distinto entre el MCP y la app | Usa el mismo valor en ambos lados |
| `npm run build` falla en `mcp/` | Dependencias sin instalar o TypeScript desactualizado | `cd mcp && npm install && npm run build` |
