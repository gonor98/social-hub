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

## Decisión 4: puerta de aprobación (revisada el 3-dic-2026)

El riesgo principal de un centro de mando con agentes es una publicación
o un mensaje que Gonzalo no vio. La defensa tiene cuatro capas:

1. **Nadie entra sin credencial.** `middleware.ts` cierra toda la app:
   sesión de Gonzalo (`/login`, cookie firmada), `MCP_TOKEN` para agentes o
   `CRON_SECRET` para el cron (`lib/auth.ts`).
2. **Por defecto, borrador.** Todo lo que crean los agentes nace con
   `approved=false` y `status=draft` (`db/schema.sql`, `lib/types.ts`).
3. **La aprobación es de una persona.** Solo la sesión de Gonzalo aprueba,
   programa, publica o responde (`lib/approval.ts`). Un `approved=true`
   puesto por un agente en el cuerpo da 403. Cada aprobación queda en
   `posts.approved_by='owner'` con fecha, y la cola solo publica eso.
   Editar un post aprobado le quita la aprobación.
4. **El MCP no tiene herramientas de envío.** Solo lee y deja borradores
   (posts y respuestas del inbox).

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

## Decisión 8: multimarca e IA gratis que solo deja borradores (4-dic-2026)

**Perfil por marca.** `brand_profiles` guarda voz, público, pilares,
palabras prohibidas, datos obligatorios, hashtags base, emojis sí/no,
horario, zona horaria, ventanas de publicación y frecuencia objetivo por
red. Solo la sesión de Gonzalo lo guarda (`PUT /api/brands/[id]/profile`);
un agente propone cambios en `brand_profile_proposals` y Gonzalo los aplica
o descarta en `/marcas`.

**Candados.** `checkGuardrails(perfil, post)` (`lib/guardrails.ts`, función
pura) da un puntaje 0-10 (10 − 4 por grave − 1 por aviso) y la lista de
problemas: palabra prohibida, falta dato obligatorio, teléfono distinto,
largo por red, hashtags de más, marcadores de plantilla y aviso de IA
(graves); enlace no clicable en Instagram/TikTok, hashtags sobre lo
recomendado y emojis no permitidos (avisos). Corre al crear y editar un
post y se guarda en `posts.guardrail_score/guardrail_issues`. El freno está
en el servidor: `POST /api/posts` y `PATCH /api/posts/[id]` responden 422 si
el post quedaría aprobado o programado con un problema grave. Se agregó
solo la llamada mínima (`lib/post-extras.ts`); `lib/approval.ts` no cambió.

**IA gratis con respaldo.** `lib/ai/providers.ts` prueba, en orden, Gemini
(`GEMINI_MODEL`, por defecto Flash-Lite del nivel gratis), Groq
(`llama-3.3-70b-versatile`, se salta si el pedido no cabe en ~8K
tokens/min) y OpenRouter (solo modelos `:free`; otro modelo se ignora).
Llamadas con `fetch` del lado del servidor, con timeout (`AI_TIMEOUT_MS`);
un 429, 5xx, timeout o respuesta vacía pasa al siguiente. La llave de Gemini
va en el header `x-goog-api-key`, nunca en la URL, y los errores pasan por
`redact()`. Sin llaves (o si todos fallan) se usan plantillas deterministas
(`lib/ai/templates.ts`) que dejan marcadores `[Agrega …]`: los candados los
marcan como graves para que nadie apruebe una plantilla sin completarla.

**El código decide, el modelo redacta.** Qué red, qué día, a qué hora y con
qué pilar lo decide `lib/autopilot.ts` (puro): frecuencia objetivo
prorrateada, días con mejor puntaje separados entre sí, sin repetir días
que ya tienen post, fechas especiales de México con más peso y pilares en
rotación. El modelo solo escribe el texto de cada pieza, que luego pasa por
`finalizeVariant` (CTA, datos obligatorios, aviso de IA, hashtags y largo de
la red). Así un modelo gratis y chico no puede mover fechas ni aprobar nada.

**Solo borradores.** Autopiloto, reciclaje y bandeja escriben con
`status='draft'`, `approved=false`, `approved_by=NULL`, `ai_generated=true`
y `ai_provider/ai_model`. La fecha va en `scheduled_at` como fecha
PROPUESTA: el publicador solo toma `status='scheduled'` aprobados por
`owner`. Cualquier post que crea un agente por `POST /api/posts` queda
`ai_generated=true` aunque no lo diga. La bandeja deja `draft_reply` con
`draft_reply_ai=true` y no pisa un borrador escrito por una persona. Cada
corrida del autopiloto queda en `autopilot_runs` con los intentos por
proveedor (sin llaves).

**Mejores horas.** `computeBestTimes` mezcla las observaciones propias con
valores por defecto (Sprout Social / Hootsuite / Later 2024-25, en hora de
México) con un suavizado bayesiano (K=3); con 20 o más publicaciones
medidas manda lo propio. Limitación honesta: `metric_snapshots` guarda
ventanas móviles por red y día, no métricas por post, así que el
desempeño de un post se estima con la foto de su día (o el siguiente)
entre la mediana de la red. Los reportes toman la última foto del periodo
y la comparan con la última antes de empezar; no suman días.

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
