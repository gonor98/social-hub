# Social Hub

Centro de mando de redes sociales propio y gratis de Gonzalo Acuña: un solo
lugar para planear, publicar, responder y medir el contenido de sus 4 marcas
— **ndg studio, PropMatch, Finple y marca personal** — en Instagram, Facebook,
TikTok, YouTube, X y LinkedIn. Es su alternativa a Metricool, sin suscripción
mensual y sin ceder sus datos a un tercero.

## Qué hace

- **Multi-marca, multi-cuenta:** cada marca tiene sus cuentas, su cola de
  contenido y sus métricas. Nada se cruza entre marcas.
- **Compositor y cola:** borradores, programación y publicación en las 6
  plataformas desde un solo panel.
- **Inbox y seguimiento:** conversaciones de cada cuenta en un solo lugar,
  con marca de "necesita seguimiento" para no dejar leads sin responder.
- **Analítica:** seguidores, alcance, impresiones, clics y gasto, incluyendo
  Google Ads y Google Analytics 4.
- **Laboratorio de YouTube:** busca los videos top de un tema y analiza
  retención, miniaturas, títulos y guiones para adaptarlos a sus marcas.
- **Repurposing:** convierte un video largo o un post en varias piezas
  cortas (shorts, posts, carruseles).
- **Servidor MCP:** los agentes de Gonzalo (Claude, Muse, OpenClaw, Hermes,
  Gemini) leen y dejan borradores en Social Hub con 12 herramientas.
- **Aprendizajes:** notas guardadas de qué funcionó y qué no, con evidencia.
- **Perfil y candados por marca (`/marcas`):** voz, público, pilares,
  palabras prohibidas, datos obligatorios (p. ej. el único teléfono),
  hashtags, emojis, horario, ventanas y frecuencia por red. Cada borrador
  recibe un puntaje 0-10; con un problema grave no se puede aprobar.
- **Calendario (`/calendario`):** semana y mes de todas las marcas en su
  color, filtros y huecos sugeridos según la frecuencia objetivo.
- **Autopiloto (`/autopiloto`):** "Generar semana" crea borradores por red
  con fecha propuesta a la mejor hora (pilares, aprendizajes, lo que mejor
  funcionó y fechas especiales de México), más reciclaje de posts viejos
  que funcionaron.
- **Mejores horas:** por marca y red con sus propios datos (y valores por
  defecto documentados mientras hay pocos).
- **Inbox con IA:** clasifica (venta, soporte, queja, spam, otro) con
  prioridad y sentimiento y deja un borrador de respuesta. Nunca envía.
- **Reportes (`/reportes`):** semanal o mensual por marca, en PDF (imprimir
  desde el navegador) o markdown.

## Regla de oro

**Nada se publica, envía, comenta ni paga sin la aprobación explícita de
Gonzalo.** Toda la app pide credencial (`middleware.ts`): la sesión de
Gonzalo en `/login`, el `MCP_TOKEN` de los agentes o el `CRON_SECRET` del
cron. Los agentes solo leen y crean/editan borradores (`approved=false`).
Aprobar, programar, publicar y responder solo se puede con la sesión de
Gonzalo (`lib/approval.ts`): un `approved=true` mandado por un agente da 403.
Cada aprobación queda registrada con fecha y `approved_by='owner'`, y la
cola solo publica eso. Revisión de seguridad: `REVISION-2026-12-03.md`.

**La IA solo crea borradores.** Usa únicamente modelos gratis (Gemini
Flash-Lite, Groq, OpenRouter `:free`) y, sin llaves, plantillas. Todo lo que
genera queda `status='draft'`, `approved=false` y `ai_generated=true` con el
proveedor y modelo usados; nunca aprueba, programa, publica, responde, da
like, comenta ni manda DMs. Lo que crea un agente queda marcado como IA
aunque no lo diga.

## Arquitectura

