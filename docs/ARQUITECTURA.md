# Arquitectura de Social Hub

Decisiones técnicas del centro de mando de redes sociales de Gonzalo Acuña,
con sus porqués y sus alternativas descartadas. El objetivo: **$0 mensual,
multi-marca, y que nada se publique sin su aprobación**.

## Vista general

```
Agentes (Claude, Muse, OpenClaw, Hermes, Gemini)
   │  MCP por stdio (local) o HTTP (remoto)
   ▼
Servidor MCP (mcp/, TypeScript, SDK oficial MCP)
   │  HTTP + Authorization: Bearer MCP_TOKEN
   ▼
App Next.js 14 + TypeScript (Vercel Hobby)
   ├─ app/          páginas (compositor, cola, inbox, analítica, YouTube Lab)
   ├─ app/api/      endpoints REST (los que consume el MCP y la UI)
   └─ lib/          tipos, entorno, aprobación, cifrado, cliente de DB
   │  SQL
   ▼
Neon Postgres (plan gratuito)
```

## Decisión 1: Next.js 14 + TypeScript en Vercel Hobby

- **Por qué Next.js:** un solo proyecto sirve la UI y la API REST
  (`app/api/`), así el MCP y el navegador hablan con los mismos endpoints.
  Sin backend separado que mantener.
- **Por qué Vercel Hobby:** gratis, despliegue desde GitHub en un clic,
  HTTPS incluido y variables de entorno en el dashboard. El plan Hobby
  basta para una herramienta personal de un solo usuario.
- **Por qué TypeScript estricto:** los tipos compartidos (`lib/types.ts`)
  son el contrato entre la UI, la API y el MCP. Un `Post` o un
  `SocialAccount` con forma distinta en dos lados es el bug más caro de
  este proyecto; el compilador lo atrapa antes que Gonzalo.

## Decisión 2: Neon Postgres (plan gratuito) en lugar de JSON local

La tentación era guardar todo en archivos JSON en el repo o en disco:
cero configuración, cero base de datos. Se descartó por tres razones:

1. **Vercel es serverless y sin estado.** Cada invocación de una función
   puede correr en una instancia distinta y el sistema de archivos es
   efímero: lo que se escribe en disco en una petición puede no existir
   en la siguiente. Un JSON "guardado" se perdería o se duplicaría entre
   instancias. Los datos de Gonzalo (cuentas, cola, métricas) no pueden
   depender de eso.
2. **Concurrencia.** La UI, el MCP y un posible cron de publicación
   escriben a la vez. Postgres serializa esas escrituras con
   transacciones; un JSON se corrompe con dos escrituras simultáneas.
3. **Consultas reales.** "Dame los borradores de ndg de esta semana" o
   "métricas de PropMatch por plataforma" son consultas SQL de una línea;
   en JSON son filtros manuales que crecen con el volumen.

Neon ofrece Postgres serverless con plan gratuito suficiente para este
uso (marcas, cuentas, posts, métricas diarias de 4 marcas), con
`DATABASE_URL` como única variable. El esquema vive en `db/schema.sql`
y se aplica una vez en el SQL Editor de Neon o con `psql`.

## Decisión 3: tokens OAuth cifrados en reposo (AES-256-GCM)

Los tokens de acceso y refresh de cada red social son llaves de las
cuentas de Gonzalo: si se filtran, alguien podría publicar o leer sus
mensajes. Por eso:

- Se guardan **cifrados** en las columnas `encrypted_access_token` y
  `encrypted_refresh_token` (`db/schema.sql`), nunca en texto plano.
- El cifrado es **AES-256-GCM** con IV aleatorio de 12 bytes por token
  (`lib/crypto.ts`): formato `iv:ciphertext:tag` en hexadecimal. GCM
  autentica el contenido: si alguien altera el texto cifrado, el
  descifrado falla en lugar de devolver basura.
- La clave es `ENCRYPTION_KEY`: 32 bytes en hexadecimal (64 caracteres),
  generada con `openssl rand -hex 32`. Vive **solo** como variable de
  entorno (local en `.env.local`, en producción en Vercel). No está en el
  repo, no está en el código, no se comparte por chat.
- **Si se pierde `ENCRYPTION_KEY`, los tokens guardados no se pueden
  recuperar**: hay que reconectar cada cuenta. Guárdala en un gestor de
  contraseñas. Rotarla exige reconectar las cuentas.
