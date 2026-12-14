-- Run as the schema owner before production.sql. Reapplying is safe.
BEGIN;
CREATE TABLE IF NOT EXISTS promises_live_sessions (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{6}$'),
  owner_id text NOT NULL,
  request_key text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  mood_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '3 hours',
  ended_at timestamptz,
  UNIQUE (owner_id, request_key)
);
CREATE INDEX IF NOT EXISTS promises_live_expiry ON promises_live_sessions (expires_at);
CREATE TABLE IF NOT EXISTS promises_live_themes (
  code text NOT NULL REFERENCES promises_live_sessions(code) ON DELETE CASCADE,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  theme text NOT NULL CHECK (theme IN ('peace','hope','comfort','strength','gratitude','guidance')),
  PRIMARY KEY (code, token_hash)
);
REVOKE ALL ON promises_live_sessions, promises_live_themes FROM PUBLIC;
ALTER TABLE promises_live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE promises_live_themes ENABLE ROW LEVEL SECURITY;
COMMIT;

-- The application clears responses at host close, denies reads on expiry and
-- purges the host’s own expired sessions on creation. Schedule as owner for all hosts
-- DELETE FROM promises_live_sessions WHERE expires_at <= now();
