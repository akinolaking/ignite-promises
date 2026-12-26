-- Run last, after the other modules. The app role can never read erasure proofs
-- or insert arbitrary blocks. Each procedure uses its transaction's own user.
BEGIN;
ALTER TABLE public.promises_partners
  ADD COLUMN IF NOT EXISTS link_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS notice_id uuid,
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS promises_partner_link ON public.promises_partners(link_id);
UPDATE public.promises_partners SET notice_id=gen_random_uuid() WHERE ghost AND notice_id IS NULL;

CREATE TABLE IF NOT EXISTS public.promises_partner_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  blocked_id text NOT NULL CHECK(owner_id<>blocked_id),
  label text NOT NULL CHECK(length(label) BETWEEN 1 AND 50),
  blocked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, blocked_id)
);
ALTER TABLE public.promises_partner_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_partner_blocks FROM PUBLIC, promises_runtime;
GRANT SELECT(id,owner_id,label,blocked_at), DELETE ON public.promises_partner_blocks TO promises_runtime;
DROP POLICY IF EXISTS promises_block_owner ON public.promises_partner_blocks;
CREATE POLICY promises_block_owner ON public.promises_partner_blocks TO promises_runtime
  USING (owner_id=nullif(current_setting('app.user_id',true),''));

-- Serialise changes for each pair. A fresh invitation can never override a
-- block in either direction. Only the blocker can revoke their own block.
CREATE OR REPLACE FUNCTION public.promises_accept_partner(digest text, label text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text := nullif(current_setting('app.user_id',true),''); host text;
BEGIN
  IF uid IS NULL OR digest !~ '^[0-9a-f]{64}$' OR label IS NULL THEN RETURN false; END IF;
  SELECT owner_id INTO host FROM public.promises_partners WHERE token_hash=digest AND owner_id<>uid;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(least(uid,host)||':'||greatest(uid,host),354));
  IF EXISTS(SELECT FROM public.promises_partner_blocks WHERE
    (owner_id=uid AND blocked_id=host) OR (owner_id=host AND blocked_id=uid))
    THEN RETURN false; END IF;
  UPDATE public.promises_partners SET partner_id=uid, partner_name=label, token_hash=NULL
    WHERE token_hash=digest AND owner_id=host AND partner_id IS NULL AND expires_at>clock_timestamp();
  RETURN FOUND;
END; $$;
CREATE OR REPLACE FUNCTION public.promises_block_partner(link uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text := nullif(current_setting('app.user_id',true),''); other_id text; nickname text;
BEGIN
  SELECT CASE WHEN owner_id=uid THEN partner_id ELSE owner_id END,
         CASE WHEN owner_id=uid THEN partner_name ELSE display_name END INTO other_id,nickname
    FROM public.promises_partners WHERE link_id=link AND uid IN(owner_id,partner_id) AND partner_id IS NOT NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(least(uid,other_id)||':'||greatest(uid,other_id),354));
  PERFORM 1 FROM public.promises_partners WHERE link_id=link FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.promises_partner_blocks(owner_id,blocked_id,label) VALUES(uid,other_id,nickname)
    ON CONFLICT DO NOTHING;
  DELETE FROM public.promises_partners
    WHERE (owner_id=uid AND partner_id=other_id) OR (owner_id=other_id AND partner_id=uid);
  RETURN true;
END; $$;
CREATE OR REPLACE FUNCTION public.promises_partner_notice()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.ghost IS DISTINCT FROM OLD.ghost THEN
    NEW.notice_id:=CASE WHEN NEW.ghost THEN gen_random_uuid() END;
    NEW.acknowledged_at:=NULL;
    NEW.feeling:=NULL;
  END IF;
  IF NEW.ghost THEN NEW.feeling:=NULL; END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS promises_partner_notice ON public.promises_partners;
CREATE TRIGGER promises_partner_notice BEFORE UPDATE ON public.promises_partners
  FOR EACH ROW EXECUTE FUNCTION public.promises_partner_notice();
