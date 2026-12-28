-- 0001_init.sql
-- Baseline schema for PIXELSGEN (idempotent). Preserves existing data.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  name text,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS creations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title varchar(200) NOT NULL,
  prompt text NOT NULL,
  negative_prompt text,
  task varchar(40) NOT NULL,
  model varchar(120) NOT NULL,
  style varchar(60),
  width integer NOT NULL,
  height integer NOT NULL,
  quality varchar(20),
  file_path text NOT NULL,
  mime_type varchar(60) NOT NULL,
  favorite boolean NOT NULL DEFAULT false,
  job_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creations_user_id_idx ON creations (user_id);
CREATE INDEX IF NOT EXISTS creations_created_at_idx ON creations (created_at);
CREATE INDEX IF NOT EXISTS creations_user_fav_idx ON creations (user_id, favorite);

CREATE TABLE IF NOT EXISTS jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type varchar(40) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'queued',
  progress integer NOT NULL DEFAULT 0,
  stage varchar(120) NOT NULL DEFAULT 'Queued',
  prompt text,
  interpretation jsonb,
  result_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_user_id_idx ON jobs (user_id);
CREATE INDEX IF NOT EXISTS jobs_created_at_idx ON jobs (created_at);
