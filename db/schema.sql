-- Apply to the Neon branch for the matching Vercel environment.
BEGIN;
CREATE TABLE IF NOT EXISTS promises_profiles (
  owner_id text PRIMARY KEY,
  profile jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(profile) = 'object')
);
CREATE TABLE IF NOT EXISTS promises_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  day date NOT NULL,
  mood_id text NOT NULL,
  ref text NOT NULL,
  reflection text NOT NULL DEFAULT '' CHECK (char_length(reflection) <= 32000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, day)
);
ALTER TABLE promises_entries ADD COLUMN IF NOT EXISTS context jsonb
  CONSTRAINT promises_entries_context_check CHECK (
    context IS NULL OR (jsonb_typeof(context) = 'object' AND octet_length(context::text) <= 8192)
  );
REVOKE ALL ON promises_profiles, promises_entries FROM PUBLIC;
ALTER TABLE promises_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE promises_entries ENABLE ROW LEVEL SECURITY;
COMMIT;
