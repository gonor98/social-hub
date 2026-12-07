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

## 4b. Acceso: quién entra y cómo

Social Hub no tiene registro abierto: solo entran los correos de dos listas
en variables de entorno. Nadie (ni un agente) crea cuentas ni escribe
contraseñas por otra persona.

| Variable | Valor |
|---|---|
| `SESSION_SECRET` | `openssl rand -hex 32` (firma la cookie de sesión; cambiarla cierra todas las sesiones) |
| `OWNER_EMAILS` | Correos de Gonzalo y Nat, separados por coma. Siempre entran como **owner** |
| `ALLOWED_EMAILS` | El resto del equipo, separados por coma. Entran como **lector** (solo miran) la primera vez; un owner les asigna rol y marcas en `/equipo` |
| `OWNER_PASSWORD` | Opcional: contraseña de respaldo (12+ caracteres) por si Google o el correo fallan |

Roles (se cambian en **/equipo**, solo owners):

- **owner**: todo, incluido /equipo. Ve todas las marcas.
- **aprobador**: aprueba, programa, publica, responde el inbox y conecta cuentas.
- **editor**: crea y edita borradores (posts, medios, borradores de respuesta).
- **lector**: solo mira.

A cada persona que no sea owner se le pueden limitar las marcas (ninguna
marcada = todas). Quien no tiene una marca no ve ni toca sus posts, cuentas,
cola ni inbox. La cola solo publica lo aprobado por un owner o aprobador
que hoy siga activo, en la lista y con acceso a esa marca.

### Entrar con Google (gratis, recomendado)

