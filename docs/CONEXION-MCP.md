# Conexión MCP: Social Hub en tus agentes

Social Hub trae su servidor MCP **dentro de la app**: no hay que correr nada
en tu computadora. Cualquier agente que hable MCP por HTTP se conecta a:

```
https://<tu-app>/api/mcp        (p. ej. https://social-hub.vercel.app/api/mcp)
Authorization: Bearer <MCP_TOKEN>
```

Las herramientas son las mismas 12 de siempre (`mcp/src/register.ts`). El
agente **solo lee y crea/edita borradores**: no hay herramientas para aprobar,
programar, publicar, responder, conectar cuentas ni crear marcas, y la app
responde 403 si un agente lo intenta con su token. Todo lo que el agente deja
queda en la web para que Gonzalo o Nat lo revisen y den el clic final.

La URL exacta de tu MCP y el comando de Claude Code ya armado aparecen en
**Configuración → 5. Agentes** dentro de la app.

## 0. Antes de conectar cualquier agente

1. La app está desplegada con `MCP_TOKEN` (32+ caracteres). Si falta, sigue
   **Configuración → Seguridad**.
2. En **Configuración → 5. Agentes** el MCP dice **Lista**. Si dice
   "Revisar", el middleware todavía no deja pasar el token de agentes a
   `/api/mcp` (cambio pendiente en `lib/auth.ts`, ver README).
3. En la computadora donde corre el agente, define dos variables de entorno
   (nunca las pegues en un chat ni las subas a Git):

   ```bash
   # macOS / Linux: en ~/.zshrc o ~/.bashrc
   export SOCIAL_HUB_URL="https://social-hub.vercel.app"   # sin barra final
   export SOCIAL_HUB_TOKEN="<el mismo valor que MCP_TOKEN en Vercel>"
   ```

   ```powershell
   # Windows (PowerShell), una vez; abre una terminal nueva después
   setx SOCIAL_HUB_URL "https://social-hub.vercel.app"
   setx SOCIAL_HUB_TOKEN "<el mismo valor que MCP_TOKEN en Vercel>"
   ```

Si cambias `MCP_TOKEN` en Vercel, actualiza `SOCIAL_HUB_TOKEN` en cada
computadora y en cada conector: el token viejo deja de servir al instante.

## Qué se puede hoy con cada agente

| Agente | ¿Conexión directa? | Cómo |
|---|---|---|
| Claude Code | Sí | `claude mcp add` (sección 1) o el plugin (sección 2) |
| Claude.ai, Claude Desktop y app móvil | Sí | Conector personalizado (sección 3) |
| ChatGPT (app) | No, hoy no | Solo acepta OAuth o sin autenticación; usa Codex (sección 4) |
| Codex (OpenAI) | Sí | `bearer_token_env_var` (sección 4) |
| Gemini CLI / Antigravity CLI | Sí | Servidor HTTP con header (sección 5) |
| Hermes | Sí | `~/.hermes/config.yaml` (sección 6) |
| OpenClaw | Sí | `openclaw mcp set` (sección 7) |
| Muse (Meta) | No confirmado | Puente propuesto (sección 8) |

## 1. Claude Code (comando directo)

Verificado con `claude mcp add --help` (Claude Code 2.1):

```bash
claude mcp add --transport http social-hub "$SOCIAL_HUB_URL/api/mcp" \
  --header "Authorization: Bearer $SOCIAL_HUB_TOKEN" --scope user
```

- `--scope user` lo deja disponible en todos tus proyectos (el valor por
  defecto, `local`, solo en la carpeta actual).
- Ojo: tu terminal sustituye `$SOCIAL_HUB_TOKEN` al correr el comando, así
  que el token queda guardado en tu configuración local de Claude Code
  (`~/.claude.json`). Si prefieres que nunca se escriba en disco, usa el
  plugin (sección 2): ahí se lee de la variable cada vez que arranca.
- Verifica con `claude mcp list` (debe decir conectado) o con `/mcp` dentro
  de Claude Code. Quitarlo: `claude mcp remove social-hub --scope user`.

## 2. Plugin de Claude Code (MCP + rutinas en español)

El repo es también un marketplace de plugins. Dentro de Claude Code:

```
/plugin marketplace add gonor98/social-hub
/plugin install social-hub@social-hub
```