CREATE OR REPLACE FUNCTION public.promises_ack_partner(notice uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE public.promises_partners SET acknowledged_at=coalesce(acknowledged_at,clock_timestamp())
    WHERE ghost AND notice_id=notice AND partner_id=nullif(current_setting('app.user_id',true),'');
  RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION public.promises_partner_notice() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.promises_accept_partner(text,text),public.promises_block_partner(uuid),
  public.promises_ack_partner(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_accept_partner(text,text),public.promises_block_partner(uuid),
  public.promises_ack_partner(uuid) TO promises_runtime;

-- A one-time, session-bound challenge and a minimal write barrier for any
-- in-flight updates or a temporary Clerk outage after committing erasure.
CREATE TABLE IF NOT EXISTS public.promises_erasure (
  subject bytea PRIMARY KEY CHECK(octet_length(subject)=32),
  proof text CHECK(proof ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz,
  erased_at timestamptz
);
ALTER TABLE public.promises_erasure ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_erasure FROM PUBLIC, promises_runtime;

-- Billing uses FORCE RLS, including for the schema owner. Only the owner
-- executing erasure may unlink receipts for this transaction's account.
DO $policies$
DECLARE rel text;
BEGIN
  FOREACH rel IN ARRAY ARRAY['promises_test_checkouts','promises_test_billing_events',
      'promises_paid_checkouts','promises_paid_billing_events'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS promises_owner_erase ON public.%I',rel);
    EXECUTE format('CREATE POLICY promises_owner_erase ON public.%I TO %I
      USING (owner_id IN (nullif(current_setting(''app.user_id'',true),''''),
                          nullif(current_setting(''app.erasure_receipt'',true),'''')))
      WITH CHECK (owner_id LIKE ''retired:%%'' AND owner_id=nullif(current_setting(''app.erasure_receipt'',true),''''))',rel,current_user);
  END LOOP;
END; $policies$;

-- The shared locks below prevent a concurrent payment, journal, invitation
-- or admin action from being inserted after the deletion's final scan.
CREATE OR REPLACE FUNCTION public.promises_prevent_recreation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE field text; uid text; fields jsonb:=to_jsonb(NEW);
BEGIN
  FOREACH field IN ARRAY TG_ARGV LOOP
    uid:=fields->>field;
    IF uid LIKE 'user\_%' THEN
      PERFORM pg_advisory_xact_lock_shared(hashtextextended(uid,353));
      IF EXISTS (SELECT FROM public.promises_erasure WHERE subject=sha256(convert_to(uid,'UTF8'))
         AND erased_at IS NOT NULL) THEN
         RAISE EXCEPTION 'Account unavailable';
      END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.promises_prevent_recreation() FROM PUBLIC;
DO $triggers$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('promises_profiles','owner_id'), ('promises_entries','owner_id'),
    ('promises_live_sessions','owner_id'), ('promises_live_delegate','member'),
    ('promises_partners','owner_id,partner_id'), ('promises_partner_blocks','owner_id,blocked_id'),
    ('promises_consents','owner_id'), ('promises_consent_records','owner_id'),
    ('promises_cases','owner_id,recipient'), ('promises_ops_audit','actor_id,subject'),
    ('promises_reviewers','reviewer_id,approved_by'), ('promises_assignments','user_id,approved_by'),
    ('promises_resources','author_id,reviewed_by'), ('promises_escalations','handled_by'),
    ('promises_incidents','opened_by,assigned_to,resolved_by'),
    ('promises_test_checkouts','owner_id'), ('promises_test_billing_events','owner_id'),
    ('promises_paid_checkouts','owner_id'), ('promises_paid_billing_events','owner_id'),
    ('promises_today_follows','owner_id'), ('promises_today_deliveries','owner_id'), ('promises_today_saves','owner_id'),
    ('promises_today_access','owner_id'), ('promises_today_audit','actor_id')
  ) AS list(rel,fields) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS promises_prevent_recreation ON public.%I',item.rel);
    EXECUTE format('CREATE TRIGGER promises_prevent_recreation BEFORE INSERT OR UPDATE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.promises_prevent_recreation(%s)',item.rel,item.fields);
  END LOOP;
END; $triggers$;

CREATE OR REPLACE FUNCTION public.promises_erase_guard(uid text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  IF EXISTS(SELECT FROM public.promises_paid_checkouts
    WHERE owner_id=uid AND state <> 'expired') THEN RETURN 'billing'; END IF;
  IF EXISTS(SELECT FROM public.promises_cases WHERE recipient=uid AND status IN ('open','accepted'))
    OR EXISTS(SELECT FROM public.promises_incidents WHERE assigned_to=uid AND resolved_at IS NULL)
    THEN RETURN 'handover'; END IF;
  RETURN NULL;
END; $$;
REVOKE ALL ON FUNCTION public.promises_erase_guard(text) FROM PUBLIC, promises_runtime;

CREATE OR REPLACE FUNCTION public.promises_erase_request(digest text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text := nullif(current_setting('app.user_id',true),''); guard text; retry boolean;
BEGIN
  IF uid IS NULL OR uid !~ '^user_[A-Za-z0-9_]{1,100}$' OR digest IS NULL OR digest !~ '^[0-9a-f]{64}$'
    THEN RETURN 'expired'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(uid,353));
  guard:=public.promises_erase_guard(uid);
  IF guard IS NOT NULL THEN RETURN guard; END IF;
  INSERT INTO public.promises_erasure(subject,proof,expires_at)
    VALUES(sha256(convert_to(uid,'UTF8')),digest,clock_timestamp()+interval '3 minutes')
    ON CONFLICT(subject) DO UPDATE SET proof=EXCLUDED.proof, expires_at=EXCLUDED.expires_at
    RETURNING erased_at IS NOT NULL INTO retry;
  RETURN CASE WHEN retry THEN 'retry' ELSE 'issued' END;
END; $$;

CREATE OR REPLACE FUNCTION public.promises_erase_confirm(digest text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text := nullif(current_setting('app.user_id',true),''); guard text; retry boolean;
  retired text:='retired:'||gen_random_uuid()::text;
BEGIN
  IF uid IS NULL OR uid !~ '^user_[A-Za-z0-9_]{1,100}$' THEN RETURN 'expired'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(uid,353));
  SELECT erased_at IS NOT NULL INTO retry FROM public.promises_erasure
    WHERE subject=sha256(convert_to(uid,'UTF8')) AND proof=digest AND expires_at>clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN 'expired'; END IF;
  guard:=public.promises_erase_guard(uid);
  IF guard IS NOT NULL THEN RETURN guard; END IF;
  IF NOT retry THEN
    DELETE FROM public.promises_today_follows WHERE owner_id=uid;
    DELETE FROM public.promises_today_deliveries WHERE owner_id=uid;
    DELETE FROM public.promises_today_saves WHERE owner_id=uid;
    UPDATE public.promises_today_contributors SET active=false WHERE id IN(SELECT id FROM public.promises_today_access WHERE owner_id=uid);
    DELETE FROM public.promises_today_access WHERE owner_id=uid;
    UPDATE public.promises_today_audit SET actor_id=retired WHERE actor_id=uid;
    DELETE FROM public.promises_entries WHERE owner_id=uid;
    DELETE FROM public.promises_profiles WHERE owner_id=uid;
    DELETE FROM public.promises_partners WHERE uid IN(owner_id,partner_id);
    DELETE FROM public.promises_partner_blocks WHERE uid IN(owner_id,blocked_id);
    DELETE FROM public.promises_live_delegate WHERE member=uid;
    DELETE FROM public.promises_live_sessions WHERE owner_id=uid;
    DELETE FROM public.promises_consents WHERE owner_id=uid;
    DELETE FROM public.promises_consent_records WHERE owner_id=uid;
    DELETE FROM public.promises_cases WHERE owner_id=uid;
    UPDATE public.promises_cases SET recipient=retired, reply=NULL,
      payload=payload-'recipientName'-'ministry' WHERE recipient=uid;
    DELETE FROM public.promises_assignments WHERE user_id=uid;
    DELETE FROM public.promises_reviewers WHERE reviewer_id=uid;
    DELETE FROM public.promises_resources WHERE author_id=uid;
    UPDATE public.promises_assignments SET approved_by=retired WHERE approved_by=uid;
    UPDATE public.promises_reviewers SET approved_by=retired WHERE approved_by=uid;
    UPDATE public.promises_resources SET reviewed_by=retired WHERE reviewed_by=uid;
    UPDATE public.promises_escalations SET handled_by=retired WHERE handled_by=uid;
    UPDATE public.promises_incidents SET opened_by=retired WHERE opened_by=uid;
    UPDATE public.promises_incidents SET assigned_to=retired WHERE assigned_to=uid;
    UPDATE public.promises_incidents SET resolved_by=retired WHERE resolved_by=uid;
    UPDATE public.promises_ops_audit SET actor_id=retired WHERE actor_id=uid;
    UPDATE public.promises_ops_audit SET subject=retired WHERE subject=uid;
    DELETE FROM public.promises_test_billing_events WHERE owner_id=uid;
    DELETE FROM public.promises_test_checkouts WHERE owner_id=uid;
    PERFORM set_config('app.erasure_receipt',retired,true);
    UPDATE public.promises_paid_billing_events SET owner_id=retired WHERE owner_id=uid;
    UPDATE public.promises_paid_checkouts SET owner_id=retired WHERE owner_id=uid;
    PERFORM set_config('app.erasure_receipt','',true);
  END IF;
  UPDATE public.promises_erasure SET proof=NULL,expires_at=NULL,erased_at=coalesce(erased_at,clock_timestamp())
    WHERE subject=sha256(convert_to(uid,'UTF8'));
  RETURN 'erased';
END; $$;
REVOKE ALL ON FUNCTION public.promises_erase_request(text),public.promises_erase_confirm(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_erase_request(text),public.promises_erase_confirm(text) TO promises_runtime;
-- Staff member directory may retrieve exactly the display names missing from
-- its verified Clerk page. The service has already enforced fresh MFA and
-- recorded members.read. No account settings, journal, or demographic data.
CREATE OR REPLACE FUNCTION public.promises_staff_profile_names(requested jsonb)
RETURNS TABLE(owner_id text,first_name text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF current_setting('app.ops_role',true) IS DISTINCT FROM 'admin'
     OR nullif(current_setting('app.user_id',true),'') IS NULL
     OR jsonb_typeof(requested) IS DISTINCT FROM 'array'
     OR jsonb_array_length(requested)>25
  THEN RETURN; END IF;
  RETURN QUERY SELECT p.owner_id,btrim(p.profile->>'name')
    FROM public.promises_profiles p
    WHERE p.owner_id IN(SELECT jsonb_array_elements_text(requested))
      AND jsonb_typeof(p.profile->'name')='string'
      AND char_length(btrim(p.profile->>'name')) BETWEEN 1 AND 80
      AND p.profile->>'name' !~ '[[:cntrl:]]';
END; $$;
REVOKE ALL ON FUNCTION public.promises_staff_profile_names(jsonb) FROM PUBLIC,promises_runtime;
GRANT EXECUTE ON FUNCTION public.promises_staff_profile_names(jsonb) TO promises_runtime;
COMMIT;
