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

## Regla de oro

**Nada se publica, envía, comenta ni paga sin la aprobación explícita de una
persona del equipo con permiso (owner o aprobador).** Toda la app pide
credencial (`middleware.ts`): una sesión humana en `/login`, el `MCP_TOKEN`
de los agentes o el `CRON_SECRET` del cron. Los agentes solo leen y
crean/editan borradores (`approved=false`) y nunca inician sesión.
Aprobar, programar, publicar, responder y conectar cuentas solo se puede con
la sesión de un owner o aprobador con acceso a esa marca
(`lib/approval.ts`): un `approved=true` mandado por un agente o un editor da
403. Cada aprobación queda registrada con fecha y `approved_by` = id de quien
aprobó, y la cola solo publica si esa persona sigue activa, en la lista y con
acceso a la marca (el valor viejo `'owner'` sigue valiendo). Revisión de
seguridad: `REVISION-2026-12-03.md`.

## Acceso y roles

- **Quién entra:** solo los correos de `OWNER_EMAILS` (siempre owner: Gonzalo
  y Nat) y `ALLOWED_EMAILS` (entran como editor la primera vez). Nadie más.
- **Cómo:** "Continuar con Google" (OIDC con PKCE, gratis), enlace por correo
  de un solo uso (15 min) o, de respaldo, `OWNER_PASSWORD`. "Continuar con
  Apple" existe pero exige Apple Developer Program (US$99/año): lo decide
  Gonzalo y está apagado si faltan sus variables.
- **Roles** (`/equipo`, solo owners): **owner** (todo), **aprobador**
  (aprueba, programa, publica, responde, conecta cuentas), **editor** (crea y
  edita borradores) y **lector** (solo mira). A cada persona se le pueden
  limitar las marcas; no ve ni toca las demás.
- Código: `lib/session.ts` (cookie firmada, Edge), `lib/users.ts` (usuarios,
  roles, marcas), `lib/oidc.ts` (Google/Apple), `lib/magic-link.ts` y
  `app/api/auth/*`. Paso a paso en `docs/SETUP.md` (sección 4b).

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
| Servidor MCP | `mcp/` | 12 herramientas (solo lectura y borradores) |
| Documentación | `docs/` | Arquitectura, setup, OAuth, MCP, límites |

## Cómo correrlo

```bash
# 1. Clonar y entrar
git clone <repo> social-hub && cd social-hub

# 2. Dependencias de la app
npm install

# 3. Variables de entorno (ver docs/SETUP.md para el paso a paso)
cp .env.example .env.local
# ... rellena como mínimo DATABASE_URL, ENCRYPTION_KEY, SESSION_SECRET,
#     OWNER_EMAILS, GOOGLE_CLIENT_ID/SECRET (o OWNER_PASSWORD) y MCP_TOKEN
#     (sin login configurado la app no deja entrar)

# 4. Base de datos (idempotente: vuelve a correrlo tras actualizar)
psql "$DATABASE_URL" -f db/schema.sql

# 5. Desarrollo y pruebas
npm run dev        # http://localhost:3000 → /login
npm test           # pruebas de login, roles, marcas, aprobación, cifrado y plataformas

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
dentro de sus cuotas (YouTube Data API) y Datadog opcional. La API de X ya
es de pago por uso: queda apagada salvo `X_PAID_API_OK=true` (decisión de
Gonzalo).
Lo que puede costar: cuotas de API si se superan, y las revisiones de app de
algunas plataformas (ver `docs/LIMITES.md`).

## Límites de la v1

- Publicar exige que Gonzalo conecte cada cuenta por OAuth y que la app de
  cada plataforma esté aprobada donde hace falta (Meta, TikTok, LinkedIn).
- Las historias de Instagram son manuales en v1 (se crean para seguimiento,
  no se publican automático).
- El sistema no crea cuentas en las redes ni pasa verificaciones por Gonzalo.
- Detalle completo y honesto en `docs/LIMITES.md`.