```
┌─────────────────────────────┐     HTTP + Bearer MCP_TOKEN
│  Agentes (Claude, Muse,    │ ───────────────────────────┐
│  OpenClaw, Hermes, Gemini)  │                            ▼
└─────────────────────────────┘               ┌────────────────────────┐
   ▲ stdio / HTTP (mcp/)                      │  App Next.js 14 + TS   │
   │                                          │  app/  lib/  (Vercel)  │
   │  Servidor MCP (mcp/)                     └──────────┬─────────────┘
   └─────────────────────────────────────────────────────┘
                                              │ SQL (Neon Postgres)
                                              ▼
                                   ┌────────────────────────┐
                                   │  Neon Postgres (gratis)│
                                   │  db/schema.sql         │
                                   └────────────────────────┘
```

- **Frontend + API:** Next.js 14 (App Router) con TypeScript, desplegado en
  Vercel Hobby (gratis). Los endpoints REST viven en `app/api/`.
- **Base de datos:** Neon Postgres, plan gratuito. Ver por qué no JSON local
  en `docs/ARQUITECTURA.md`.
- **Tokens OAuth:** cifrados en reposo con AES-256-GCM (`lib/crypto.ts`);
  la clave vive solo en `ENCRYPTION_KEY`.
- **Servidor MCP:** paquete aparte en `mcp/` (TypeScript, SDK oficial de
  Model Context Protocol). Ver `mcp/README.md` y `docs/CONEXION-MCP.md`.
- **Monitoreo:** Datadog opcional, solo para salud del propio sistema
  (no es una fuente de métricas sociales).

## Módulos

| Módulo | Dónde | Qué cubre |
|---|---|---|
| Marcas y cuentas | `lib/types.ts`, `db/schema.sql` | 4 marcas, cuentas OAuth por plataforma |
| Compositor y cola | `app/`, `lib/approval.ts` | Borradores, programación, publicación |
| Inbox | `app/api/inbox/` | Conversaciones y respuestas con aprobación |
| Analítica | `app/api/analytics/` | Métricas sociales + Google Ads / GA4 |
| Laboratorio YouTube | `app/api/youtube-lab/` | Búsqueda top y análisis de videos |
| Repurposing | `app/api/repurposing/` | Piezas derivadas de video/post |
| Servidor MCP | `mcp/` | Herramientas de solo lectura y borradores |
| Perfil y candados | `lib/brand-profile.ts`, `lib/guardrails.ts`, `lib/post-extras.ts` | Voz, reglas y freno de aprobación (422) |
| IA gratis | `lib/ai/` | Cadena Gemini → Groq → OpenRouter `:free` → plantillas |
| Calendario y autopiloto | `lib/autopilot.ts`, `lib/autopilot-run.ts`, `app/api/calendar`, `app/api/autopilot` | Plan de N días, huecos, borradores por red |
| Mejores horas | `lib/best-times.ts`, `app/api/best-times` | Días y horas por red con datos propios |
| Inbox con IA | `lib/inbox-triage.ts`, `app/api/inbox/triage` | Clasificación y borradores de respuesta |
| Reportes y reciclaje | `lib/reports.ts`, `lib/recycle.ts`, `app/api/reports`, `app/api/recycle` | Resumen por marca, versiones nuevas de lo que funcionó |
| Documentación | `docs/` | Arquitectura, setup, OAuth, MCP, límites |

## Cómo correrlo

```bash
# 1. Clonar y entrar
git clone <repo> social-hub && cd social-hub

# 2. Dependencias de la app
npm install

# 3. Variables de entorno (ver docs/SETUP.md para el paso a paso)
cp .env.example .env.local
# ... rellena como mínimo DATABASE_URL, ENCRYPTION_KEY, OWNER_PASSWORD,
#     SESSION_SECRET y MCP_TOKEN (sin login configurado la app no deja entrar)

# 4. Base de datos (idempotente: vuelve a correrlo tras actualizar)
psql "$DATABASE_URL" -f db/schema.sql

# 5. Desarrollo y pruebas
npm run dev        # http://localhost:3000 → /login
npm test           # pruebas de login, aprobación, cifrado y plataformas

# 6. Servidor MCP (en otra terminal)
cd mcp && npm install && npm run build && npm start
```

