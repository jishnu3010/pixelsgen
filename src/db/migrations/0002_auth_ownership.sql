-- 0002_auth_ownership.sql
-- Safe additive migration for existing PixelForge databases:
-- adds users/sessions and user_id ownership on creations/jobs without dropping data.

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

-- Legacy rows are owned by a reserved local-migration user; they are never visible to
-- any newly registered user (all new user IDs are random UUIDs).
-- Password hash is not a valid scrypt hash, so nobody can authenticate as this account.
INSERT INTO users (id, email, name, password_hash)
VALUES (
  '00000000-0000-4000-8000-000000000000',
  'legacy@pixelsgen.invalid',
  'Legacy workspace',
  'disabled'
)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE creations ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS user_id uuid;

UPDATE creations SET user_id = '00000000-0000-4000-8000-000000000000'
WHERE user_id IS NULL;
UPDATE jobs SET user_id = '00000000-0000-4000-8000-000000000000'
WHERE user_id IS NULL;

ALTER TABLE creations ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE jobs ALTER COLUMN user_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'creations_user_id_fkey'
  ) THEN
    ALTER TABLE creations
      ADD CONSTRAINT creations_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'jobs_user_id_fkey'
  ) THEN
    ALTER TABLE jobs
      ADD CONSTRAINT jobs_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS creations_user_id_idx ON creations (user_id);
CREATE INDEX IF NOT EXISTS creations_created_at_idx ON creations (created_at);
CREATE INDEX IF NOT EXISTS creations_user_fav_idx ON creations (user_id, favorite);
CREATE INDEX IF NOT EXISTS jobs_user_id_idx ON jobs (user_id);
CREATE INDEX IF NOT EXISTS jobs_created_at_idx ON jobs (created_at);
