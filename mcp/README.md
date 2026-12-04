# Servidor MCP de Social Hub

Servidor MCP (`social-hub-mcp`) que expone el centro de mando de redes sociales
de Gonzalo Acuña a Claude, Codex, Gemini, Hermes y OpenClaw.

**Lo normal es no correr este paquete:** la app ya sirve el mismo servidor en
`https://<app>/api/mcp` (ver `../docs/CONEXION-MCP.md`). Este paquete queda
para el modo local (stdio o HTTP en tu máquina).

## Estructura

| Archivo | Qué hace |
|---|---|
| `src/register.ts` | `registerAllTools(server, client)` y la lista `TOOL_REGISTRARS` |
| `src/web.ts` | `handleMcpWebRequest`: puerta remota sin sesión para `app/api/mcp/route.ts` |
| `src/client.ts` | `HubClient`, `createHubClient()` y `jsonResult()` |
| `src/auth.ts` | `bearerMatches()` en tiempo constante |
| `src/index.ts` | Solo el arranque local (stdio por defecto, HTTP con `MCP_TRANSPORT=http`) |
| `src/tools/*.ts` | Herramientas: `registerXTools(server, client)` |

Para agregar herramientas: crea `src/tools/<tema>.ts` con
`export function registerXTools(server: McpServer, client: HubClient)`,
importa `HubClient` y `jsonResult` de `"../client.js"` (no de `"../index.js"`)
y suma la función a `TOOL_REGISTRARS` en `src/register.ts`. Queda disponible
en `/api/mcp` y en el modo local.

El servidor **no habla con las redes sociales**: llama por HTTP a la API REST
de la app Next.js (variable `SOCIAL_HUB_URL`) con el header
`Authorization: Bearer MCP_TOKEN`. Toda la lógica de publicación, cifrado de
tokens y aprobación vive en la app; el MCP es solo la puerta de entrada para
los agentes.

## Regla de oro

**El MCP solo lee y crea/edita borradores.** No existe ninguna herramienta
para aprobar, programar, publicar ni enviar respuestas: eso lo hace Gonzalo
en la web, con su sesión (`/login`). Si un agente intentara llamar esas rutas
con `MCP_TOKEN`, la app responde 403 aunque mande `approved=true`
(`middleware.ts`, `lib/approval.ts`). Si un agente edita un post ya aprobado,
el post pierde la aprobación y vuelve a borrador.

## Herramientas (12)

| Herramienta | Qué hace | ¿Envía algo? |
|---|---|---|
| `list_brands` | Lista las 4 marcas (ndg studio, PropMatch, Finple, marca personal) | No |
| `list_accounts` | Cuentas conectadas (de una marca o de todas) y su estado | No |
| `create_post` | Crea un borrador; la fecha que pase queda como sugerencia | No |
| `list_posts` | Lista posts de una marca, opcionalmente por estado | No |
| `update_post` | Edita un borrador (si estaba aprobado, pierde la aprobación) | No |
| `get_analytics` | Métricas guardadas por marca | No |
| `get_learnings` | Notas de aprendizaje guardadas de una marca | No |
| `youtube_search` | Busca videos top de un tema (gasta cuota de YouTube) | No |
| `youtube_analyze` | Analiza un video (métricas, título, guion adaptado) | No |
| `list_inbox` | Conversaciones del inbox de una cuenta | No |
| `draft_inbox_reply` | Deja un borrador de respuesta en un hilo; Gonzalo lo envía desde la web | No |
| `create_repurpose_job` | Genera piezas derivadas de un video/post (borradores) | No |

Se quitaron `approve_post`, `publish_post` y `reply_inbox` (revisión del
3-dic-2026): un `approved: true` puesto por un agente no es la aprobación de
una persona.

### Multimarca e IA (4-dic-2026)

Viven en archivos aparte (`src/tools/brand-profile.ts`, `planning.ts`,
`ai-inbox.ts`, `reports.ts`). Todo lo que crean es borrador (`status draft`,
`approved=false`, `ai_generated=true`); ninguna aprueba, programa ni publica.