El paso a paso completo —crear la base de datos en Neon, aplicar
`db/schema.sql`, generar `ENCRYPTION_KEY`, desplegar en Vercel Hobby— está
en `docs/SETUP.md`. Cómo conectar cada red social (apps OAuth, permisos y
revisiones) está en `docs/OAUTH-APPS.md`.

## Estructura de carpetas

```
social-hub/
├── app/                  # Next.js: páginas y endpoints REST (app/api/)
├── db/
│   └── schema.sql        # Esquema Postgres + marcas iniciales
├── lib/
│   ├── types.ts          # Tipos compartidos (marcas, cuentas, posts, métricas)
│   ├── env.ts            # Variables de entorno documentadas
│   ├── approval.ts       # Puerta de aprobación (approved=true o 403)
│   ├── crypto.ts         # Cifrado AES-256-GCM de tokens OAuth
│   ├── db.ts             # Cliente Neon Postgres
│   ├── ai/               # Proveedores gratis, prompts y plantillas
│   ├── guardrails.ts     # Candados por marca (puro)
│   ├── best-times.ts     # Mejores horas (puro)
│   ├── autopilot.ts      # Plan y huecos del calendario (puro)
│   └── reports.ts / recycle.ts / fechas-mx.ts / tz.ts
├── mcp/                  # Servidor MCP (paquete aparte)
│   ├── package.json      # social-hub-mcp (SDK MCP + zod)
│   ├── tsconfig.json     # TypeScript strict, module nodenext
│   ├── README.md         # Cómo arrancar el servidor MCP
│   └── src/
│       ├── index.ts      # Servidor MCP (stdio + HTTP), cliente HTTP a la app
│       └── tools/        # Una herramienta o más por archivo
│           ├── brands.ts / accounts.ts / posts.ts / publish.ts
│           ├── analytics.ts / youtube.ts / inbox.ts / repurposing.ts
│           ├── brand-profile.ts / planning.ts / ai-inbox.ts / reports.ts
├── docs/
│   ├── ARQUITECTURA.md   # Decisiones y porqués
│   ├── SETUP.md          # Instalación y despliegue paso a paso
│   ├── OAUTH-APPS.md     # Cómo crear cada app OAuth
│   ├── CONEXION-MCP.md   # Conectar el MCP a Claude, Muse, OpenClaw, Hermes, Gemini
│   └── LIMITES.md        # Límites honestos de la v1
├── .env.example          # Variables (solo placeholders, nunca valores reales)
└── package.json          # App Next.js (el MCP tiene su propio package.json)
```

## Costo mensual

$0 en el plan previsto: Vercel Hobby, Neon Postgres gratuito, APIs gratuitas
dentro de sus cuotas (YouTube Data API) y Datadog opcional. La API de X ya
es de pago por uso: queda apagada salvo `X_PAID_API_OK=true` (decisión de
Gonzalo). La IA usa solo niveles gratis (`GEMINI_API_KEY`, `GROQ_API_KEY`,
`OPENROUTER_API_KEY` con modelos `:free`); sin llaves funciona con
plantillas.
Lo que puede costar: cuotas de API si se superan, y las revisiones de app de
algunas plataformas (ver `docs/LIMITES.md`).

## Límites de la v1

- Publicar exige que Gonzalo conecte cada cuenta por OAuth y que la app de
  cada plataforma esté aprobada donde hace falta (Meta, TikTok, LinkedIn).
- Las historias de Instagram son manuales en v1 (se crean para seguimiento,
  no se publican automático).
- El sistema no crea cuentas en las redes ni pasa verificaciones por Gonzalo.
- Detalle completo y honesto en `docs/LIMITES.md`.