El plugin (`plugin/`) conecta el MCP remoto leyendo `SOCIAL_HUB_URL` y
`SOCIAL_HUB_TOKEN` de tus variables de entorno cada vez que Claude Code
arranca (defínelas antes, paso 0.3, y abre Claude Code después). Si ya
agregaste el servidor con la sección 1, quita uno de los dos para no
duplicar herramientas.

Rutinas incluidas (se invocan como `/social-hub:<nombre>` o pidiéndolas con
tus palabras):

| Rutina | Qué hace |
|---|---|
| `planear-semana-de-marca` | Lee aprendizajes y analítica y deja la semana de una marca en borradores |
| `revisar-cola-y-candados` | Diagnostica la Cola: qué falta aprobar, qué cuentas bloquean, qué falló |
| `reporte-semanal` | Reporte con números reales y 3 acciones como borradores |
| `bandeja-con-borradores` | Deja respuestas en borrador en el Inbox; nunca envía |
| `reciclar-lo-que-funciono` | Convierte lo que mejor funcionó en nuevas piezas o repurposing |
| `alta-de-marca-nueva` | Ficha de marca y checklist para que Gonzalo la dé de alta y conecte cuentas |

Todas terminan diciendo qué debe aprobar Gonzalo o Nat en la web.

## 3. Claude.ai (web, Claude Desktop y app móvil)

Claude se conecta desde la nube de Anthropic, así que necesita la URL
pública con HTTPS (la de Vercel sirve; `localhost` no).

1. En claude.ai: **Configuración → Conectores → Agregar conector
   personalizado** (en planes de equipo lo agrega un administrador desde la
   configuración de la organización).
2. Nombre: `Social Hub`. URL: `https://<tu-app>/api/mcp`.
3. Autenticación: elige **API key** (se manda como
   `Authorization: Bearer`) y pega el valor de `MCP_TOKEN`. Si tu pantalla
   solo ofrece "sin inicio de sesión" con encabezados, agrega el encabezado
   `Authorization` con el valor `Bearer <MCP_TOKEN>` (con la palabra Bearer).
4. Guarda. El conector aparece también en Claude Desktop y en la app móvil
   con la misma cuenta.

Notas: el plan gratuito permite un conector personalizado. La autenticación
no se puede editar después: para cambiar el token, quita el conector y
agrégalo de nuevo. Escribe el token solo en ese formulario, nunca en un chat.

## 4. ChatGPT y Codex (OpenAI)

**ChatGPT (app y web):** el modo desarrollador acepta servidores MCP
remotos con OAuth o sin autenticación, pero no con un token fijo en
encabezado. Por eso hoy **no se puede conectar directo** a Social Hub sin
abrir el MCP a cualquiera, y eso no se va a hacer. Opciones:

- Usar **Codex** (abajo), que sí acepta token por variable de entorno.
- Para scripts propios con la API de OpenAI, la herramienta MCP de la API
  acepta encabezados: pasa `Authorization: Bearer` leyendo la variable.
- A futuro (gratis): agregar OAuth 2.1 a la app para que ChatGPT pueda
  conectarse con el inicio de sesión de Gonzalo. No está hecho.

**Codex (CLI e IDE):** en `~/.codex/config.toml`

```toml
[mcp_servers.social-hub]
url = "https://social-hub.vercel.app/api/mcp"
bearer_token_env_var = "SOCIAL_HUB_TOKEN"
```

o con el comando
`codex mcp add social-hub --url https://social-hub.vercel.app/api/mcp --bearer-token-env-var SOCIAL_HUB_TOKEN`.
Codex lee el token de la variable al arrancar; no queda escrito en el
archivo.

## 5. Gemini CLI (y Antigravity CLI)

```bash
gemini mcp add --transport http \
  --header "Authorization: Bearer $SOCIAL_HUB_TOKEN" \
  social-hub "$SOCIAL_HUB_URL/api/mcp"
```

Equivale a esto en `~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "social-hub": {
      "httpUrl": "https://social-hub.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer <MCP_TOKEN>" }
    }
  }
}
```

La documentación de Gemini CLI solo garantiza la sustitución de variables
en el bloque `env`, no en `headers`: el comando de arriba escribe el token
ya sustituido en `settings.json`. Mantén ese archivo fuera de Git. Revisa
con `/mcp` dentro de Gemini CLI.

