# Conexión MCP: cómo conectar Social Hub a tus agentes

El servidor MCP (`mcp/`) expone Social Hub a cualquier cliente compatible
con el Model Context Protocol. Hay dos modos:

| Modo | Transporte | Para quién |
|---|---|---|
| **Local** | stdio (el cliente ejecuta `node dist/index.js`) | Claude Desktop, Claude Code, OpenClaw, Hermes |
| **Remoto** | HTTP (`POST /mcp`) | Gemini en la nube, agentes remotos, Muse |

En ambos modos el MCP llama a la app por HTTP con `MCP_TOKEN`. Antes de
conectar nada: la app debe estar corriendo (local) o desplegada (Vercel) y
el MCP compilado (`cd mcp && npm install && npm run build`).

> Regla de oro en todos los clientes: el agente solo propone borradores.
> Nada se publica ni se envía sin que Gonzalo diga "sí" explícitamente;
> las herramientas exigen `approved: true` y la app lo vuelve a verificar.

## Variables que necesita el servidor MCP

```bash
SOCIAL_HUB_URL=http://localhost:3000   # o https://social-hub.vercel.app en remoto
MCP_TOKEN=<el-mismo-token-de-.env.local>
MCP_TRANSPORT=stdio                    # o http en modo remoto
MCP_PORT=3001                          # solo en modo http
```

## 1. Claude Desktop

Archivo de configuración (crearlo si no existe):

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- Linux: `~/.config/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "social-hub": {
      "command": "node",
      "args": ["/ruta/absoluta/a/social-hub/mcp/dist/index.js"],
      "env": {
        "SOCIAL_HUB_URL": "http://localhost:3000",
        "MCP_TOKEN": "TU-MCP-TOKEN"
      }
    }
  }
}
```

Sustituye `/ruta/absoluta/a/social-hub` por la ruta real (p. ej.
`/Users/gonzalo/social-hub` o `C:\\Users\\gonzalo\\social-hub`) y
`TU-MCP-TOKEN` por el token de `.env.local`. Reinicia Claude Desktop.
En **Settings → Developer** debe aparecer `social-hub` con 14 herramientas.

## 2. Claude Code

Desde la terminal, en cualquier carpeta (el servidor es global para tu
usuario):

```bash
claude mcp add social-hub \
  --env SOCIAL_HUB_URL=http://localhost:3000 \
  --env MCP_TOKEN=TU-MCP-TOKEN \
  -- node /ruta/absoluta/a/social-hub/mcp/dist/index.js
```

Verifica con:

```bash
claude mcp list
```

Debe mostrar `social-hub` como conectado. Para quitarlo:
`claude mcp remove social-hub`.

## 3. Muse (Mole)

Mole ya tiene acceso a este workspace, así que la forma directa es
levantar el servidor MCP en local y dejar que Mole lo use desde aquí:

```bash
cd ~/workspace/social-hub/mcp
npm install && npm run build
SOCIAL_HUB_URL=http://localhost:3000 MCP_TOKEN=<token> npm start
```

Si el agente que te atiende corre en otra máquina, usa el modo remoto:
levanta el MCP con `MCP_TRANSPORT=http` en un servidor con HTTPS y
configura el cliente MCP de ese agente con la URL `https://<tu-servidor>/mcp`
y el header `Authorization: Bearer <MCP_TOKEN>`. El `MCP_TOKEN` debe ser
el mismo que tiene la app en Vercel.

## 4. OpenClaw

En la configuración de OpenClaw (`openclaw.json` o el archivo de
configuración que uses en el ThinkPad), añade el servidor MCP:

```json
{
  "mcp": {
    "servers": {
      "social-hub": {
        "command": "node",
        "args": ["C:\\ruta\\a\\social-hub\\mcp\\dist\\index.js"],
        "env": {
          "SOCIAL_HUB_URL": "http://localhost:3000",
          "MCP_TOKEN": "TU-MCP-TOKEN"
        }
      }
    }
  }
}
```

Ajusta la ruta al ThinkPad (Windows) y reinicia OpenClaw. Consejos para
OpenClaw (ver `docs/ARQUITECTURA.md`): el MCP solo lee y deja borradores.
No hay herramientas para aprobar, publicar ni enviar; aunque el agente
intentara llamar esas rutas con `MCP_TOKEN`, la app responde 403. Gonzalo
aprueba y envía desde la web con su sesión.

## 5. Hermes

Hermes (en el ThinkPad) acepta servidores MCP por stdio con la misma
forma que Claude Desktop. En su configuración de MCP:

```json
{
  "mcpServers": {
    "social-hub": {
      "command": "node",
      "args": ["C:\\ruta\\a\\social-hub\\mcp\\dist\\index.js"],
      "env": {
        "SOCIAL_HUB_URL": "http://localhost:3000",
        "MCP_TOKEN": "TU-MCP-TOKEN"
      }
    }
  }
}
```

Si tu instalación de Hermes usa otro formato de configuración, adapta los
mismos cuatro datos: `command: node`, la ruta a `mcp/dist/index.js`,
`SOCIAL_HUB_URL` y `MCP_TOKEN`. Las rutinas de Hermes (p. ej. SalesPilot)
pueden llamar a `list_inbox` para el seguimiento diario y a `create_post`
para dejar borradores, pero nunca a publicar sin aprobación.

## 6. Gemini (Google AI Studio / API)

Gemini no ejecuta procesos locales, así que usa el **modo remoto**:

1. Levanta el MCP en un servidor con HTTPS (ver `docs/SETUP.md`, paso 7):

   ```bash
   MCP_TRANSPORT=http MCP_PORT=3001 \
     SOCIAL_HUB_URL=https://social-hub.vercel.app \
     MCP_TOKEN=<token> npm start
   ```