1. Entra a [Google Cloud Console](https://console.cloud.google.com/) con
   la cuenta de Gonzalo y elige (o crea) el proyecto de Social Hub. Puede
   ser el mismo de YouTube.
2. **APIs y servicios → Pantalla de consentimiento de OAuth** (en la consola
   nueva: **Google Auth Platform → Branding / Audiencia**):
   - Tipo de usuario: **Externo**. Nombre de la app: `Social Hub`. Correo de
     asistencia y de contacto: el de Gonzalo.
   - Alcances: solo `openid`, `email` y `profile` (no hace falta verificar la
     app por esos alcances).
   - Mientras esté en modo **Prueba**, agrega como usuarios de prueba los
     mismos correos de `OWNER_EMAILS` y `ALLOWED_EMAILS` (o publícala: con
     esos tres alcances no pide revisión).
3. **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de
   OAuth** (en la consola nueva: **Google Auth Platform → Clientes → Crear
   cliente**):
   - Tipo de aplicación: **Aplicación web**. Nombre: `Social Hub login`.
   - **Orígenes autorizados de JavaScript**:
     - `https://social-hub.vercel.app` (tu `NEXT_PUBLIC_APP_URL` de producción)
     - `http://localhost:3000` (local)
   - **URI de redireccionamiento autorizados** (exactos, sin `/` al final):
     - `https://social-hub.vercel.app/api/auth/google/callback`
     - `http://localhost:3000/api/auth/google/callback`
   - Si usas un dominio propio, agrega también
     `https://<tu-dominio>/api/auth/google/callback`.
4. Copia el **ID de cliente** a `GOOGLE_CLIENT_ID` y el **secreto** a
   `GOOGLE_CLIENT_SECRET` (en `.env.local` y en Vercel). El secreto solo vive
   en variables de entorno.
5. `NEXT_PUBLIC_APP_URL` debe ser exactamente el origen registrado
   (`http://localhost:3000` en local, la URL de Vercel en producción): con
   ella se arma la URL de regreso.

Cómo funciona: Authorization Code + PKCE (S256) con `state` y `nonce` en una
cookie httpOnly firmada; el `id_token` se verifica con las llaves públicas
de Google (firma, emisor, audiencia, vigencia, nonce) y se exige
`email_verified`. Después, el correo tiene que estar en la lista.

### Entrar con enlace por correo (gratis)

Sirve para quien no usa Google. La persona escribe su correo en /login y le
llega un enlace de un solo uso que vence en 15 minutos (en la base solo se
guarda su hash). La respuesta es la misma esté o no el correo en la lista.

- Con Gmail: activa la verificación en 2 pasos en la cuenta que manda,
  crea una **contraseña de aplicación** (Cuenta de Google → Seguridad →
  Contraseñas de aplicaciones) y usa `SMTP_HOST=smtp.gmail.com`,
  `SMTP_PORT=587`, `SMTP_USER=<esa cuenta>`, `SMTP_PASS=<la contraseña de
  aplicación>`, `SMTP_FROM="Social Hub <esa cuenta>"`. Gratis (Gmail
  permite ~500 correos al día).
- Sin SMTP, en local (`npm run dev`) el enlace se imprime solo en la
  consola del servidor. En producción, sin SMTP, el enlace por correo no
  aparece en /login.

### Entrar con Apple (opcional, de pago)

> **Ojo:** Sign in with Apple exige el **Apple Developer Program
> (US$99 al año)**. Eso rompe la regla de "todo gratis": **lo decide
> Gonzalo**. Si no se configura, el botón de Apple simplemente no aparece.

Si Gonzalo lo aprueba: en developer.apple.com crea un **App ID** con *Sign in
with Apple*, un **Services ID** (será `APPLE_CLIENT_ID`) con el dominio de la
app y la URL de regreso `https://<tu-dominio>/api/auth/apple/callback`, y una
**Key** con *Sign in with Apple* (descarga el `.p8`: va en
`APPLE_PRIVATE_KEY` en una línea, con `\n` en los saltos; su Key ID en
`APPLE_KEY_ID`; tu Team ID en `APPLE_TEAM_ID`). Apple no acepta `localhost`:
pruébalo en la URL de Vercel. Si alguien usa "Ocultar mi correo", Apple
manda un correo `@privaterelay.appleid.com` que no estará en la lista: debe
compartir su correo real.

### Primer acceso

1. Pon tu correo en `OWNER_EMAILS` y define `SESSION_SECRET`.
2. Corre `npm run db:migrate` (crea `users` y `login_tokens`).
3. Abre `/login` → **Continuar con Google** (o pide el enlace por correo).
4. Entra a **/equipo** para dar roles y marcas a quien vaya entrando.

> Los agentes (MCP_TOKEN) nunca inician sesión: las rutas de /api/auth
> les responden 403. Siguen pudiendo leer y crear/editar borradores.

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

## 6. Servidor MCP

El MCP ya corre dentro de la app: con `npm run dev` queda en
`http://localhost:3000/api/mcp` (y en Vercel, en `https://<tu-app>/api/mcp`).
Exige `Authorization: Bearer <MCP_TOKEN>`. Para conectar Claude Code,
Claude.ai, Codex, Gemini CLI, Hermes u OpenClaw, sigue
`docs/CONEXION-MCP.md`.

Modo local por stdio (opcional, mismo código):

```bash
cd mcp
npm install
npm run build
SOCIAL_HUB_URL=http://localhost:3000 MCP_TOKEN=<el-mismo-de-.env.local> npm start
```

## 7. Despliegue en Vercel Hobby

1. Sube el repo a GitHub (si aún no está).
2. En [Vercel](https://vercel.com), **Add New → Project** e importa el
   repositorio. Framework: Next.js (se detecta solo). No cambies el
   directorio raíz: es la raíz del repo (el MCP remoto va dentro de la app,
   en `/api/mcp`).
3. En **Environment Variables**, añade las mismas variables de `.env.local`,
   con estos cambios:
   - `NEXT_PUBLIC_APP_URL`: la URL que te asigne Vercel
     (p. ej. `https://social-hub.vercel.app`).
   - `DATABASE_URL` y `ENCRYPTION_KEY`: los mismos valores de local.
   - `MCP_TOKEN`: el token de los agentes (protege `/api/mcp`).
   - `SESSION_SECRET`, `OWNER_EMAILS`, `ALLOWED_EMAILS`, `GOOGLE_CLIENT_ID`,
     `GOOGLE_CLIENT_SECRET` y, si usas enlace por correo, `SMTP_*` (paso 4b).
   - Antes de desplegar esta versión corre `npm run db:migrate` contra la
     base de producción: crea `users` y `login_tokens`. Las sesiones viejas
     dejan de valer y todos vuelven a entrar una vez.
4. **Deploy.** Vercel corre `npm run build` y publica la app.
5. Comprueba la app en su URL y que las 4 marcas aparecen.
6. Abre **Configuración** (`/configuracion`): te dice qué variable falta,
   si el esquema está aplicado y te da cada URL de callback para copiar en
   la consola de cada red. Nunca muestra valores secretos.

### Servidor MCP remoto

Ya está incluido: `https://<tu-app>/api/mcp` (Streamable HTTP sin sesión,
funciona en Vercel Hobby). No hace falta un servidor aparte. Si aun así
quieres correr el MCP en otra máquina, el paquete `mcp/` tiene modo HTTP
(`MCP_TRANSPORT=http`, ver `mcp/README.md`); sírvelo siempre detrás de
HTTPS.

## 8. Checklist final

- [ ] `npm run dev` abre el panel con las 4 marcas.
- [ ] Entras con Google (o con enlace por correo) y ves tu nombre y "Dueño" arriba.
- [ ] Un correo fuera de `OWNER_EMAILS`/`ALLOWED_EMAILS` no entra.
- [ ] `SELECT * FROM brands;` devuelve 4 filas en Neon.
- [ ] `npm run build` pasa sin errores (app y `mcp/`).
- [ ] `/configuracion` muestra lo básico en "Lista".
- [ ] El MCP remoto lista 12 herramientas (prueba con `curl` en `docs/CONEXION-MCP.md`).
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
| Google dice `redirect_uri_mismatch` | La URI registrada no es idéntica a `NEXT_PUBLIC_APP_URL` + `/api/auth/google/callback` | Copia la URI exacta (http vs https, sin `/` final) en el cliente OAuth |
| /login dice "Ese correo no tiene acceso" | El correo no está en `OWNER_EMAILS` ni `ALLOWED_EMAILS` | Agrégalo (coma) y vuelve a desplegar |
| /login no muestra el botón de Google | Falta `GOOGLE_CLIENT_ID`/`SECRET` o las listas de correos están vacías | Revisa el paso 4b |
| No llega el enlace por correo | SMTP mal configurado (se registra solo el código de error en el log) | Revisa `SMTP_*`; con Gmail usa contraseña de aplicación |
| `/equipo` dice "¿Ya corriste npm run db:migrate?" | Faltan las tablas `users`/`login_tokens` | `npm run db:migrate` |
