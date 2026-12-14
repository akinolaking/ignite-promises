BEGIN;
CREATE TABLE IF NOT EXISTS public.promises_throttle (
 digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
 attempts integer NOT NULL DEFAULT 1,
 first_seen timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS promises_throttle_age ON public.promises_throttle(first_seen);
ALTER TABLE public.promises_throttle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_throttle FROM PUBLIC, promises_runtime;
CREATE OR REPLACE FUNCTION public.promises_charge_request(k text, ceiling integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $charge$
DECLARE count_after integer;
BEGIN
  IF k IS NULL OR ceiling IS NULL OR ceiling NOT BETWEEN 1 AND 1000
     OR current_setting('app.user_id', true) IS DISTINCT FROM ('rate:'||k)
  THEN RETURN false; END IF;
  INSERT INTO public.promises_throttle AS bucket(digest) VALUES(k)
    ON CONFLICT (digest) DO UPDATE SET attempts=bucket.attempts+1 WHERE bucket.attempts<=ceiling
    RETURNING attempts INTO count_after;
  IF count_after=1 THEN
    DELETE FROM public.promises_throttle WHERE digest IN
      (SELECT digest FROM public.promises_throttle WHERE first_seen < clock_timestamp()-interval '3 minutes'
         ORDER BY first_seen LIMIT 50 FOR UPDATE SKIP LOCKED);
  END IF;
  RETURN coalesce(count_after<=ceiling,false);
END
$charge$;
REVOKE ALL ON FUNCTION public.promises_charge_request(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_charge_request(text,integer) TO promises_runtime;
COMMIT;
