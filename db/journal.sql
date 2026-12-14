BEGIN;
ALTER TABLE public.promises_entries DROP CONSTRAINT IF EXISTS promises_entries_reflection_check,
  ADD CONSTRAINT promises_entries_reflection_check CHECK (char_length(reflection) <= 32000);
COMMIT;
