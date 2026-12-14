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
-- Only the invitation and disconnect fields are directly accessible. Recipient
-- details, confirmation codes and time-limited feelings use a scoped projection.
REVOKE UPDATE (ghost, feeling, shared_at) ON public.promises_partners FROM promises_runtime;
ALTER TABLE public.promises_profiles ADD COLUMN IF NOT EXISTS partner_quiet boolean NOT NULL DEFAULT false;
GRANT SELECT (partner_quiet) ON public.promises_profiles TO promises_runtime;
ALTER TABLE public.promises_partners
  ADD COLUMN IF NOT EXISTS link_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS notice_id uuid,
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS verification_code text,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS prepared_hash text,
  ADD COLUMN IF NOT EXISTS prepared_until timestamptz,
  ADD COLUMN IF NOT EXISTS last_confirmation bigint,
  ADD COLUMN IF NOT EXISTS shared_until timestamptz,
  ADD COLUMN IF NOT EXISTS week_until timestamptz,
  ADD COLUMN IF NOT EXISTS moment uuid,
  ADD COLUMN IF NOT EXISTS prayed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS asked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS call_state text CHECK(call_state IN ('requested','proposed','agreed','declined')),
  ADD COLUMN IF NOT EXISTS call_at timestamptz;
GRANT SELECT (link_id,owner_id,partner_id), INSERT (owner_id,display_name,token_hash,expires_at), DELETE
  ON public.promises_partners TO promises_runtime;

-- Preserve accepted links from before independent verification existed. New
-- claims always receive a code, so repeated migrations never activate them.
UPDATE public.promises_partners
  SET verified_at=now(), shared_until=CASE WHEN feeling IS NOT NULL THEN shared_at+interval '24 hours' END,
      moment=CASE WHEN feeling IS NOT NULL THEN gen_random_uuid() END
  WHERE partner_id IS NOT NULL AND verified_at IS NULL AND verification_code IS NULL;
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
-- privacy.sql installs the claims procedure and block checks after this migration.
-- Both issuing a link and accepting one serialize against quiet mode. Locks use
-- a separate namespace from the erasure and directional block barriers.
CREATE OR REPLACE FUNCTION public.promises_partner_join_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.partner_id IS NOT DISTINCT FROM OLD.partner_id THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(least(NEW.owner_id,NEW.partner_id),355));
  IF NEW.partner_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(greatest(NEW.owner_id,NEW.partner_id),355));
  END IF;
  IF EXISTS (SELECT FROM public.promises_profiles WHERE owner_id IN (NEW.owner_id,NEW.partner_id) AND partner_quiet)
    THEN RETURN NULL; END IF;
  IF NEW.partner_id IS NOT NULL THEN
    NEW.verified_at:=NULL;
    NEW.verification_code:=substr(replace(gen_random_uuid()::text,'-',''),1,8);
    NEW.expires_at:=clock_timestamp()+interval '24 hours';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.promises_partner_join_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS promises_partner_join_guard ON public.promises_partners;
CREATE TRIGGER promises_partner_join_guard BEFORE INSERT OR UPDATE OF partner_id ON public.promises_partners
  FOR EACH ROW EXECUTE FUNCTION public.promises_partner_join_guard();

CREATE OR REPLACE FUNCTION public.promises_partner_quiet(enabled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text:=nullif(current_setting('app.user_id',true),'');
BEGIN
  IF uid IS NULL OR enabled IS NULL THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(uid,355));
  INSERT INTO public.promises_profiles(owner_id,partner_quiet) VALUES(uid,enabled)
    ON CONFLICT(owner_id) DO UPDATE SET partner_quiet=excluded.partner_quiet;
  IF enabled THEN
    DELETE FROM public.promises_partners WHERE uid IN(owner_id,partner_id);
  END IF;
  RETURN true;
END; $$;

