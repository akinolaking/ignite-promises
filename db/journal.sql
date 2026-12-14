BEGIN;
ALTER TABLE public.promises_entries DROP CONSTRAINT IF EXISTS promises_entries_reflection_check,
  ADD CONSTRAINT promises_entries_reflection_check CHECK (char_length(reflection) <= 32000);
-- Reading details inherit the existing owner policy, export and account deletion.
ALTER TABLE public.promises_entries ADD COLUMN IF NOT EXISTS context jsonb,
  DROP CONSTRAINT IF EXISTS promises_entries_context_check;
ALTER TABLE public.promises_entries ADD CONSTRAINT promises_entries_context_check
  CHECK (context IS NULL OR (jsonb_typeof(context) = 'object' AND octet_length(context::text) <= 8192));
GRANT SELECT (context), INSERT (context), UPDATE (context)
  ON public.promises_entries TO promises_runtime;
COMMIT;
