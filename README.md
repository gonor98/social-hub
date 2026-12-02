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
  Gemini) operan Social Hub desde el chat con 14 herramientas.
- **Aprendizajes:** notas guardadas de qué funcionó y qué no, con evidencia.

## Regla de oro

**Nada se publica, envía, comenta ni paga sin la aprobación explícita de
Gonzalo.** Todo lo que crean los agentes o la UI nace como borrador
(`approved=false`) y solo pasa a programado/publicado con `approved=true` en
la petición, registrado con fecha. La verificación vive en el servidor
(`lib/approval.ts`): sin aprobación, la API responde 403.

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
| Servidor MCP | `mcp/` | 14 herramientas para los agentes |
| Documentación | `docs/` | Arquitectura, setup, OAuth, MCP, límites |

## Cómo correrlo

```bash
# 1. Clonar y entrar
git clone <repo> social-hub && cd social-hub

# 2. Dependencias de la app
npm install

# 3. Variables de entorno (ver docs/SETUP.md para el paso a paso)
cp .env.example .env.local
# ... rellena DATABASE_URL y ENCRYPTION_KEY como mínimo ...

# 4. Desarrollo
npm run dev        # http://localhost:3000

# 5. Servidor MCP (en otra terminal)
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
│   └── db.ts             # Cliente Neon Postgres
├── mcp/                  # Servidor MCP (paquete aparte)
│   ├── package.json      # social-hub-mcp (SDK MCP + zod)
│   ├── tsconfig.json     # TypeScript strict, module nodenext
│   ├── README.md         # Cómo arrancar el servidor MCP
│   └── src/
│       ├── index.ts      # Servidor MCP (stdio + HTTP), cliente HTTP a la app
│       └── tools/        # Una herramienta o más por archivo
│           ├── brands.ts / accounts.ts / posts.ts / publish.ts
│           ├── analytics.ts / youtube.ts / inbox.ts / repurposing.ts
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
dentro de sus cuotas (YouTube Data API, tier gratuito de X) y Datadog opcional.
Lo que puede costar: cuotas de API si se superan, y las revisiones de app de
algunas plataformas (ver `docs/LIMITES.md`).

## Límites de la v1

- Publicar exige que Gonzalo conecte cada cuenta por OAuth y que la app de
  cada plataforma esté aprobada donde hace falta (Meta, TikTok, LinkedIn).
- Las historias de Instagram son manuales en v1 (se crean para seguimiento,
  no se publican automático).
- El sistema no crea cuentas en las redes ni pasa verificaciones por Gonzalo.
- Detalle completo y honesto en `docs/LIMITES.md`.