| Herramienta | Qué hace | ¿Envía algo? |
|---|---|---|
| `get_brand_profile` | Voz, público, pilares, palabras prohibidas, datos obligatorios, horarios y frecuencia por red | No |
| `update_brand_profile_draft` | Propone cambios al perfil; Gonzalo los aplica o descarta en /marcas | No |
| `check_guardrails` | Revisa un texto o post contra los candados de la marca (puntaje 0-10 y problemas) | No |
| `get_calendar` | Posts de todas las marcas entre dos fechas, con huecos sugeridos | No |
| `suggest_best_times` | Mejores días y horas por red (datos propios o valores por defecto) | No |
| `generate_week_drafts` | Autopiloto: borradores de N días con fecha propuesta a la mejor hora | No |
| `list_autopilot_runs` | Bitácora del autopiloto y proveedores de IA configurados (sin llaves) | No |
| `suggest_recycles` | Posts viejos que funcionaron y se pueden reciclar | No |
| `create_recycle_draft` | Versión nueva (borrador) de un post viejo | No |
| `triage_inbox_drafts` | Clasifica hilos del inbox y deja borradores de respuesta | No |
| `get_weekly_report` | Reporte semanal o mensual por marca (json o markdown) | No |

## Arranque local (stdio, recomendado)

```bash
cd mcp
npm install
npm run build
SOCIAL_HUB_URL=http://localhost:3000 MCP_TOKEN=<tu-token> npm start
```

Con la app corriendo en otra terminal (`npm run dev` en la raíz), el servidor
MCP responde por stdio. Es el modo que usan Claude Desktop, Claude Code,
OpenClaw y Hermes en local.

## Arranque remoto (HTTP)

```bash
cd mcp
MCP_TRANSPORT=http MCP_PORT=3001 SOCIAL_HUB_URL=https://social-hub.vercel.app MCP_TOKEN=<tu-token> npm start
```

Levanta `POST /mcp` (protocolo MCP Streamable HTTP) en `127.0.0.1:3001`.
Es el modo para clientes que no pueden ejecutar un proceso local (p. ej.
Gemini en la nube o un agente remoto). El endpoint exige
`Authorization: Bearer <MCP_TOKEN>` (32+ caracteres; sin él no arranca) y por
defecto solo escucha en la propia máquina; para exponerlo usa
`MCP_HOST=0.0.0.0` detrás de HTTPS.

> En producción, sirve el endpoint detrás de HTTPS (Vercel, un VPS o un
> túnel) y rota el `MCP_TOKEN` si se filtra. Nunca expongas el servidor MCP
> en HTTP plano por internet.

## Variables de entorno

| Variable | Obligatoria | Valor por defecto | Descripción |
|---|---|---|---|
| `SOCIAL_HUB_URL` | No | `http://localhost:3000` | URL base de la app Next.js |
| `MCP_TOKEN` | Sí | — | Token de agente (32+ caracteres), el mismo que en la app. Protege también `/mcp` en modo HTTP |
| `MCP_TRANSPORT` | No | `stdio` | `stdio` o `http` |
| `MCP_PORT` | No | `3001` | Puerto del modo HTTP |
| `MCP_HOST` | No | `127.0.0.1` | Interfaz del modo HTTP |

## Smoke test

Comprueba que el servidor arranca y lista sus herramientas sin necesidad de
que la app esté corriendo (el listado no llama a la API):

```bash
cd mcp
npm run build
node /tmp/smoke-mcp.mjs
```

Salida esperada: `initialize OK` y `Herramientas listadas: 12` con los nombres
de la tabla de arriba. El script de smoke test vive en `/tmp/smoke-mcp.mjs`
(es efímero; si se borra, vuelve a crearlo: envía `initialize` y `tools/list`
por stdio y cuenta las herramientas).

## Desarrollo

```bash
npm run build   # compila TypeScript (strict) a dist/
npm start       # node dist/index.js
```

El paquete tiene su propio `package.json` y `tsconfig.json`. La app importa
`src/web.ts`, `src/client.ts` y `src/register.ts` desde `app/api/mcp/route.ts`
(el `package.json` de la raíz trae las mismas versiones de
`@modelcontextprotocol/sdk` y `zod`, y `next.config.mjs` resuelve los
imports `.js` a `.ts`). Mantén las versiones iguales en los dos
`package.json`.

## Suposiciones sobre la API de la app

Las herramientas llaman a los endpoints documentados en `docs/CONEXION-MCP.md`.
Dos detalles son suposiciones que la app debe confirmar:

- `GET /api/posts?brand_id=&status=` no estaba en el contrato inicial de
  endpoints; `list_posts` lo usa para listar la cola. Si la app no lo expone,
  la herramienta devuelve el error HTTP de la app.
- `GET /api/analytics` y `GET /api/learnings` aceptan filtros opcionales
  (`from`, `to`, `platform`); si la app los ignora, simplemente devuelve
  todo el rango disponible.

## Límites

Ver `../docs/LIMITES.md`: revisión de app de Meta, aprobación de TikTok
Content Posting API, cuota de YouTube Data API (10,000 u/día), tier gratuito
de X, revisión de LinkedIn, historias de Instagram manuales en v1 y que el
MCP no crea cuentas ni pasa verificaciones por Gonzalo.