- Los secretos de las apps OAuth (`META_APP_SECRET`, `TIKTOK_CLIENT_SECRET`,
  etc.) también viven solo en variables de entorno. `.env.example` trae
  únicamente nombres y placeholders.

## Decisión 4: puerta de aprobación (approved=true)

El riesgo principal de un centro de mando con agentes es una publicación
o un mensaje que Gonzalo no vio. La defensa tiene dos capas:

1. **Por defecto, borrador.** Todo lo que crean la UI o el MCP nace con
   `approved=false` y `status=draft` (`db/schema.sql`, `lib/types.ts`).
2. **Verificación en el servidor.** `lib/approval.ts` (`assertApproved`)
   exige `approved === true` en el cuerpo de la petición para publicar,
   responder el inbox o programar. Sin él, la API responde 403. La
   verificación está en el servidor, no en el cliente: ningún agente ni
   ninguna UI puede saltársela por accidente.
3. **El MCP refuerza el contrato.** Las herramientas de publicación
   (`publish_post`, `reply_inbox`, `approve_post`) declaran
   `approved: z.literal(true)` en su esquema: el modelo tiene que pasar
   `true` de forma explícita y la descripción de cada herramienta dice
   que ese `true` es el "sí" de Gonzalo, no una decisión del agente.

Aprobar y publicar son dos pasos separados a propósito: aprobar deja el
post listo; publicar lo envía. Así Gonzalo puede aprobar en la mañana y
publicar en la tarde, o aprobar y arrepentirse antes del envío.

## Decisión 5: servidor MCP como paquete aparte (mcp/)

El MCP vive en `mcp/` con su propio `package.json` y `tsconfig.json`
(estricto, `module: nodenext`), excluido del `tsconfig.json` de la raíz.
Razones:

- **El MCP no es parte de la app web.** Es un proceso aparte (stdio o
  HTTP) que consume la misma API REST que la UI. Si mañana se reescribe
  la UI, el MCP no cambia.
- **Dependencias distintas.** La app usa Next.js y React; el MCP usa el
  SDK oficial `@modelcontextprotocol/sdk` y `zod`. Mezclarlas en un solo
  `package.json` inflaría el bundle de Vercel con código que nunca se
  ejecuta allí.
- **Despliegue independiente.** El MCP corre en la máquina de Gonzalo
  (stdio, para Claude Desktop / Claude Code / OpenClaw) o en un servidor
  pequeño (HTTP). No se despliega en Vercel junto a la app.

El MCP autentica sus llamadas con `MCP_TOKEN` (header
`Authorization: Bearer`). Es un token compartido simple, suficiente para
un solo usuario; si el uso crece, el paso siguiente sería OAuth propio
del servidor MCP.

## Decisión 6: Datadog solo para salud del sistema

Datadog (`DATADOG_API_KEY`, opcional) monitorea que la app esté viva:
errores 5xx, latencia, caídas. **No es una fuente de métricas sociales**:
seguidores, alcance e impresiones vienen de las APIs oficiales de cada
plataforma y de Google Ads/GA4, y se guardan en `metric_snapshots`.
Confundir ambas cosas llevaría a reportar "salud del servidor" como si
fuera "rendimiento del contenido". Por eso ninguna herramienta MCP toca
Datadog.

## Decisión 7: una marca por operación

Todo el contenido pertenece a una marca (`brand_id` obligatorio en
posts, analítica, repurposing y YouTube Lab). El compositor, la cola y el
repurposing siempre operan dentro de la marca elegida para que nunca se
cruce contenido entre ndg studio, PropMatch, Finple y la marca personal.
La base de datos lo refuerza con llaves foráneas (`brand_id REFERENCES
brands(id) ON DELETE CASCADE`).

## Lo que esta arquitectura NO resuelve (a propósito)

- **No hay cola de publicación con reintentos automáticos en v1.** Si la
  API de una plataforma falla, el post queda en `failed` con el error
  guardado y Gonzalo lo reintenta. Un worker con reintentos es trabajo
  futuro, no de esta versión.
- **No hay subida de medios desde el MCP.** Los `media_ids` de
  `create_post` suponen medios ya subidos desde la UI. Subir archivos
  por MCP es posible después, pero no en v1.
- **No hay multi-usuario.** Es una herramienta personal: un usuario
  (Gonzalo), un `MCP_TOKEN`, sin roles ni permisos por persona.