Google reemplazó Gemini CLI por **Antigravity CLI** (junio de 2026). Ahí el
archivo es `~/.gemini/config/mcp_config.json` (o `.agents/mcp_config.json`
en el proyecto) y la clave de la URL es `serverUrl`:

```json
{
  "mcpServers": {
    "social-hub": {
      "serverUrl": "https://social-hub.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer <MCP_TOKEN>" }
    }
  }
}
```

## 6. Hermes (Nous Research)

En `~/.hermes/config.yaml`:

```yaml
mcp_servers:
  social-hub:
    url: "https://social-hub.vercel.app/api/mcp"
    headers:
      Authorization: "Bearer ${SOCIAL_HUB_TOKEN}"
```

Pon `SOCIAL_HUB_TOKEN=<MCP_TOKEN>` en `~/.hermes/.env` (o como variable de
entorno). Hermes sustituye `${SOCIAL_HUB_TOKEN}` al cargar y, si falta, no
conecta. Recarga con `/reload mcp`. Las rutinas de Hermes (p. ej. el
seguimiento diario) pueden usar `list_inbox` y `draft_inbox_reply`: solo
dejan borradores.

## 7. OpenClaw

```bash
openclaw mcp set social-hub '{"url":"https://social-hub.vercel.app/api/mcp","transport":"streamable-http","headers":{"Authorization":"Bearer ${SOCIAL_HUB_TOKEN}"}}'
openclaw mcp doctor
```

Usa comillas simples para que tu terminal no sustituya `${SOCIAL_HUB_TOKEN}`:
OpenClaw lo lee de la variable de entorno. `openclaw mcp doctor` avisa si
encuentra un token escrito tal cual en la configuración.

## 8. Muse (Meta)

Lo confirmado en la documentación de Muse: las integraciones son
**conectores** (los aprobados por Meta en su Connector Platform aparecen en
Configuración → Conectores) y Muse puede construirte un **conector
personalizado** a partir de la documentación de una API, autenticando con
OAuth de credenciales de cliente o una API key. Lo que **no** está
confirmado: que la app de Muse acepte pegar una URL de servidor MCP con un
encabezado `Authorization`, como Claude o Hermes. Por eso no hay pasos
directos todavía.

Puente propuesto mientras tanto (todo gratis y con APIs oficiales):

1. **Muse piensa, Claude o Hermes guardan.** Muse arma el plan o los textos;
   Claude Code (con el plugin) o Hermes los convierte en borradores con el
   MCP. Es lo más simple y no expone ningún token a Muse.
2. **Conector personalizado de Muse contra la API REST.** Si Muse permite
   guardar la API key como secreto del conector (no en el chat), puede
   llamar a la API de la app con `Authorization: Bearer <MCP_TOKEN>`: tiene
   exactamente los mismos permisos que el MCP (leer y borradores; aprobar,
   publicar, responder y conectar dan 403). Rutas útiles: `GET /api/brands`,
   `GET /api/accounts?brand_id=`, `GET /api/posts?brand_id=&status=`,
   `POST /api/posts`, `PATCH /api/posts/<id>`, `GET /api/inbox?account_id=`,
   `PATCH /api/inbox/<id>` con `{"draft_reply": "..."}`.
3. **Muse Code**, si su archivo de configuración acepta servidores MCP
   remotos con encabezados, usa la misma URL y encabezado que la sección 6.
   Sin confirmar: pruébalo y, si funciona, documenta aquí el archivo exacto.

Nunca: automatizar el navegador, cookies ni WhatsApp Web para "conectar"
Muse.

## 9. Modo local (sin desplegar)

Para probar contra `npm run dev` en tu máquina:

```bash
cd mcp && npm install && npm run build
# stdio (lo arranca el cliente):
SOCIAL_HUB_URL=http://localhost:3000 MCP_TOKEN=$SOCIAL_HUB_TOKEN node dist/index.js
# o HTTP local en http://127.0.0.1:3001/mcp:
MCP_TRANSPORT=http SOCIAL_HUB_URL=http://localhost:3000 MCP_TOKEN=$SOCIAL_HUB_TOKEN node dist/index.js
```

