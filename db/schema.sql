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
  role TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('owner', 'aprobador', 'editor', 'lector')),
  brand_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  disabled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'editor';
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
CREATE INDEX IF NOT EXISTS login_tokens_email_idx ON login_tokens (email);
CREATE INDEX IF NOT EXISTS login_tokens_expires_idx ON login_tokens (expires_at);

-- Marcas iniciales de Gonzalo (se crean también desde la UI).
INSERT INTO brands (id, name, slug, color, description) VALUES
  ('brand-ndg', 'ndg studio', 'ndg-studio', '#c08a4b', 'Agencia web, SEO e IA en Guadalajara/Zapopan.'),
  ('brand-propmatch', 'PropMatch', 'propmatch', '#1f6f7a', 'Proptech — PropMatch SA de CV.'),
  ('brand-finple', 'Finple', 'finple', '#1f8a70', 'Fintech de educación financiera gamificada.'),
  ('brand-personal', 'Gonzalo Acuña', 'gonzalo-acuna', '#b07d2a', 'Marca personal — conferencista.')
ON CONFLICT (id) DO NOTHING;