CREATE OR REPLACE FUNCTION public.promises_partner_decline(digest text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text:=nullif(current_setting('app.user_id',true),'');
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  DELETE FROM public.promises_partners WHERE token_hash=digest AND owner_id<>uid
    AND partner_id IS NULL AND expires_at>clock_timestamp();
  RETURN FOUND;
END; $$;

-- No account identifiers, transcript, note, coordinates, or phone number
-- are returned. The joining friend alone can see the confirmation code.
CREATE OR REPLACE FUNCTION public.promises_partner_links()
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH mine AS (
    SELECT p.*, owner_id=uid AS own,
      coalesce(verified_at IS NOT NULL AND NOT ghost AND shared_until>now(),false) AS active
      FROM public.promises_partners p
      CROSS JOIN (SELECT nullif(current_setting('app.user_id',true),'') AS uid) me
      WHERE uid IN(owner_id,partner_id)
  )
  SELECT jsonb_build_object(
    'owner',own,'linkId',link_id,'name',CASE WHEN own THEN partner_name ELSE display_name END,
    'pending',partner_id IS NULL,'expiresAt',expires_at,
    'unverified',partner_id IS NOT NULL AND verified_at IS NULL,
    'verificationCode',CASE WHEN NOT own AND expires_at>now() THEN verification_code END,
    'ghost',ghost AND verified_at IS NOT NULL,
    'noticeId',CASE WHEN verified_at IS NOT NULL AND ghost THEN notice_id END,
    'seenAt',CASE WHEN verified_at IS NOT NULL AND ghost THEN acknowledged_at END,
    'feeling',CASE WHEN active THEN feeling END,
    'sharedAt',CASE WHEN active OR ghost AND verified_at IS NOT NULL THEN shared_at END,
    'sharedUntil',CASE WHEN active THEN shared_until END,
    'weekUntil',CASE WHEN own AND NOT ghost AND week_until>now() THEN week_until END,
    'moment',CASE WHEN active THEN moment END,
    'prayed',active AND prayed,'asked',active AND asked,
    'callState',CASE WHEN active THEN call_state END,
    'callAt',CASE WHEN active THEN call_at END
  ) FROM mine ORDER BY own DESC,shared_at DESC NULLS LAST,link_id LIMIT 101;
$$;

-- Mutation authority is rechecked inside the lock. Older confirmations,
-- replies to a replaced feeling and commands arriving after a block fail closed.
CREATE OR REPLACE FUNCTION public.promises_partner_command(
  act text, target uuid, proof text, label text, confirmed bigint, scope text, event_id uuid, proposed timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text:=nullif(current_setting('app.user_id',true),'');
  link public.promises_partners%ROWTYPE; stamp timestamptz; own boolean;
BEGIN
  IF uid IS NULL OR target IS NULL THEN RETURN false; END IF;
  SELECT * INTO link FROM public.promises_partners
   WHERE link_id=target AND partner_id IS NOT NULL AND uid IN(owner_id,partner_id) FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  stamp:=clock_timestamp(); own:=link.owner_id=uid;
  IF act='verify' AND own AND link.verified_at IS NULL AND link.expires_at>stamp
      AND proof=link.verification_code THEN
    UPDATE public.promises_partners SET verification_code=NULL,verified_at=stamp,ghost=false,feeling=NULL,shared_at=NULL
      WHERE link_id=target;
    RETURN true;
  END IF;
  IF link.verified_at IS NULL THEN RETURN false; END IF;
  IF own AND act IN ('ghost','visible','clear','revoke') THEN
    IF act='visible' AND NOT link.ghost OR act='ghost' AND link.ghost THEN RETURN false; END IF;
    UPDATE public.promises_partners SET
      ghost=CASE WHEN act IN ('ghost','visible') THEN act='ghost' ELSE ghost END,
      feeling=NULL, shared_at=CASE WHEN act='ghost' OR (ghost AND act<>'visible') THEN stamp END,
      shared_until=NULL, moment=NULL,prepared_hash=NULL,prepared_until=NULL,
      week_until=CASE WHEN act='clear' THEN week_until END,
      last_confirmation=greatest(last_confirmation, floor(extract(epoch FROM stamp)*1000)::bigint),
      prayed=false,asked=false,call_state=NULL,call_at=NULL
      WHERE link_id=target;
    RETURN true;
  END IF;
  IF link.ghost THEN RETURN false; END IF;
  IF act IN ('prepare','share') AND own AND proof ~ '^[a-f0-9]{64}$' AND
      confirmed BETWEEN extract(epoch FROM stamp)*1000-900000 AND extract(epoch FROM stamp)*1000+30000
      AND confirmed>=floor(extract(epoch FROM link.verified_at)*1000)
      AND confirmed>coalesce(link.last_confirmation,0) AND scope IN ('once','week','continue') THEN
    IF scope='continue' AND (link.week_until IS NULL OR link.week_until<=stamp) THEN RETURN false; END IF;
    IF act='prepare' THEN
      UPDATE public.promises_partners SET prepared_hash=proof,prepared_until=stamp+interval '2 minutes'
        WHERE link_id=target;
      RETURN true;
    ELSIF proof=link.prepared_hash AND link.prepared_until>stamp AND label IS NOT NULL THEN
      UPDATE public.promises_partners SET prepared_hash=NULL,prepared_until=NULL,last_confirmation=confirmed,
        shared_at=stamp,week_until=CASE scope WHEN 'week' THEN stamp+interval '7 days' WHEN 'continue' THEN week_until END,
        shared_until=CASE WHEN scope='continue' THEN least(week_until,stamp+interval '24 hours') ELSE stamp+interval '24 hours' END,
        moment=gen_random_uuid(),feeling=label,prayed=false,asked=false,call_state=NULL,call_at=NULL
        WHERE link_id=target;
      RETURN true;
    END IF;
    RETURN false;
  END IF;
  IF link.shared_until IS NULL OR link.shared_until<=stamp OR event_id IS NULL OR event_id IS DISTINCT FROM link.moment THEN
    RETURN false;
  END IF;
  IF NOT own AND act='pray' AND NOT link.prayed THEN
    UPDATE public.promises_partners SET prayed=true WHERE link_id=target;
  ELSIF NOT own AND act='check' AND NOT link.asked THEN
    UPDATE public.promises_partners SET asked=true WHERE link_id=target;
  ELSIF NOT own AND act='call' AND link.call_state IS NULL THEN
    UPDATE public.promises_partners SET call_state='requested' WHERE link_id=target;
  ELSIF own AND act='reschedule' AND link.call_state='requested'
      AND proposed BETWEEN stamp+interval '1 minute' AND link.shared_until THEN
    UPDATE public.promises_partners SET call_state='proposed',call_at=proposed WHERE link_id=target;
  ELSIF act IN ('acceptCall','declineCall') AND
        ((own AND link.call_state='requested') OR (NOT own AND link.call_state='proposed' AND link.call_at>stamp)) THEN
    UPDATE public.promises_partners SET call_state=CASE WHEN act='acceptCall' THEN 'agreed' ELSE 'declined' END,
      call_at=CASE WHEN act='acceptCall' THEN coalesce(call_at,stamp) END WHERE link_id=target;
  ELSE RETURN false; END IF;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.promises_partner_quiet(boolean), public.promises_partner_decline(text),
  public.promises_partner_links(),public.promises_partner_command(text,uuid,text,text,bigint,text,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_partner_quiet(boolean), public.promises_partner_decline(text),
  public.promises_partner_links(),public.promises_partner_command(text,uuid,text,text,bigint,text,uuid,timestamptz) TO promises_runtime;
COMMIT;
