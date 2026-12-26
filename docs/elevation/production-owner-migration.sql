-- Production elevation additive migration; owner SQL editor only.
-- Reviewed delta SHA256: 39dfcf14e8a1f5b4ee10bdd10a4cc3d0425d89a7f44f54c95cab1fdd381f8f5a
-- Exact console: mypromises-production / production / neondb / Primary.
-- Verify Vercel runtime endpoint binding independently before applying.
BEGIN; SET LOCAL search_path=public,pg_catalog; SET LOCAL lock_timeout='4s'; SET LOCAL statement_timeout='35s';
DO $lock$ BEGIN IF NOT pg_try_advisory_xact_lock(872344739) THEN RAISE EXCEPTION 'Migration lock unavailable'; END IF; END $lock$;
DO $guard$ BEGIN IF NOT COALESCE((SELECT
current_database()='neondb' AND current_user='neondb_owner'
AND session_user=current_user
AND to_regclass('public.promises_entries') IS NOT NULL
AND to_regclass('public.promises_profiles') IS NOT NULL
AND to_regprocedure('public.promises_prevent_recreation()') IS NOT NULL
AND to_regprocedure('public.promises_live_relay(text,uuid)') IS NOT NULL
AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='promises_runtime' AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
AND NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname LIKE 'promises_%' AND c.relowner<>current_user::regrole)),false) THEN RAISE EXCEPTION 'Production DB ownership/preflight failed'; END IF; END $guard$;
DO $country$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='promises_profiles'::regclass AND conname='promises_profile_country') THEN
    ALTER TABLE promises_profiles ADD CONSTRAINT promises_profile_country CHECK (
      NOT (profile ? 'country') OR profile->'country'='null'::jsonb OR
      (jsonb_typeof(profile->'country')='string' AND profile->>'country' IN ('AD','AE','AF','AG','AI','AL','AM','AO','AQ','AR','AS','AT','AU','AW','AX','AZ','BA','BB','BD','BE','BF','BG','BH','BI','BJ','BL','BM','BN','BO','BQ','BR','BS','BT','BV','BW','BY','BZ','CA','CC','CD','CF','CG','CH','CI','CK','CL','CM','CN','CO','CR','CU','CV','CW','CX','CY','CZ','DE','DJ','DK','DM','DO','DZ','EC','EE','EG','EH','ER','ES','ET','FI','FJ','FK','FM','FO','FR','GA','GB','GD','GE','GF','GG','GH','GI','GL','GM','GN','GP','GQ','GR','GS','GT','GU','GW','GY','HK','HM','HN','HR','HT','HU','ID','IE','IL','IM','IN','IO','IQ','IR','IS','IT','JE','JM','JO','JP','KE','KG','KH','KI','KM','KN','KP','KR','KW','KY','KZ','LA','LB','LC','LI','LK','LR','LS','LT','LU','LV','LY','MA','MC','MD','ME','MF','MG','MH','MK','ML','MM','MN','MO','MP','MQ','MR','MS','MT','MU','MV','MW','MX','MY','MZ','NA','NC','NE','NF','NG','NI','NL','NO','NP','NR','NU','NZ','OM','PA','PE','PF','PG','PH','PK','PL','PM','PN','PR','PS','PT','PW','PY','QA','RE','RO','RS','RU','RW','SA','SB','SC','SD','SE','SG','SH','SI','SJ','SK','SL','SM','SN','SO','SR','SS','ST','SV','SX','SY','SZ','TC','TD','TF','TG','TH','TJ','TK','TL','TM','TN','TO','TR','TT','TV','TW','TZ','UA','UG','UM','US','UY','UZ','VA','VC','VE','VG','VI','VN','VU','WF','WS','YE','YT','ZA','ZM','ZW'))
    );
  END IF;