2. En tu cliente de Gemini con soporte MCP (AI Studio, CLI o app propia),
   registra el servidor remoto:
   - URL: `https://<tu-servidor>/mcp`
   - Transporte: Streamable HTTP
   - Header: `Authorization: Bearer <MCP_TOKEN>`

Sin un cliente Gemini que soporte MCP remoto, la alternativa es llamar a
la API REST de la app directamente con `Authorization: Bearer <MCP_TOKEN>`.
Con ese token solo se lee y se crean/editan borradores: aprobar, publicar
y responder devuelven 403 aunque se mande `approved=true`.

## Verificar la conexión

En cualquier cliente, pide: *"Lista mis marcas de Social Hub"*. El
agente debe llamar a `list_brands` y devolver las 4 marcas. Si responde
que no tiene herramientas o que no puede contactar la app:

1. ¿Está compilado el MCP? (`cd mcp && npm run build`)
2. ¿Está corriendo la app? (`SOCIAL_HUB_URL` debe responder)
3. ¿El `MCP_TOKEN` es el mismo en el MCP y en la app?
4. ¿La ruta a `dist/index.js` es absoluta y existe?

Smoke test sin cliente (lista las 12 herramientas por stdio):

```bash
cd mcp && npm run build && node /tmp/smoke-mcp.mjs
```

## Suposiciones sobre la API REST de la app

Las herramientas MCP llaman a estos endpoints de la app Next.js:

| Herramienta | Endpoint |
|---|---|
| `list_brands` | `GET /api/brands` |
| `list_accounts` | `GET /api/accounts?brand_id=` (marca opcional) |
| `create_post` | `POST /api/posts` |
| `list_posts` | `GET /api/posts?brand_id=&status=` |
| `update_post` | `PATCH /api/posts/[id]` |
| `get_analytics` | `GET /api/analytics?brand_id=` |
| `get_learnings` | `GET /api/learnings?brand_id=` |
| `youtube_search` | `POST /api/youtube-lab/search` |
| `youtube_analyze` | `POST /api/youtube-lab/analyze` |
| `list_inbox` | `GET /api/inbox?account_id=` |
| `draft_inbox_reply` | `PATCH /api/inbox/[id]` con `{draft_reply}` |
| `create_repurpose_job` | `POST /api/repurposing` |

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

- `GET /api/posts?brand_id=&status=` **no estaba en el contrato inicial
  de endpoints**: `list_posts` lo usa para listar la cola de borradores.
  Si la app no lo expone, la herramienta devuelve el error HTTP de la
  app y habrá que añadir el endpoint o quitar la herramienta.
- `GET /api/analytics` y `GET /api/learnings` aceptan filtros opcionales
  (`from`, `to`, `platform` en analítica). Si la app no los implementa,
  los ignora y devuelve todo el rango: la herramienta sigue funcionando.
- `POST /api/publish`, `POST /api/inbox/[id]/reply`, `POST /api/queue/run`,
  OAuth y cuentas solo aceptan la sesión de Gonzalo (el cron puede correr
  la cola). Con `MCP_TOKEN` responden 403, aunque se mande `approved=true`.
- `POST /api/posts` crea el borrador con `approved=false`; si un agente
  manda `approved=true` recibe 403. La fecha queda como sugerencia.
- `PATCH /api/posts/[id]` de un agente no puede aprobar ni programar; si
  cambia un post aprobado, este pierde la aprobación.

## 10 prompts de ejemplo (en español)

Copia y pega estos prompts en el chat con el agente conectado. Los
ninguno publica ni envía nada: el agente solo lee y deja borradores, y tú
apruebas y envías desde la web.

1. **Ver el estado general**
   > "Dame el estado de Social Hub: lista mis marcas y, para ndg studio,
   > qué cuentas están conectadas y en qué estado."

2. **Revisar la cola de borradores**
   > "Lista los borradores pendientes de PropMatch y dime cuáles llevan
   > más de 3 días sin aprobar."

3. **Crear contenido (borrador)**
   > "Crea un borrador para ndg studio en Instagram: un post sobre el
   > descuento del 15% en sitios web hasta el 15 de diciembre. No lo
   > publiques, solo déjalo en la cola para revisarlo."

4. **Analítica semanal**
   > "Dame las métricas de Finple de los últimos 7 días por plataforma y
   > dime qué plataforma tuvo más alcance y por qué crees que fue."

5. **Aprendizajes antes de crear**
   > "Lee los aprendizajes guardados de mi marca personal y, con base en
   > eso, propón 3 ideas de posts. Solo propón, no crees nada todavía."

6. **Laboratorio de YouTube**
   > "Busca los 10 videos con más vistas sobre 'automatización con IA
   > para inmobiliarias' y analiza el primero: qué título usa, qué dice
   > su miniatura y qué guion me recomiendas adaptado a PropMatch."

7. **Inbox y seguimiento**
   > "Revisa el inbox de la cuenta de Instagram de ndg studio y dime
   > qué conversaciones necesitan seguimiento. No respondas nada todavía,
   > solo resume cada una y sugiere una respuesta."

8. **Repurposing**
   > "Toma mi video largo de YouTube sobre PropMatch (te paso la URL) y
   > crea un trabajo de repurposing para sacar 3 shorts y 2 posts.
   > Solo crea los borradores."

9. **Dejar listo para aprobar**
   > "Ajusta el borrador de ndg studio sobre el descuento de diciembre
   > con estas correcciones y sugiere fecha para el viernes a las 10:00.
   > Yo lo apruebo en la Cola."

10. **Borrador de respuesta**
    > "Deja un borrador de respuesta en el inbox de ndg studio para la
    > conversación con [nombre]. Yo la reviso y la envío desde la web."
