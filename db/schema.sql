-- Social Hub — esquema Postgres (Neon, plan gratuito).
-- Aplicar en el SQL Editor de Neon o con psql:
--   psql "$DATABASE_URL" -f db/schema.sql
-- Los tokens OAuth se guardan CIFRADOS (ver lib/crypto.ts), nunca en claro.

CREATE TABLE IF NOT EXISTS brands (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#c08a4b',
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS social_accounts (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  display_name TEXT NOT NULL,
  handle TEXT NOT NULL,
  external_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'disconnected',
  scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
  encrypted_access_token TEXT,
  encrypted_refresh_token TEXT,
  token_expires_at TIMESTAMPTZ,
  connected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand_id, platform, handle)
);

CREATE TABLE IF NOT EXISTS media_items (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  type TEXT NOT NULL,
  width INT,
  height INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  account_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  kind TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  media_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft',
  scheduled_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  approved BOOLEAN NOT NULL DEFAULT FALSE,
  approved_at TIMESTAMPTZ,
  -- Quién aprobó. Solo 'owner' (sesión de Gonzalo) publica; ver lib/approval.ts.
  approved_by TEXT,
  external_ids JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inbox_threads (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_handle TEXT NOT NULL,
  last_message TEXT NOT NULL DEFAULT '',
  unread BOOLEAN NOT NULL DEFAULT TRUE,
  needs_follow_up BOOLEAN NOT NULL DEFAULT FALSE,
  -- Id externo del comentario/mensaje en la plataforma (para responder vía API).
  external_thread_id TEXT,
  -- Borrador de respuesta que deja un agente; solo Gonzalo lo envía.
  draft_reply TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inbox_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES inbox_threads(id) ON DELETE CASCADE,
  sender TEXT NOT NULL,
  body TEXT NOT NULL,
  incoming BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS metric_snapshots (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  date DATE NOT NULL,
  followers INT,
  reach INT,
  impressions INT,
  clicks INT,
  spend_mxn NUMERIC(12,2),
  source TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brand_id, platform, date)
);

CREATE TABLE IF NOT EXISTS learning_notes (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  evidence TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS youtube_analyses (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL,
  title TEXT NOT NULL,
  channel TEXT NOT NULL,
  channel_id TEXT,
  views BIGINT NOT NULL DEFAULT 0,
  likes BIGINT NOT NULL DEFAULT 0,
  comments BIGINT NOT NULL DEFAULT 0,
  duration_seconds INT NOT NULL DEFAULT 0,
  published_at TIMESTAMPTZ,
  engagement_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
  retention_proxy TEXT NOT NULL DEFAULT '',
  thumbnail_notes TEXT NOT NULL DEFAULT '',
  title_patterns TEXT NOT NULL DEFAULT '',
  transcript_summary TEXT,
  script_adapted TEXT,
  annotations TEXT NOT NULL DEFAULT '',
  brand_id TEXT REFERENCES brands(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (video_id)
);

CREATE TABLE IF NOT EXISTS repurpose_jobs (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  source_kind TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  outputs JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Revisión 2026-12-03 (idempotente): para bases creadas con la v1.
-- Los posts aprobados antes de esta revisión quedan sin approved_by y la cola
-- NO los publica hasta que Gonzalo los vuelva a aprobar desde la web.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS approved_by TEXT;
ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS draft_reply TEXT;

-- Acceso: usuarios y enlaces mágicos (2026-12-04)
-- Quién entra lo deciden ALLOWED_EMAILS y OWNER_EMAILS (variables de entorno).
-- Aquí solo se guarda nombre, foto, rol y marcas. Ninguna contraseña.
-- role: owner | aprobador | editor | lector. brand_ids vacío = todas las marcas.
-- disabled_at: un owner le quitó el acceso desde /equipo.
-- posts.approved_by guarda ahora el users.id de quien aprobó (el valor viejo
-- 'owner' sigue valiendo: es el dueño de respaldo de OWNER_PASSWORD).
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'lector' CHECK (role IN ('owner', 'aprobador', 'editor', 'lector')),
  brand_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  disabled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'lector';
-- Quien entra por primera vez y no es owner nace lector (solo mira) hasta que un
-- owner le asigne rol y marcas en /equipo.
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'lector';
ALTER TABLE users ADD COLUMN IF NOT EXISTS brand_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

-- Enlaces para entrar por correo: solo el hash SHA-256 del token (nunca el
-- token), vencen en 15 minutos y sirven una sola vez (used_at).
CREATE TABLE IF NOT EXISTS login_tokens (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE login_tokens ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ;
ALTER TABLE login_tokens ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
-- Quién creó el enlace (users.id del owner, o 'owner' si fue el dueño de
-- respaldo). NULL = lo pidió la propia persona por correo. Sin llave foránea:
-- el rastro debe sobrevivir aunque se borre al usuario.
ALTER TABLE login_tokens ADD COLUMN IF NOT EXISTS created_by TEXT;
CREATE INDEX IF NOT EXISTS login_tokens_email_idx ON login_tokens (email);
CREATE INDEX IF NOT EXISTS login_tokens_expires_idx ON login_tokens (expires_at);

-- Multimarca e IA (2026-12-04)
-- Idempotente. La IA (gratis: Gemini / Groq / OpenRouter ":free" o plantillas)
-- solo deja BORRADORES: status='draft', approved=false y ai_generated=true con
-- el proveedor y modelo usados. Nunca aprueba, programa, publica ni envía.

-- Perfil de cada marca: voz, público, pilares, candados y horarios.
CREATE TABLE IF NOT EXISTS brand_profiles (
  brand_id TEXT PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE,
  voice TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT '',
  pillars JSONB NOT NULL DEFAULT '[]'::jsonb,
  banned_words JSONB NOT NULL DEFAULT '[]'::jsonb,
  required_data JSONB NOT NULL DEFAULT '[]'::jsonb,
  base_hashtags JSONB NOT NULL DEFAULT '[]'::jsonb,
  max_hashtags INT,
  emojis BOOLEAN NOT NULL DEFAULT TRUE,
  business_hours TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'America/Mexico_City',
  posting_windows JSONB NOT NULL DEFAULT '{}'::jsonb,
  frequency JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_disclosure_required BOOLEAN NOT NULL DEFAULT FALSE,
  ai_disclosure_text TEXT NOT NULL DEFAULT 'Contenido creado con apoyo de IA.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cambios al perfil que proponen los agentes: solo Gonzalo los aplica.
CREATE TABLE IF NOT EXISTS brand_profile_proposals (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  proposed JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_by TEXT NOT NULL DEFAULT 'agent',
  ai_generated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);

-- Marca de IA, red objetivo y candados en cada post.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS ai_generated BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS ai_provider TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS ai_model TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS ai_notes TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS target_platform TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS source_post_id TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS guardrail_score INT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS guardrail_issues JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Clasificación de la bandeja y borrador de respuesta hecho con IA.
ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS ai_category TEXT;
ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS ai_priority TEXT;
ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS ai_sentiment TEXT;
ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS ai_triaged_at TIMESTAMPTZ;
ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS draft_reply_ai BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS ai_provider TEXT;
ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS ai_model TEXT;

-- Registro de corridas del autopiloto (qué se pidió, qué proveedor respondió).
CREATE TABLE IF NOT EXISTS autopilot_runs (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  requested_by TEXT NOT NULL DEFAULT 'owner',
  start_date DATE NOT NULL,
  days INT NOT NULL,
  platforms JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'ok',
  provider TEXT,
  model TEXT,
  drafts_created INT NOT NULL DEFAULT 0,
  post_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  attempts JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS posts_brand_scheduled_idx ON posts (brand_id, scheduled_at);
CREATE INDEX IF NOT EXISTS autopilot_runs_brand_idx ON autopilot_runs (brand_id, created_at DESC);

-- Marcas iniciales de Gonzalo (se crean también desde la UI).
INSERT INTO brands (id, name, slug, color, description) VALUES
  ('brand-ndg', 'ndg studio', 'ndg-studio', '#c08a4b', 'Agencia web, SEO e IA en Guadalajara/Zapopan.'),
  ('brand-propmatch', 'PropMatch', 'propmatch', '#1f6f7a', 'Proptech — PropMatch SA de CV.'),
  ('brand-finple', 'Finple', 'finple', '#1f8a70', 'Fintech de educación financiera gamificada.'),
  ('brand-personal', 'Gonzalo Acuña', 'gonzalo-acuna', '#b07d2a', 'Marca personal — conferencista.')
ON CONFLICT (id) DO NOTHING;

-- Avisos push de la app instalable (Web Push / VAPID). Una fila por navegador
-- o teléfono de una persona; se borra sola si la persona se elimina o si el
-- servicio de push reporta la suscripción caducada (404/410).
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id);

-- Último aviso de borradores por marca: freno para no avisar de más.
CREATE TABLE IF NOT EXISTS push_brand_notices (
  brand_id TEXT PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE,
  last_sent_at TIMESTAMPTZ NOT NULL
);