END $country$;
CREATE OR REPLACE FUNCTION public.promises_live_relay(op text, stream uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $relay$
DECLARE
  room text:=current_setting('app.room_code',true);
  uid text:=nullif(current_setting('app.user_id',true),'');
  stage public.promises_live_sessions%ROWTYPE;
  revoked jsonb;
BEGIN
  SELECT * INTO stage FROM public.promises_live_sessions
    WHERE code=room AND ended_at IS NULL AND expires_at>clock_timestamp()
      AND (starts_at IS NULL OR starts_at<=clock_timestamp()) FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"error":"ended"}'; END IF;
  IF op='relayProbe' THEN
    IF uid IS NOT NULL OR stream IS NULL OR stream IS DISTINCT FROM stage.relay_stream
      OR stage.relay_phone_until<=clock_timestamp()
      THEN RETURN '{"error":"forbidden"}'; END IF;
    IF stage.relay_phone_until IS NOT NULL THEN
      UPDATE public.promises_live_sessions SET relay_phone_until=clock_timestamp()+interval '20 seconds' WHERE code=room;
    END IF;
    SELECT coalesce(jsonb_agg(visitor),'[]'::jsonb) INTO revoked FROM public.promises_live_visits
      WHERE code=room AND blocked;
    RETURN jsonb_build_object('active',true,'revoked',revoked);
  END IF;
  IF uid IS DISTINCT FROM stage.owner_id THEN RETURN '{"error":"forbidden"}'; END IF;
  IF op IN ('openRelay','openPhoneRelay') AND stream IS NOT NULL THEN
    IF op='openPhoneRelay' AND (
      (stage.relay_stream IS NOT NULL AND (stage.relay_phone_until IS NULL OR stage.relay_phone_until>clock_timestamp()))
      OR EXISTS(SELECT 1 FROM public.promises_live_audio WHERE code=room AND seen_at>clock_timestamp()-interval '25 seconds')
    ) THEN RETURN '{"error":"busy"}'; END IF;
    UPDATE public.promises_live_sessions SET relay_stream=stream, guest_limit=NULL,
      relay_phone_until=CASE WHEN op='openPhoneRelay' THEN clock_timestamp()+interval '20 seconds' END WHERE code=room;
  ELSIF op='renewPhoneRelay' THEN
    IF stream IS NULL OR stream IS DISTINCT FROM stage.relay_stream OR stage.relay_phone_until IS NULL OR stage.relay_phone_until<=clock_timestamp() THEN RETURN '{"error":"forbidden"}'; END IF;
    UPDATE public.promises_live_sessions SET relay_phone_until=clock_timestamp()+interval '20 seconds' WHERE code=room AND relay_stream=stream;
  ELSIF op='closeRelay' THEN
    UPDATE public.promises_live_sessions SET relay_stream=NULL,relay_phone_until=NULL WHERE code=room
      AND (stream IS NULL OR stream=relay_stream);
    IF stream IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'cleared',FOUND); END IF;
  ELSE RETURN '{"error":"forbidden"}';
  END IF;
  RETURN '{"ok":true}';
END
$relay$;
REVOKE ALL ON FUNCTION public.promises_live_relay(text,uuid) FROM PUBLIC;
ALTER TABLE public.promises_requests DROP CONSTRAINT IF EXISTS promises_requests_route_check;
ALTER TABLE public.promises_requests ADD CONSTRAINT promises_requests_route_check CHECK(route IN
  ('config','account','me','entries','operations','cockpit','ministry','reviews','partners','billing',
   'stripeWebhook','paystackWebhook','live','media','today','todayEditorial','staffMfa','staffMembers','notifications','prayerShares','spiritualState','unknown'));

-- Independently gated in-app notification read state.
-- The event itself remains in its existing account-owned source record.

CREATE TABLE IF NOT EXISTS public.promises_notification_reads (
  owner_id text NOT NULL REFERENCES public.promises_profiles(owner_id) ON DELETE CASCADE,
  event_id text NOT NULL CHECK(event_id ~ '^[a-f0-9]{64}$'),
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,event_id)
);
ALTER TABLE public.promises_notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_notification_reads FROM PUBLIC,promises_runtime;
GRANT SELECT(owner_id,event_id,read_at), INSERT(owner_id,event_id), DELETE ON public.promises_notification_reads TO promises_runtime;
DROP POLICY IF EXISTS notifications_owner ON public.promises_notification_reads;
CREATE POLICY notifications_owner ON public.promises_notification_reads TO promises_runtime
  USING(owner_id=nullif(current_setting('app.user_id',true),''))
  WITH CHECK(owner_id=nullif(current_setting('app.user_id',true),''));

-- Explicit prayer request snapshots. Separate from private on-device prayer
-- notes and from mood sharing. A verified link is the only recipient scope;
-- ending the link or deleting an account cascades the shared snapshots.
CREATE TABLE IF NOT EXISTS public.promises_prayer_shares (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 link_id uuid NOT NULL REFERENCES public.promises_partners(link_id) ON DELETE CASCADE,
 sender text NOT NULL,
 request_key text NOT NULL CHECK(request_key ~ '^[a-zA-Z0-9-]{1,80}$'),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '24 hours'),
 UNIQUE(link_id,sender,request_key)
);
ALTER TABLE public.promises_prayer_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_prayer_shares FROM PUBLIC,promises_runtime;