Claude Code en local:
`claude mcp add social-hub -e SOCIAL_HUB_URL=http://localhost:3000 -e MCP_TOKEN=$SOCIAL_HUB_TOKEN -- node /ruta/a/social-hub/mcp/dist/index.js`.
Para todo lo demás usa el MCP remoto (`/api/mcp`): es el mismo código.

## Verificar la conexión

Pide al agente: *"Lista mis marcas de Social Hub"*. Debe llamar a
`list_brands`. Si falla:

| Síntoma | Causa probable |
|---|---|
| 401 | `SOCIAL_HUB_TOKEN` no coincide con `MCP_TOKEN`, o falta la palabra `Bearer` |
| 403 "Los agentes solo pueden…" | El middleware aún no deja pasar `/api/mcp` (Configuración lo marca "Revisar") |
| 503 | La app no tiene `MCP_TOKEN` configurado |
| 405 | El cliente intentó abrir un flujo SSE con GET; este servidor es sin sesión y solo usa POST |
| La herramienta responde 503 de la base | Falta `DATABASE_URL` o el esquema (Configuración → Base) |

Prueba sin agente (no imprime el token):

```bash
curl -s "$SOCIAL_HUB_URL/api/mcp" -X POST \
  -H "Authorization: Bearer $SOCIAL_HUB_TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

## Herramientas y rutas de la app

| Herramienta | Ruta que llama |
|---|---|
| `list_brands` | `GET /api/brands` |
| `list_accounts` | `GET /api/accounts?brand_id=` |
| `create_post` | `POST /api/posts` (nace borrador, `approved=false`) |
| `list_posts` | `GET /api/posts?brand_id=&status=` |
| `update_post` | `PATCH /api/posts/<id>` (si estaba aprobado, pierde la aprobación) |
| `get_analytics` | `GET /api/analytics?brand_id=&from=&to=` |
| `get_learnings` | `GET /api/learnings?brand_id=` |
| `youtube_search` | `POST /api/youtube-lab/search` |
| `youtube_analyze` | `POST /api/youtube-lab/analyze` |
| `list_inbox` | `GET /api/inbox?account_id=` |
| `draft_inbox_reply` | `PATCH /api/inbox/<id>` con `{draft_reply}` |
| `create_repurpose_job` | `POST /api/repurposing` |

Para sumar herramientas: archivo nuevo en `mcp/src/tools/` con
`registerXTools(server, client)` y agregarlo a `TOOL_REGISTRARS` en
`mcp/src/register.ts`. Sale igual por `/api/mcp` y por el modo local.

Herramientas de multimarca e IA (4-dic-2026; todas dejan solo borradores):

| Herramienta | Endpoint |
|---|---|
| `get_brand_profile` | `GET /api/brands/[id]/profile` |
| `update_brand_profile_draft` | `POST /api/brands/[id]/profile/proposals` |
| `check_guardrails` | `POST /api/guardrails/check` |
| `get_calendar` | `GET /api/calendar?from=&to=&brand_id=&platform=&status=` |
| `suggest_best_times` | `GET /api/best-times?brand_id=&platform=` |
| `generate_week_drafts` | `POST /api/autopilot` |
| `list_autopilot_runs` | `GET /api/autopilot?brand_id=` |
| `suggest_recycles` | `GET /api/recycle?brand_id=` |
| `create_recycle_draft` | `POST /api/recycle` |
| `triage_inbox_drafts` | `POST /api/inbox/triage` |
| `get_weekly_report` | `GET /api/reports?brand_id=&period=&ai=&format=` |

**Suposiciones que la app debe confirmar:**

## Prompts de ejemplo

1. "Lista mis marcas de Social Hub y dime qué cuentas de ndg studio están
   conectadas y cuáles vencen pronto."
2. "Planea la semana de PropMatch y déjala en borradores." (rutina
   `planear-semana-de-marca`)
3. "Revisa la cola de todas las marcas y dime qué falta aprobar."
4. "Dame el reporte semanal de Finple." (rutina `reporte-semanal`)
5. "Revisa el inbox de Instagram de ndg studio y deja respuestas en
   borrador. No envíes nada."
6. "Busca los videos más vistos sobre 'automatización con IA para
   inmobiliarias' y propón un guion para PropMatch."
