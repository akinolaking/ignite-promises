BEGIN;
CREATE TABLE IF NOT EXISTS public.promises_partners (
  owner_id text PRIMARY KEY,
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 50),
  partner_id text CHECK (partner_id <> owner_id),
  partner_name text CHECK (length(partner_name) BETWEEN 1 AND 50),
  token_hash text UNIQUE,
  expires_at timestamptz NOT NULL,
  ghost boolean NOT NULL DEFAULT false,
  feeling text CHECK (length(feeling) BETWEEN 1 AND 32),
  shared_at timestamptz,
  CHECK ((partner_id IS NULL AND token_hash IS NOT NULL AND partner_name IS NULL)
    OR (partner_id IS NOT NULL AND token_hash IS NULL AND partner_name IS NOT NULL))
);
ALTER TABLE public.promises_partners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_partners FROM PUBLIC, promises_runtime;
GRANT SELECT, INSERT, DELETE, UPDATE (ghost, feeling, shared_at) ON public.promises_partners TO promises_runtime;
DROP POLICY IF EXISTS promises_partner_visible ON public.promises_partners;
CREATE POLICY promises_partner_visible ON public.promises_partners FOR SELECT TO promises_runtime
  USING (current_setting('app.user_id', true) IN (owner_id,partner_id));
DROP POLICY IF EXISTS promises_partner_new ON public.promises_partners;
CREATE POLICY promises_partner_new ON public.promises_partners FOR INSERT TO promises_runtime
  WITH CHECK (owner_id = current_setting('app.user_id', true) AND partner_id IS NULL AND feeling IS NULL AND NOT ghost);
DROP POLICY IF EXISTS promises_partner_change ON public.promises_partners;
CREATE POLICY promises_partner_change ON public.promises_partners FOR UPDATE TO promises_runtime
  USING (owner_id = current_setting('app.user_id', true) AND partner_id IS NOT NULL)
  WITH CHECK (owner_id = current_setting('app.user_id', true));
DROP POLICY IF EXISTS promises_partner_stop ON public.promises_partners;
CREATE POLICY promises_partner_stop ON public.promises_partners FOR DELETE TO promises_runtime
  USING (current_setting('app.user_id', true) IN (owner_id,partner_id));
-- Claim atomically. A recipient cannot enumerate unclaimed invitations or
-- substitute a different Clerk ID. No journal data is exposed through this function.
CREATE OR REPLACE FUNCTION public.promises_accept_partner(digest text, label text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text := nullif(current_setting('app.user_id',true),'');
BEGIN
  IF uid IS NULL OR digest !~ '^[0-9a-f]{64}$' OR label IS NULL THEN RETURN false; END IF;
  UPDATE public.promises_partners SET partner_id=uid, partner_name=label, token_hash=NULL
    WHERE token_hash=digest AND owner_id<>uid AND partner_id IS NULL AND expires_at>now();
  RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION public.promises_accept_partner(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_accept_partner(text,text) TO promises_runtime;
COMMIT;