CREATE OR REPLACE FUNCTION public.promises_prayer_share_list()
RETURNS SETOF jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH expired AS (
   DELETE FROM public.promises_prayer_shares s USING public.promises_partners p
   WHERE p.link_id=s.link_id AND nullif(current_setting('app.user_id',true),'') IN(p.owner_id,p.partner_id)
     AND s.expires_at<=clock_timestamp()
   RETURNING s.id
 ), visible AS (
  SELECT s.*,p.owner_id,p.partner_id,p.display_name,p.partner_name,me.uid
  FROM public.promises_prayer_shares s
  JOIN public.promises_partners p ON p.link_id=s.link_id
  CROSS JOIN (SELECT nullif(current_setting('app.user_id',true),'') AS uid) me
  WHERE me.uid IN(p.owner_id,p.partner_id)
    AND p.verified_at IS NOT NULL AND NOT p.ghost
    AND s.sender IN(p.owner_id,p.partner_id)
    AND s.expires_at>clock_timestamp()
    AND NOT EXISTS (SELECT FROM public.promises_profiles WHERE owner_id IN(p.owner_id,p.partner_id) AND partner_quiet)
    AND NOT EXISTS (SELECT FROM public.promises_partner_blocks WHERE
      (owner_id=p.owner_id AND blocked_id=p.partner_id) OR (owner_id=p.partner_id AND blocked_id=p.owner_id))
 )
 SELECT jsonb_build_object('id',id,'linkId',link_id,'mine',sender=uid,
   'name',CASE WHEN uid=owner_id THEN partner_name ELSE display_name END,
   'requestKey',CASE WHEN sender=uid THEN request_key END,
   'text',body,'sharedAt',created_at,'expiresAt',expires_at)
 FROM visible ORDER BY created_at DESC,id LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.promises_share_prayer(target uuid,request_key text,body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text:=nullif(current_setting('app.user_id',true),'');
 link public.promises_partners%ROWTYPE; answer uuid; stamp timestamptz:=clock_timestamp();
BEGIN
 IF uid IS NULL OR request_key IS NULL OR request_key !~ '^[a-zA-Z0-9-]{1,80}$' OR
    body IS NULL OR char_length(trim(body)) NOT BETWEEN 1 AND 500 THEN RETURN NULL; END IF;
 SELECT * INTO link FROM public.promises_partners WHERE link_id=target
   AND uid IN(owner_id,partner_id) AND verified_at IS NOT NULL AND NOT ghost FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF EXISTS(SELECT FROM public.promises_profiles WHERE owner_id IN(link.owner_id,link.partner_id) AND partner_quiet) OR
    EXISTS(SELECT FROM public.promises_partner_blocks WHERE
      (owner_id=link.owner_id AND blocked_id=link.partner_id) OR (owner_id=link.partner_id AND blocked_id=link.owner_id))
 THEN RETURN NULL; END IF;
 DELETE FROM public.promises_prayer_shares s WHERE s.link_id=target AND s.expires_at<=stamp;
 IF (SELECT count(*) FROM public.promises_prayer_shares s WHERE s.link_id=target AND s.sender=uid
     AND s.request_key<>promises_share_prayer.request_key)>=5 THEN RETURN NULL; END IF;
 INSERT INTO public.promises_prayer_shares(link_id,sender,request_key,body,created_at,expires_at)
 VALUES(target,uid,promises_share_prayer.request_key,trim(promises_share_prayer.body),stamp,stamp+interval '24 hours')
 ON CONFLICT ON CONSTRAINT promises_prayer_shares_link_id_sender_request_key_key DO UPDATE
 SET body=excluded.body,created_at=excluded.created_at,expires_at=excluded.expires_at
 RETURNING id INTO answer;
 RETURN answer;
END; $$;

CREATE OR REPLACE FUNCTION public.promises_revoke_prayer_share(target uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text:=nullif(current_setting('app.user_id',true),'');
BEGIN
 IF uid IS NULL THEN RETURN false; END IF;
 DELETE FROM public.promises_prayer_shares s USING public.promises_partners p
 WHERE s.id=target AND p.link_id=s.link_id AND uid IN(p.owner_id,p.partner_id);
 RETURN FOUND;
END; $$;

CREATE OR REPLACE FUNCTION public.promises_hide_prayer_shares()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.ghost AND NOT OLD.ghost OR NEW.verified_at IS NULL THEN
   DELETE FROM public.promises_prayer_shares WHERE link_id=NEW.link_id;
 END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS promises_hide_prayer_shares ON public.promises_partners;
CREATE TRIGGER promises_hide_prayer_shares AFTER UPDATE OF ghost,verified_at ON public.promises_partners
 FOR EACH ROW EXECUTE FUNCTION public.promises_hide_prayer_shares();
REVOKE ALL ON FUNCTION public.promises_prayer_share_list(),public.promises_share_prayer(uuid,text,text),
 public.promises_revoke_prayer_share(uuid),public.promises_hide_prayer_shares() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_prayer_share_list(),public.promises_share_prayer(uuid,text,text),
 public.promises_revoke_prayer_share(uuid) TO promises_runtime;

-- Optional account-bound backup of private spiritual activity. No user ID or
-- device Focus preferences are accepted from clients. A null payload is a
-- revocation marker preventing stale-device recreation without fresh consent.
CREATE TABLE IF NOT EXISTS public.promises_spiritual_state (
 owner_id text PRIMARY KEY,
 payload jsonb CHECK(payload IS NULL OR (jsonb_typeof(payload)='object' AND octet_length(payload::text)<=100000)),
 revision uuid NOT NULL DEFAULT gen_random_uuid()
);
ALTER TABLE public.promises_spiritual_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_spiritual_state FROM PUBLIC,promises_runtime;
GRANT SELECT,INSERT,UPDATE ON public.promises_spiritual_state TO promises_runtime;
DROP POLICY IF EXISTS promises_spiritual_owner ON public.promises_spiritual_state;
CREATE POLICY promises_spiritual_owner ON public.promises_spiritual_state TO promises_runtime
 USING (owner_id=nullif(current_setting('app.user_id',true),''))
 WITH CHECK (owner_id=nullif(current_setting('app.user_id',true),''));


DROP TRIGGER IF EXISTS promises_prevent_recreation ON public.promises_spiritual_state;
CREATE TRIGGER promises_prevent_recreation BEFORE INSERT OR UPDATE ON public.promises_spiritual_state
FOR EACH ROW EXECUTE FUNCTION public.promises_prevent_recreation(owner_id);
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
    DELETE FROM public.promises_spiritual_state WHERE owner_id=uid;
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
DO $guard$ BEGIN IF NOT COALESCE((SELECT
(SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname LIKE 'promises_%' AND NOT relrowsecurity)=0
AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.promises_profiles'::regclass AND conname='promises_profile_country' AND convalidated)
AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.promises_requests'::regclass AND conname='promises_requests_route_check' AND pg_get_constraintdef(oid) LIKE '%spiritualState%')
AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.promises_spiritual_state'::regclass AND tgname='promises_prevent_recreation' AND tgenabled='O')
AND has_table_privilege('promises_runtime','public.promises_spiritual_state','SELECT')
AND NOT has_table_privilege('promises_runtime','public.promises_prayer_shares','SELECT')
AND has_column_privilege('promises_runtime','public.promises_notification_reads','event_id','SELECT')
AND has_function_privilege('promises_runtime','public.promises_staff_profile_names(jsonb)','EXECUTE')
AND has_function_privilege('promises_runtime','public.promises_share_prayer(uuid,text,text)','EXECUTE')
AND pg_get_functiondef('public.promises_live_relay(text,uuid)'::regprocedure) LIKE '%renewPhoneRelay%'
AND pg_get_functiondef('public.promises_erase_confirm(text)'::regprocedure) LIKE '%DELETE FROM public.promises_spiritual_state%'),false) THEN RAISE EXCEPTION 'Migration readback failed; transaction canceled'; END IF; END $guard$;
COMMIT;
SELECT
(SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname LIKE 'promises_%' AND NOT relrowsecurity)=0
AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.promises_profiles'::regclass AND conname='promises_profile_country' AND convalidated)
AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.promises_requests'::regclass AND conname='promises_requests_route_check' AND pg_get_constraintdef(oid) LIKE '%spiritualState%')
AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.promises_spiritual_state'::regclass AND tgname='promises_prevent_recreation' AND tgenabled='O')
AND has_table_privilege('promises_runtime','public.promises_spiritual_state','SELECT')
AND NOT has_table_privilege('promises_runtime','public.promises_prayer_shares','SELECT')
AND has_column_privilege('promises_runtime','public.promises_notification_reads','event_id','SELECT')
AND has_function_privilege('promises_runtime','public.promises_staff_profile_names(jsonb)','EXECUTE')
AND has_function_privilege('promises_runtime','public.promises_share_prayer(uuid,text,text)','EXECUTE')
AND pg_get_functiondef('public.promises_live_relay(text,uuid)'::regprocedure) LIKE '%renewPhoneRelay%'
AND pg_get_functiondef('public.promises_erase_confirm(text)'::regprocedure) LIKE '%DELETE FROM public.promises_spiritual_state%'
AS ready;
