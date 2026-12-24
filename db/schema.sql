-- Apply to the Neon branch for the matching Vercel environment.
BEGIN;
CREATE TABLE IF NOT EXISTS promises_profiles (
  owner_id text PRIMARY KEY,
  profile jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(profile) = 'object')
);
-- Optional keys keep existing profile records and older partial settings writes
-- compatible. The values remain in the owner-scoped JSON, never a public table.
DO $profile_fields$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid = 'promises_profiles'::regclass AND conname = 'promises_profile_details') THEN
    ALTER TABLE promises_profiles ADD CONSTRAINT promises_profile_details CHECK (
      (NOT (profile ? 'age') OR (
        jsonb_typeof(profile->'age') = 'number'
        AND profile->>'age' ~ '^([1-9]|[1-9][0-9]|1[01][0-9]|120)$'
      )) AND (NOT (profile ? 'gender') OR (
        jsonb_typeof(profile->'gender') = 'string'
        AND profile->>'gender' IN ('male', 'female', 'undisclosed')
      ))
    );
  END IF;
  -- Existing profiles remain readable until their owner completes setup.
  -- NOT VALID still enforces the minimum on new rows and updated profiles.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid = 'promises_profiles'::regclass AND conname = 'promises_profile_min_age') THEN
    ALTER TABLE promises_profiles ADD CONSTRAINT promises_profile_min_age CHECK (
      NOT (profile ? 'age') OR profile->>'age' ~ '^(1[6-9]|[2-9][0-9]|1[01][0-9]|120)$'
    ) NOT VALID;
  END IF;
END
$profile_fields$;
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
