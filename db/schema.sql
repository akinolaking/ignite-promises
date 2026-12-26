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
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='promises_profiles'::regclass AND conname='promises_profile_country') THEN
    ALTER TABLE promises_profiles ADD CONSTRAINT promises_profile_country CHECK (
      NOT (profile ? 'country') OR profile->'country'='null'::jsonb OR
      (jsonb_typeof(profile->'country')='string' AND profile->>'country' IN ('AD','AE','AF','AG','AI','AL','AM','AO','AQ','AR','AS','AT','AU','AW','AX','AZ','BA','BB','BD','BE','BF','BG','BH','BI','BJ','BL','BM','BN','BO','BQ','BR','BS','BT','BV','BW','BY','BZ','CA','CC','CD','CF','CG','CH','CI','CK','CL','CM','CN','CO','CR','CU','CV','CW','CX','CY','CZ','DE','DJ','DK','DM','DO','DZ','EC','EE','EG','EH','ER','ES','ET','FI','FJ','FK','FM','FO','FR','GA','GB','GD','GE','GF','GG','GH','GI','GL','GM','GN','GP','GQ','GR','GS','GT','GU','GW','GY','HK','HM','HN','HR','HT','HU','ID','IE','IL','IM','IN','IO','IQ','IR','IS','IT','JE','JM','JO','JP','KE','KG','KH','KI','KM','KN','KP','KR','KW','KY','KZ','LA','LB','LC','LI','LK','LR','LS','LT','LU','LV','LY','MA','MC','MD','ME','MF','MG','MH','MK','ML','MM','MN','MO','MP','MQ','MR','MS','MT','MU','MV','MW','MX','MY','MZ','NA','NC','NE','NF','NG','NI','NL','NO','NP','NR','NU','NZ','OM','PA','PE','PF','PG','PH','PK','PL','PM','PN','PR','PS','PT','PW','PY','QA','RE','RO','RS','RU','RW','SA','SB','SC','SD','SE','SG','SH','SI','SJ','SK','SL','SM','SN','SO','SR','SS','ST','SV','SX','SY','SZ','TC','TD','TF','TG','TH','TJ','TK','TL','TM','TN','TO','TR','TT','TV','TW','TZ','UA','UG','UM','US','UY','UZ','VA','VC','VE','VG','VI','VN','VU','WF','WS','YE','YT','ZA','ZM','ZW'))
    );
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
