-- Install as the same owner after schema.sql, live.sql and production.sql.
-- The server assigns an operations role only after verifying the account and MFA.
BEGIN;
CREATE TABLE IF NOT EXISTS public.promises_consents (
  owner_id text PRIMARY KEY, version text NOT NULL, training boolean NOT NULL DEFAULT false,
  accepted_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
-- Each acceptance or withdrawal retains the exact document version and choices.
CREATE TABLE IF NOT EXISTS public.promises_consent_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id text NOT NULL,
  version text NOT NULL, training boolean NOT NULL,
  terms boolean NOT NULL CHECK (terms), privacy boolean NOT NULL CHECK (privacy),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.promises_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL, request_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('care','report')),
  recipient text,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 16384),
  reply text CHECK (char_length(reply) BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id,request_id),
  CHECK ((kind = 'care' AND recipient IS NOT NULL AND recipient <> owner_id
          AND status IN ('open','accepted','responded','withdrawn','closed'))
      OR (kind = 'report' AND recipient IS NULL AND reply IS NULL
          AND status IN ('open','flagged','resolved','withdrawn'))),
  CHECK (status <> 'withdrawn' OR (payload = '{}'::jsonb AND reply IS NULL))
);
ALTER TABLE public.promises_cases ADD COLUMN IF NOT EXISTS turns jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK(jsonb_typeof(turns)='array' AND jsonb_array_length(turns)<=3 AND octet_length(turns::text)<=65536);
-- Erasure, reassignment and withdrawal must also clear the prior turns.
CREATE OR REPLACE FUNCTION public.promises_clear_turns() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.status='withdrawn' OR OLD.recipient IS DISTINCT FROM NEW.recipient THEN NEW.turns:='[]'::jsonb; END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.promises_clear_turns() FROM PUBLIC;
DROP TRIGGER IF EXISTS promises_clear_turns ON public.promises_cases;
CREATE TRIGGER promises_clear_turns BEFORE UPDATE ON public.promises_cases FOR EACH ROW EXECUTE FUNCTION public.promises_clear_turns();
CREATE INDEX IF NOT EXISTS promises_case_inbox ON public.promises_cases (recipient, status, created_at);
CREATE INDEX IF NOT EXISTS promises_case_owner ON public.promises_cases (owner_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.promises_ops_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','reviewer','minister')),
  event text NOT NULL CHECK (event IN ('reports.read','reports.flagged','reports.resolved',
    'room.stopped','reviewer.granted','reviewer.revoked','care.accepted','care.read','care.responded','care.closed')),
  subject text, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS promises_ops_at ON public.promises_ops_audit (at DESC);
CREATE TABLE IF NOT EXISTS public.promises_reviewers (
  reviewer_id text PRIMARY KEY, approved_by text NOT NULL, expires_at timestamptz NOT NULL,
  CHECK (reviewer_id <> approved_by)
);
REVOKE ALL ON public.promises_consents, public.promises_consent_records, public.promises_cases,
  public.promises_ops_audit, public.promises_reviewers FROM PUBLIC, promises_runtime;
GRANT SELECT, INSERT, UPDATE(version, training, accepted_at, updated_at) ON public.promises_consents TO promises_runtime;
GRANT INSERT ON public.promises_consent_records TO promises_runtime;
GRANT SELECT, INSERT, UPDATE(status, reply, payload, updated_at) ON public.promises_cases TO promises_runtime;
GRANT SELECT, INSERT(actor_id, role, event, subject) ON public.promises_ops_audit TO promises_runtime;
GRANT SELECT, DELETE ON public.promises_reviewers TO promises_runtime;
ALTER TABLE public.promises_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_ops_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_reviewers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS consent_self ON public.promises_consents;
CREATE POLICY consent_self ON public.promises_consents TO promises_runtime
 USING (owner_id = nullif(current_setting('app.user_id',true),''))
 WITH CHECK (owner_id = nullif(current_setting('app.user_id',true),''));
DROP POLICY IF EXISTS consent_append ON public.promises_consent_records;
CREATE POLICY consent_append ON public.promises_consent_records FOR INSERT TO promises_runtime
 WITH CHECK (owner_id = nullif(current_setting('app.user_id',true),''));

DROP POLICY IF EXISTS case_owner ON public.promises_cases;
CREATE POLICY case_owner ON public.promises_cases FOR SELECT TO promises_runtime USING (
  current_setting('app.ops_role',true) = 'member' AND owner_id = nullif(current_setting('app.user_id',true),''));
DROP POLICY IF EXISTS case_open ON public.promises_cases;
CREATE POLICY case_open ON public.promises_cases FOR INSERT TO promises_runtime WITH CHECK (
  current_setting('app.ops_role',true) = 'member' AND owner_id = nullif(current_setting('app.user_id',true),'')
  AND status = 'open' AND reply IS NULL);
DROP POLICY IF EXISTS case_withdraw ON public.promises_cases;
CREATE POLICY case_withdraw ON public.promises_cases FOR UPDATE TO promises_runtime USING (
  current_setting('app.ops_role',true) = 'member' AND owner_id = nullif(current_setting('app.user_id',true),''))
  WITH CHECK (current_setting('app.ops_role',true) = 'member' AND owner_id = nullif(current_setting('app.user_id',true),'')
    AND status = 'withdrawn' AND payload = '{}'::jsonb AND reply IS NULL);
DROP POLICY IF EXISTS case_assigned_read ON public.promises_cases;
CREATE POLICY case_assigned_read ON public.promises_cases FOR SELECT TO promises_runtime USING (
  (current_setting('app.ops_role',true) = 'reviewer' AND kind = 'report'
    AND owner_id <> current_setting('app.user_id',true) AND status <> 'withdrawn'
    AND (NOT (payload ? 'appealed') OR payload->>'appealed' IS DISTINCT FROM
         encode(sha256(convert_to(id::text||current_setting('app.user_id',true),'UTF8')),'hex')))
  OR (current_setting('app.ops_role',true) = 'minister' AND kind = 'care'
    AND recipient = nullif(current_setting('app.user_id',true),'') AND status IN ('open','accepted','responded','closed') AND NOT (payload ? 'concern')));
DROP POLICY IF EXISTS case_assigned_change ON public.promises_cases;
CREATE POLICY case_assigned_change ON public.promises_cases FOR UPDATE TO promises_runtime USING (
  (current_setting('app.ops_role',true) = 'reviewer' AND kind = 'report'
    AND owner_id <> current_setting('app.user_id',true) AND status IN ('open','flagged')
    AND payload->>'appealed' IS DISTINCT FROM encode(sha256(convert_to(id::text||current_setting('app.user_id',true),'UTF8')),'hex'))
  OR (current_setting('app.ops_role',true) = 'minister' AND kind = 'care'
    AND recipient = nullif(current_setting('app.user_id',true),'') AND status IN ('open','accepted','responded')))
 WITH CHECK (
  (current_setting('app.ops_role',true) = 'reviewer' AND kind = 'report' AND status IN ('flagged','resolved'))
  OR (current_setting('app.ops_role',true) = 'minister' AND kind = 'care'
    AND recipient = nullif(current_setting('app.user_id',true),'') AND status IN ('accepted','responded','closed')));

DROP POLICY IF EXISTS ops_read ON public.promises_ops_audit;
CREATE POLICY ops_read ON public.promises_ops_audit FOR SELECT TO promises_runtime
 USING (current_setting('app.ops_role',true) = 'admin');
DROP POLICY IF EXISTS ops_append ON public.promises_ops_audit;
CREATE POLICY ops_append ON public.promises_ops_audit FOR INSERT TO promises_runtime
 WITH CHECK (actor_id = nullif(current_setting('app.user_id',true),'')
             AND role = current_setting('app.ops_role',true));
DROP POLICY IF EXISTS staff_self ON public.promises_reviewers;
CREATE POLICY staff_self ON public.promises_reviewers FOR SELECT TO promises_runtime
 USING (reviewer_id = nullif(current_setting('app.user_id',true),''));
DROP POLICY IF EXISTS staff_manage ON public.promises_reviewers;
CREATE POLICY staff_manage ON public.promises_reviewers TO promises_runtime
 USING (current_setting('app.ops_role',true) = 'admin')
 WITH CHECK (current_setting('app.ops_role',true) = 'admin' AND approved_by = current_setting('app.user_id',true)
             AND expires_at <= now() + interval '30 days');

-- Purpose-limited owner view. No raw account, room, participant or care data.
CREATE OR REPLACE VIEW public.promises_ops_summary WITH (security_barrier = true) AS
 SELECT (SELECT count(*)::int FROM public.promises_consents) AS members,
        (SELECT count(*)::int FROM public.promises_entries WHERE created_at > now() - interval '24 hours') AS entries,
        (SELECT count(*)::int FROM public.promises_live_sessions WHERE ended_at IS NULL AND expires_at > now()
          AND (starts_at IS NULL OR starts_at<=now())) AS rooms,
        (SELECT count(*)::int FROM public.promises_cases WHERE kind='report' AND status IN ('open','flagged')) AS reports,
        now() AS observed
 WHERE current_setting('app.ops_role',true) = 'admin' AND nullif(current_setting('app.user_id',true),'') IS NOT NULL;
REVOKE ALL ON public.promises_ops_summary FROM PUBLIC;
GRANT SELECT ON public.promises_ops_summary TO promises_runtime;

-- Staff receive a pseudonymous, non-joinable room handle. Keep credentials,
-- host IDs, visit tokens, personal themes and media signalling out of this feed.
CREATE OR REPLACE FUNCTION public.promises_ops_rooms() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $rooms$
DECLARE
  item record;
  state jsonb;
  audience jsonb;
  quality jsonb;
  result jsonb := '[]'::jsonb;
BEGIN
  IF current_setting('app.ops_role',true) IS DISTINCT FROM 'admin'
    OR nullif(current_setting('app.user_id',true),'') IS NULL THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE='42501';
  END IF;
  FOR item IN
    SELECT code, title,seats_released,plays_released,coalesce(starts_at,created_at) AS started_at, expires_at,
      relay_stream IS NOT NULL AND (relay_phone_until IS NULL OR relay_phone_until>clock_timestamp()) AS relay,
      encode(sha256(convert_to(owner_id || ':' || request_key, 'UTF8')), 'hex') AS handle,
      left(encode(sha256(convert_to(owner_id, 'UTF8')), 'hex'),10) AS host
    FROM public.promises_live_sessions WHERE ended_at IS NULL AND expires_at > now()
      AND (starts_at IS NULL OR starts_at<=now())
    ORDER BY coalesce(starts_at,created_at) DESC LIMIT 100
  LOOP
    state := NULL;
    IF to_regclass('public.promises_live_audio') IS NOT NULL AND to_regclass('public.promises_live_seats') IS NOT NULL THEN
      SELECT jsonb_build_object('limit', a.listener_limit,
        'connected', (SELECT count(*) FROM public.promises_live_seats s WHERE s.code=a.code
                       AND s.connected AND s.seen_at >= now() - interval '25 seconds'))
        INTO state FROM public.promises_live_audio a
        WHERE a.code=item.code AND a.seen_at >= now() - interval '25 seconds';
    END IF;
    audience := NULL;quality := NULL;
    IF to_regclass('public.promises_live_visits') IS NOT NULL THEN
      SELECT jsonb_build_object('admitted',count(*) FILTER(WHERE NOT blocked AND NOT waiting),'waiting',count(*) FILTER(WHERE NOT blocked AND waiting))
        INTO audience FROM public.promises_live_visits WHERE code=item.code AND seen_at>=now()-interval '45 seconds';
      SELECT jsonb_build_object(
        'seatLeases',item.seats_released+count(*) FILTER(WHERE NOT blocked AND NOT waiting),
        'plays',item.plays_released+count(*) FILTER(WHERE play_delay IS NOT NULL),
        'current',count(*) FILTER(WHERE audio_poll>now()-interval '16 seconds' AND NOT blocked AND NOT waiting),
        'samples',count(play_delay),
        'p95',percentile_disc(.95) WITHIN GROUP (ORDER BY play_delay),
        'stalls',coalesce(sum(stalls),0),'reconnects',coalesce(sum(reconnects),0),
        'lost',coalesce(sum(packets_lost),0),'heardMs',coalesce(sum(heard_ms),0))
        INTO quality FROM public.promises_live_visits WHERE code=item.code;
    END IF;
    result := result || jsonb_build_array(jsonb_build_object(
      'handle', item.handle, 'host', item.host, 'title', item.title,
      'started', item.started_at,'relay',item.relay, 'expires', item.expires_at, 'audio',state,'audience',audience,'quality',quality));
  END LOOP;
  RETURN result;
END
$rooms$;

-- Serialize with host closure and audience admission. Ending a room fires
-- the audio cleanup trigger when installed. The audit write commits with it.
CREATE OR REPLACE FUNCTION public.promises_ops_stop(target text, reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $stop$
DECLARE
  actor text := nullif(current_setting('app.user_id',true),'');
  room text;
BEGIN
  IF current_setting('app.ops_role',true) IS DISTINCT FROM 'admin' OR actor IS NULL
     OR reason IS NULL OR reason NOT IN ('safety','rights','abuse')
     OR target IS NULL OR target !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE='42501';
  END IF;
  UPDATE public.promises_live_sessions SET ended_at=now()
    WHERE ended_at IS NULL AND expires_at > now() AND (starts_at IS NULL OR starts_at<=now())
      AND encode(sha256(convert_to(owner_id || ':' || request_key,'UTF8')), 'hex')=target
    RETURNING code INTO room;
  IF room IS NULL THEN RETURN false; END IF;
  DELETE FROM public.promises_live_themes WHERE code=room;
  INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
    VALUES (actor,'admin','room.stopped',left(target,12)||' · '||reason);
  RETURN true;
END
$stop$;
REVOKE ALL ON FUNCTION public.promises_ops_rooms(), public.promises_ops_stop(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_ops_rooms(), public.promises_ops_stop(text,text) TO promises_runtime;
-- Invitations are scoped to a signed-in Clerk ID and require MFA to accept.
-- No access is granted until the intended recipient accepts within 24 hours.
ALTER TABLE public.promises_ops_audit DROP CONSTRAINT IF EXISTS promises_ops_audit_role_check;
ALTER TABLE public.promises_ops_audit ADD CONSTRAINT promises_ops_audit_role_check
 CHECK (role IN ('admin','reviewer','minister','technical','safeguarding','invitee','member','independent'));
ALTER TABLE public.promises_ops_audit DROP CONSTRAINT IF EXISTS promises_ops_audit_event_check;
ALTER TABLE public.promises_ops_audit ADD CONSTRAINT promises_ops_audit_event_check CHECK (event IN
 ('reports.read','reports.flagged','reports.resolved','room.stopped','reviewer.granted','reviewer.revoked',
  'care.accepted','care.read','care.responded','care.closed','care.rerouted','care.escalated','care.claimed','care.prompted',
  'staff.invited','staff.accepted','staff.declined','staff.revoked','resource.submitted','resource.published',
  'resource.rejected','resource.retired','incident.opened','incident.claimed','incident.resolved',
  'provider.enabled','provider.paused','live.resolved','health.read','safeguarding.read','care.followup','care.concern','care.reviewed','care.returned',
  'reports.appealed','staff.denied','dashboard.read','resource.revised','minister.applied','minister.cancelled','minister.returned',
  'independent.read','independent.assigned','independent.in_review','independent.resolved','independent.not_resolved','independent.intervention','members.read','members.suspend.requested','members.restore.requested','members.suspended','members.restored'));

CREATE TABLE IF NOT EXISTS public.promises_assignments(
  user_id text PRIMARY KEY, invite_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK(scope IN ('minister','reviewer','technical','safeguarding')),
  display_name text NOT NULL CHECK(char_length(display_name) BETWEEN 1 AND 80),
  ministry text CHECK(char_length(ministry) BETWEEN 1 AND 100),
  verified boolean NOT NULL CHECK(verified),
  safeguarding_checked boolean NOT NULL,
  approved_by text NOT NULL CHECK(user_id<>approved_by), created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz, expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
  CHECK(scope<>'minister' OR (ministry IS NOT NULL AND safeguarding_checked)),
  CHECK(scope<>'safeguarding' OR safeguarding_checked)
);
ALTER TABLE public.promises_assignments ALTER COLUMN expires_at SET DEFAULT now()+interval '24 hours';
ALTER TABLE public.promises_assignments ADD COLUMN IF NOT EXISTS term_days smallint NOT NULL DEFAULT 30 CHECK(term_days IN (1,7,30));
ALTER TABLE public.promises_assignments ADD COLUMN IF NOT EXISTS induction_at timestamptz;
UPDATE public.promises_assignments SET expires_at=created_at+interval '24 hours'
 WHERE accepted_at IS NULL AND expires_at>created_at+interval '24 hours';
CREATE TABLE IF NOT EXISTS public.promises_resources(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), author_id text NOT NULL,
  title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 100),
  content text NOT NULL CHECK(char_length(content) BETWEEN 1 AND 3000),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','published','rejected','retired')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by text CHECK(author_id<>reviewed_by), reviewed_at timestamptz,
  CHECK((status='pending')=(reviewed_by IS NULL AND reviewed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS promises_resources_queue ON public.promises_resources(status,submitted_at DESC);
CREATE TABLE IF NOT EXISTS public.promises_escalations(
  case_id uuid PRIMARY KEY REFERENCES public.promises_cases ON DELETE CASCADE,
  escalated_at timestamptz NOT NULL DEFAULT now(), handled_by text, handled_at timestamptz
);
ALTER TABLE public.promises_escalations ADD COLUMN IF NOT EXISTS prompted_at timestamptz;
ALTER TABLE public.promises_escalations ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
CREATE TABLE IF NOT EXISTS public.promises_incidents(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), opened_by text NOT NULL, assigned_to text, resolved_by text,
  category text NOT NULL CHECK(category IN ('audio','billing','accounts','ai','sync','security')),
  priority text NOT NULL CHECK(priority IN ('urgent','standard')),
  created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);
ALTER TABLE public.promises_resources ADD COLUMN IF NOT EXISTS reviewed_rights boolean;
ALTER TABLE public.promises_resources ADD COLUMN IF NOT EXISTS checked_readability boolean;
ALTER TABLE public.promises_incidents ADD COLUMN IF NOT EXISTS trace uuid;
ALTER TABLE public.promises_incidents ADD COLUMN IF NOT EXISTS resolution text CHECK(resolution IN ('recovered','mitigated','duplicate','false-alarm'));
CREATE TABLE IF NOT EXISTS public.promises_controls(
  provider text PRIMARY KEY CHECK(provider IN ('scripture','music','generated')),
  enabled boolean NOT NULL, changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.promises_controls(provider,enabled) VALUES
 ('scripture',true),('music',true),('generated',true) ON CONFLICT DO NOTHING;
ALTER TABLE public.promises_controls DROP CONSTRAINT IF EXISTS promises_controls_provider_check;
ALTER TABLE public.promises_controls ADD CONSTRAINT promises_controls_provider_check
 CHECK (provider IN ('scripture','music','generated','pro'));
INSERT INTO public.promises_controls(provider,enabled) VALUES ('pro',false) ON CONFLICT (provider) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.promises_requests(
  id uuid PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
  route text NOT NULL CHECK(route IN ('config','account','me','entries','operations','cockpit','ministry','partners','billing',
    'stripeWebhook','paystackWebhook','live','media','unknown')),
  method text NOT NULL CHECK(method IN ('GET','POST','PUT','DELETE','OTHER')),
  status int NOT NULL CHECK(status BETWEEN 100 AND 599),
  elapsed_ms int NOT NULL CHECK(elapsed_ms BETWEEN 0 AND 900000)
);
ALTER TABLE public.promises_requests DROP CONSTRAINT IF EXISTS promises_requests_route_check;
ALTER TABLE public.promises_requests ADD CONSTRAINT promises_requests_route_check CHECK(route IN
  ('config','account','me','entries','operations','cockpit','ministry','reviews','partners','billing',
   'stripeWebhook','paystackWebhook','live','media','today','todayEditorial','faith','faithEditorial','staffMfa','staffMembers','notifications','prayerShares','spiritualState','feedback','feedbackStaff','prayerBoard','prayerBoardStaff','unknown'));
CREATE INDEX IF NOT EXISTS promises_requests_at ON public.promises_requests(at DESC);
REVOKE ALL ON public.promises_assignments,public.promises_resources,public.promises_escalations,
  public.promises_incidents,public.promises_controls,public.promises_requests FROM PUBLIC,promises_runtime;
GRANT SELECT,INSERT,DELETE,UPDATE(accepted_at,expires_at,induction_at) ON public.promises_assignments TO promises_runtime;
GRANT SELECT,INSERT,UPDATE(status,reviewed_by,reviewed_at,reviewed_rights,checked_readability) ON public.promises_resources TO promises_runtime;
GRANT SELECT,INSERT,UPDATE(assigned_to,resolved_by,resolved_at,resolution) ON public.promises_incidents TO promises_runtime;
GRANT SELECT,UPDATE(enabled,changed_at) ON public.promises_controls TO promises_runtime;
GRANT SELECT ON public.promises_requests TO promises_runtime;
ALTER TABLE public.promises_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_escalations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS assignment_view ON public.promises_assignments;
CREATE POLICY assignment_view ON public.promises_assignments FOR SELECT TO promises_runtime
 USING(user_id=nullif(current_setting('app.user_id',true),'') OR current_setting('app.ops_role',true)='admin');
DROP POLICY IF EXISTS assignment_issue ON public.promises_assignments;
CREATE POLICY assignment_issue ON public.promises_assignments FOR INSERT TO promises_runtime
 WITH CHECK(current_setting('app.ops_role',true)='admin' AND approved_by=current_setting('app.user_id',true)
 AND accepted_at IS NULL AND expires_at<=now()+interval '24 hours');
DROP POLICY IF EXISTS assignment_accept ON public.promises_assignments;
CREATE POLICY assignment_accept ON public.promises_assignments FOR UPDATE TO promises_runtime
 USING(user_id=current_setting('app.user_id',true) AND current_setting('app.ops_role',true)='invitee'
       AND accepted_at IS NULL AND expires_at>now())
 WITH CHECK(user_id=current_setting('app.user_id',true) AND current_setting('app.ops_role',true)='invitee'
       AND accepted_at=now() AND induction_at=now() AND expires_at<=now()+term_days*interval '1 day');
DROP POLICY IF EXISTS assignment_remove ON public.promises_assignments;
CREATE POLICY assignment_remove ON public.promises_assignments FOR DELETE TO promises_runtime
 USING(current_setting('app.ops_role',true)='admin' OR
   (user_id=current_setting('app.user_id',true) AND current_setting('app.ops_role',true)='invitee' AND accepted_at IS NULL));

DROP POLICY IF EXISTS resource_view ON public.promises_resources;
CREATE POLICY resource_view ON public.promises_resources FOR SELECT TO promises_runtime
 USING(current_setting('app.ops_role',true)='admin' OR
  (current_setting('app.ops_role',true)='minister' AND author_id=current_setting('app.user_id',true)) OR
  (current_setting('app.ops_role',true)='member' AND status='published'));
DROP POLICY IF EXISTS resource_submit ON public.promises_resources;
CREATE POLICY resource_submit ON public.promises_resources FOR INSERT TO promises_runtime
 WITH CHECK(current_setting('app.ops_role',true)='minister' AND author_id=current_setting('app.user_id',true) AND status='pending');
DROP POLICY IF EXISTS resource_control ON public.promises_resources;
CREATE POLICY resource_control ON public.promises_resources FOR UPDATE TO promises_runtime
 USING(current_setting('app.ops_role',true)='admin' AND author_id<>current_setting('app.user_id',true))
 WITH CHECK(current_setting('app.ops_role',true)='admin' AND reviewed_by=current_setting('app.user_id',true)
 AND (status<>'published' OR (reviewed_rights IS TRUE AND checked_readability IS TRUE)));
DROP POLICY IF EXISTS incidents_queue ON public.promises_incidents;
CREATE POLICY incidents_queue ON public.promises_incidents TO promises_runtime
 USING(current_setting('app.ops_role',true) IN ('admin','technical'))
 WITH CHECK(current_setting('app.ops_role',true) IN ('admin','technical'));
DROP POLICY IF EXISTS controls_view ON public.promises_controls;
CREATE POLICY controls_view ON public.promises_controls FOR SELECT TO promises_runtime
 USING(current_setting('app.ops_role',true) IN ('admin','system'));
DROP POLICY IF EXISTS controls_edit ON public.promises_controls;
CREATE POLICY controls_edit ON public.promises_controls FOR UPDATE TO promises_runtime
 USING(current_setting('app.ops_role',true)='admin') WITH CHECK(current_setting('app.ops_role',true)='admin');
DROP POLICY IF EXISTS health_view ON public.promises_requests;
CREATE POLICY health_view ON public.promises_requests FOR SELECT TO promises_runtime
 USING(current_setting('app.ops_role',true) IN ('admin','technical') AND at>now()-interval '7 days');

-- Purpose-limited, non-personal request log. Batch the trim under a nonblocking
-- advisory lock. Reads never expose data older than seven days.
CREATE OR REPLACE FUNCTION public.promises_log_request(trace uuid,path_name text,verb text,code int,ms int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $log$
BEGIN
  IF current_setting('app.ops_role',true) IS DISTINCT FROM 'system'
   OR current_setting('app.user_id',true) IS DISTINCT FROM 'service:requests' THEN
   RAISE EXCEPTION 'System access required' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.promises_requests(id,route,method,status,elapsed_ms)
   VALUES(trace,path_name,verb,code,ms) ON CONFLICT DO NOTHING;
  IF pg_try_advisory_xact_lock(70332264) THEN
   DELETE FROM public.promises_requests WHERE at<=now()-interval '7 days';
   IF mod(get_byte(uuid_send(trace),0),32)=0 THEN
    DELETE FROM public.promises_requests WHERE id IN
      (SELECT id FROM public.promises_requests ORDER BY at DESC OFFSET 10000);
   END IF;
  END IF;
END
$log$;
REVOKE ALL ON FUNCTION public.promises_log_request(uuid,text,text,int,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_log_request(uuid,text,text,int,int) TO promises_runtime;

-- The queue deliberately projects only ages, a random case handle and a claim
-- status. It does not reveal the requester, message, contact or staff details.
CREATE OR REPLACE VIEW public.promises_ministers_directory WITH (security_barrier=true) AS
 SELECT user_id,display_name,ministry FROM public.promises_assignments
 WHERE scope='minister' AND accepted_at IS NOT NULL AND expires_at>now()
  AND current_setting('app.ops_role',true)='member' AND nullif(current_setting('app.user_id',true),'') IS NOT NULL;
CREATE OR REPLACE VIEW public.promises_care_alerts WITH (security_barrier=true) AS
 SELECT c.id,c.status,c.created_at AS opened,e.escalated_at AS escalated,e.handled_at AS claimed,
   e.handled_by=current_setting('app.user_id',true) AS mine,e.prompted_at AS prompted,
   c.payload->>'concern' AS concern,
   CASE WHEN e.handled_by=current_setting('app.user_id',true) AND e.handled_at>now()-interval '24 hours'
     AND c.payload->>'evidence'='true' AND c.payload ? 'concern' THEN c.reply END AS evidence,
   c.updated_at+interval '24 hours' AS due
 FROM public.promises_cases c LEFT JOIN public.promises_escalations e ON c.id=e.case_id
 WHERE c.kind='care' AND (c.status IN ('open','accepted') OR
  (c.status='closed' AND c.payload ? 'concern' AND e.reviewed_at IS NULL AND current_setting('app.ops_role',true)='safeguarding'))
   AND current_setting('app.user_id',true) NOT IN(c.owner_id,c.recipient)
   AND (e.case_id IS NOT NULL OR c.updated_at<now()-interval '24 hours')
   AND current_setting('app.ops_role',true) IN ('safeguarding','admin') AND nullif(current_setting('app.user_id',true),'') IS NOT NULL;
CREATE OR REPLACE VIEW public.promises_member_alerts WITH (security_barrier=true) AS
 SELECT c.id FROM public.promises_cases c JOIN public.promises_escalations e ON c.id=e.case_id
 WHERE c.kind='care' AND c.status IN ('open','accepted') AND e.prompted_at IS NOT NULL AND
  current_setting('app.ops_role',true)='member' AND c.owner_id=nullif(current_setting('app.user_id',true),'');
REVOKE ALL ON public.promises_member_alerts FROM PUBLIC;
GRANT SELECT ON public.promises_member_alerts TO promises_runtime;
-- A safeguarding lead can ask the member to choose again. The action carries
-- neither free-form staff text nor a suggested destination.
CREATE OR REPLACE FUNCTION public.promises_prompt_handover(target uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $prompt$
DECLARE actor text := nullif(current_setting('app.user_id',true),'');
BEGIN
  IF actor IS NULL OR coalesce(current_setting('app.ops_role',true),'') NOT IN ('admin','safeguarding') THEN RETURN false; END IF;
  PERFORM 1 FROM public.promises_cases WHERE id=target AND kind='care' AND status IN ('open','accepted') FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.promises_escalations SET prompted_at=now()
   WHERE case_id=target AND prompted_at IS NULL AND handled_by=actor AND handled_at>now()-interval '24 hours';
  RETURN FOUND;
END
$prompt$;
REVOKE ALL ON FUNCTION public.promises_prompt_handover(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_prompt_handover(uuid) TO promises_runtime;
-- Only show saved, known sources or references shared by at least five
-- distinct accounts. No prompts, prayer text or per-member dimensions.
CREATE INDEX IF NOT EXISTS promises_entries_created_at ON public.promises_entries(created_at DESC);
CREATE INDEX IF NOT EXISTS promises_consent_first ON public.promises_consent_records(owner_id,recorded_at);
CREATE OR REPLACE VIEW public.promises_ops_trends WITH (security_barrier=true) AS
 SELECT (SELECT count(*)::int FROM (
    SELECT owner_id FROM public.promises_consent_records GROUP BY owner_id
      HAVING min(recorded_at)>=now()-interval '24 hours') first_consent) AS consents,
 (SELECT count(*)::int FROM public.promises_cases WHERE kind='care' AND status IN ('open','accepted')) AS waiting,
 (SELECT count(*)::int FROM public.promises_cases WHERE kind='report' AND status='flagged') AS flagged,
 (SELECT jsonb_object_agg(source,n) FROM (
  SELECT coalesce(payload->>'revision',payload->>'model','unknown') AS source,count(*)::int AS n FROM public.promises_cases
   WHERE kind='report' AND status IN ('open','flagged') GROUP BY 1) t) AS models,
 (SELECT jsonb_object_agg(source,n) FROM (
    SELECT context->>'source' AS source,count(*)::int AS n FROM public.promises_entries
    WHERE created_at>now()-interval '7 days'
      AND context->>'source' IN ('On-device AI draft','Guided prayer','Your own words')
    GROUP BY 1 HAVING count(DISTINCT owner_id)>=5) t) AS drafts,
 (SELECT jsonb_object_agg(ref,n) FROM (
    SELECT ref,count(*)::int AS n FROM public.promises_entries
    WHERE created_at>now()-interval '7 days'
    GROUP BY ref HAVING count(DISTINCT owner_id)>=5 ORDER BY n DESC,ref LIMIT 5) t) AS readings,
 (WITH earliest AS (SELECT min(recorded_at) AS first_at FROM public.promises_consent_records GROUP BY owner_id),
  days AS (SELECT generate_series(date_trunc('day',timezone('UTC',now()))-interval '6 days',
           date_trunc('day',timezone('UTC',now())),interval '1 day') AS day),
  joined AS (SELECT timezone('UTC',first_at)::date AS utc,count(*) AS n FROM earliest GROUP BY 1),
  saved AS (SELECT timezone('UTC',created_at)::date AS utc,count(*) AS n FROM public.promises_entries
             WHERE created_at>now()-interval '7 days' GROUP BY 1),
  hosted AS (SELECT timezone('UTC',created_at)::date AS utc,count(*) AS n FROM public.promises_live_sessions
             WHERE created_at>now()-interval '7 days' GROUP BY 1)
  SELECT jsonb_agg(jsonb_build_object('day',d.day::date,'first',coalesce(j.n,0),'saves',coalesce(s.n,0),
           'rooms',coalesce(h.n,0)) ORDER BY d.day DESC)
   FROM days d LEFT JOIN joined j ON j.utc=d.day::date LEFT JOIN saved s ON s.utc=d.day::date LEFT JOIN hosted h ON h.utc=d.day::date) AS activity
 WHERE current_setting('app.ops_role',true)='admin';
REVOKE ALL ON public.promises_ministers_directory,public.promises_care_alerts,public.promises_ops_trends FROM PUBLIC;
GRANT SELECT ON public.promises_ministers_directory,public.promises_care_alerts,public.promises_ops_trends TO promises_runtime;
CREATE OR REPLACE FUNCTION public.promises_escalate(target uuid,take_case boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $escalate$
DECLARE actor text := nullif(current_setting('app.user_id',true),'');
  scope text := current_setting('app.ops_role',true);
BEGIN
  IF actor IS NULL OR scope IS NULL THEN RETURN false; END IF;
  IF take_case AND scope IN ('admin','safeguarding') THEN
    PERFORM 1 FROM public.promises_cases WHERE id=target AND kind='care' AND actor NOT IN(owner_id,recipient)
     AND (status IN ('open','accepted') OR (scope='safeguarding' AND status='closed' AND payload ? 'concern'))
     AND (updated_at<=now()-interval '24 hours' OR EXISTS(SELECT 1 FROM public.promises_escalations WHERE case_id=target))
     AND NOT EXISTS(SELECT 1 FROM public.promises_escalations WHERE case_id=target AND reviewed_at IS NOT NULL) FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO public.promises_escalations(case_id,handled_by,handled_at) VALUES(target,actor,now())
     ON CONFLICT(case_id) DO UPDATE SET handled_by=actor,handled_at=now()
     WHERE promises_escalations.handled_by IS NULL OR promises_escalations.handled_at<now()-interval '24 hours';
  ELSIF NOT take_case AND scope='minister' THEN
    PERFORM 1 FROM public.promises_cases WHERE id=target AND kind='care' AND status IN ('open','accepted')
      AND recipient=actor FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO public.promises_escalations(case_id) VALUES(target) ON CONFLICT DO NOTHING;
  ELSE RETURN false;
  END IF;
  RETURN FOUND;
END
$escalate$;
REVOKE ALL ON FUNCTION public.promises_escalate(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_escalate(uuid,boolean) TO promises_runtime;

-- Reassignment requires fresh, recorded consent from the requester. Keep the
-- old receipt, clear its text and link the new approval atomically.
CREATE OR REPLACE FUNCTION public.promises_reroute(old_id uuid,new_id uuid,destination text,new_payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $route$
DECLARE actor text := nullif(current_setting('app.user_id',true),'');
  item uuid;
BEGIN
  IF actor IS NULL OR current_setting('app.ops_role',true) IS DISTINCT FROM 'member'
    OR destination IS NULL OR actor=destination OR destination !~ '^user_[a-zA-Z0-9]{2,100}$'
    OR char_length(new_payload->>'message') NOT BETWEEN 1 AND 800
    OR new_payload->>'previous' IS DISTINCT FROM old_id::text THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor,2017));
  SELECT id INTO item FROM public.promises_cases WHERE owner_id=actor AND kind='care' AND request_id=new_id
    AND payload=new_payload AND recipient=destination;
  IF FOUND THEN RETURN item; END IF;
  IF (SELECT count(*) FROM public.promises_cases WHERE owner_id=actor AND created_at>now()-interval '1 hour')>=10 THEN RETURN NULL; END IF;
  UPDATE public.promises_cases SET status='withdrawn',reply=NULL,payload='{}'::jsonb,updated_at=now()
    WHERE owner_id=actor AND id=old_id AND kind='care' AND status IN ('open','accepted') AND recipient<>destination;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.promises_cases(owner_id,request_id,kind,recipient,payload) VALUES(actor,new_id,'care',destination,new_payload)
    RETURNING id INTO item;
  INSERT INTO public.promises_ops_audit(actor_id,role,event,subject) VALUES('member','member','care.rerouted',old_id::text);
  RETURN item;
END
$route$;
REVOKE ALL ON FUNCTION public.promises_reroute(uuid,uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_reroute(uuid,uuid,text,jsonb) TO promises_runtime;

CREATE OR REPLACE FUNCTION public.promises_ops_live_reports(target uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $reports$
BEGIN
  IF current_setting('app.ops_role',true) IS DISTINCT FROM 'admin'
    OR nullif(current_setting('app.user_id',true),'') IS NULL THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE='42501';
  END IF;
  IF to_regclass('public.promises_live_reports') IS NULL THEN RETURN '[]'::jsonb; END IF;
  IF target IS NOT NULL THEN
    UPDATE public.promises_live_reports SET resolved_at=now() WHERE id=target AND resolved_at IS NULL;
    IF NOT FOUND THEN RETURN NULL; END IF;
    INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
      VALUES(current_setting('app.user_id',true),'admin','live.resolved',target::text);
    RETURN jsonb_build_object('id',target);
  END IF;
  RETURN coalesce((SELECT jsonb_agg(t) FROM (
    SELECT r.id,r.reason,r.created_at AS at,s.title,
      encode(sha256(convert_to(s.owner_id || ':' || s.request_key,'UTF8')), 'hex') AS handle
      FROM public.promises_live_reports r LEFT JOIN public.promises_live_sessions s ON s.code=r.code
      WHERE r.resolved_at IS NULL ORDER BY r.created_at LIMIT 100) t),'[]'::jsonb);
END
$reports$;
REVOKE ALL ON FUNCTION public.promises_ops_live_reports(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_ops_live_reports(uuid) TO promises_runtime;

-- Limited transitions lock the case before checking ownership and eligibility.
-- The original assignee has no access to concern evidence. Withdrawal redacts
-- the source, so no duplicate of a reply is kept in the duty queue.
CREATE OR REPLACE FUNCTION public.promises_case_step(target uuid,command text,info jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $step$
DECLARE actor text:=nullif(current_setting('app.user_id',true),'');
  scope text:=current_setting('app.ops_role',true);
  c public.promises_cases%ROWTYPE;
  activity text;
  updated jsonb;
BEGIN
 IF actor IS NULL OR scope IS NULL OR command IS NULL OR info IS NULL THEN RETURN false; END IF;
 SELECT * INTO c FROM public.promises_cases WHERE id=target FOR UPDATE;
 IF NOT FOUND OR c.status='withdrawn' THEN RETURN false; END IF;
 IF scope='member' AND c.owner_id=actor THEN
   IF command='followup' AND c.kind='care' AND c.recipient=info->>'recipient' AND info->>'adult'='true' THEN
     IF c.payload->>'lastTurn'=info->>'requestId' THEN RETURN c.payload->>'message'=info->>'message'; END IF;
     IF c.status<>'responded' OR c.reply IS NULL OR jsonb_array_length(c.turns)>=3 OR c.payload ? 'returned'
       OR nullif(btrim(info->>'message'),'') IS NULL OR char_length(info->>'message')>800
       OR (info->>'requestId') IS NULL OR info->>'requestId' !~ '^[a-fA-F0-9-]{36}$'
       OR EXISTS(SELECT 1 FROM public.promises_escalations WHERE case_id=target AND prompted_at IS NOT NULL) THEN RETURN false; END IF;
     UPDATE public.promises_cases SET turns=turns||jsonb_build_array(jsonb_build_object('message',payload->>'message','reply',reply)),
       payload=payload||jsonb_build_object('message',info->>'message','lastTurn',info->>'requestId','adult',true),
       status='accepted',reply=NULL,updated_at=now() WHERE id=target;
     activity:='care.followup';
   ELSIF command='concern' AND c.kind='care' AND info->>'reason' IN ('boundaries','pressure','conduct','other')
     AND jsonb_typeof(info->'evidence')='boolean' AND (info->>'evidence'='false' OR c.reply IS NOT NULL) THEN
     IF c.payload ? 'concern' THEN RETURN c.payload->>'concern'=info->>'reason' AND c.payload->'evidence'=info->'evidence'; END IF;
     UPDATE public.promises_cases SET payload=payload||jsonb_build_object('concern',info->>'reason','evidence',info->'evidence'),
       status='closed',updated_at=now() WHERE id=target;
     INSERT INTO public.promises_escalations(case_id) VALUES(target)
       ON CONFLICT(case_id) DO UPDATE SET escalated_at=now(),handled_at=NULL,handled_by=NULL,prompted_at=NULL,reviewed_at=NULL;
     activity:='care.concern';
   ELSIF command='appeal' AND c.kind='report' AND c.status='resolved' AND c.payload ? 'decisionBy' AND NOT(c.payload ? 'appealed') THEN
     UPDATE public.promises_cases SET status='flagged',updated_at=now(),
        payload=(payload-'outcome'-'decisionBy')||jsonb_build_object('appealed',payload->>'decisionBy') WHERE id=target;
     activity:='reports.appealed';
   ELSE RETURN false; END IF;
 ELSIF scope='safeguarding' AND command='resolveConcern' AND c.kind='care' AND c.status='closed'
   AND c.payload ? 'concern' AND actor NOT IN(c.owner_id,c.recipient) THEN
   UPDATE public.promises_escalations SET reviewed_at=now() WHERE case_id=target AND handled_by=actor
     AND handled_at>now()-interval '24 hours' AND reviewed_at IS NULL;
   IF NOT FOUND THEN RETURN false; END IF;
   UPDATE public.promises_cases SET payload=payload||'{"reviewed":true}'::jsonb WHERE id=target;
   activity:='care.reviewed';
 ELSIF scope='minister' AND command='returnCase' AND c.recipient=actor AND c.kind='care'
   AND c.status IN ('open','accepted') AND NOT(c.payload ? 'returned') THEN
   INSERT INTO public.promises_escalations(case_id,prompted_at) VALUES(target,now())
     ON CONFLICT(case_id) DO UPDATE SET prompted_at=now();
   UPDATE public.promises_cases SET payload=(payload-'message')||'{"returned":true}'::jsonb,turns='[]',reply=NULL,updated_at=now()
     WHERE id=target;
   activity:='care.returned';
 ELSE RETURN false; END IF;
 INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
   VALUES(CASE WHEN scope='member' THEN 'member' ELSE actor END,scope,activity,target::text);
 RETURN true;
END
$step$;
REVOKE ALL ON FUNCTION public.promises_case_step(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_case_step(uuid,text,jsonb) TO promises_runtime;
-- Attestations only. Reference documents never enter the member application.
-- Each account has at most one pending record. The consent FK covers account erasure.
CREATE TABLE IF NOT EXISTS public.promises_ministry_applications(
  owner_id text PRIMARY KEY REFERENCES public.promises_consents(owner_id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  ministry text NOT NULL CHECK (char_length(ministry) BETWEEN 1 AND 100),
  proof text NOT NULL CHECK (proof IN ('letter','directory')),
  correction text CHECK(correction IN ('affiliation','training','reference')),
  accepted_conduct boolean NOT NULL CHECK (accepted_conduct),
  completed_training boolean NOT NULL CHECK (completed_training),
  submitted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.promises_ministry_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_ministry_applications FROM PUBLIC,promises_runtime;
GRANT SELECT,INSERT,DELETE,UPDATE(correction) ON public.promises_ministry_applications TO promises_runtime;
DROP POLICY IF EXISTS ministry_forms_read ON public.promises_ministry_applications;
CREATE POLICY ministry_forms_read ON public.promises_ministry_applications FOR SELECT TO promises_runtime
 USING ((current_setting('app.ops_role',true)='member' AND owner_id=current_setting('app.user_id',true))
   OR (current_setting('app.ops_role',true)='admin' AND owner_id<>current_setting('app.user_id',true)));
DROP POLICY IF EXISTS ministry_forms_submit ON public.promises_ministry_applications;
CREATE POLICY ministry_forms_submit ON public.promises_ministry_applications FOR INSERT TO promises_runtime
 WITH CHECK (current_setting('app.ops_role',true)='member' AND owner_id=current_setting('app.user_id',true) AND correction IS NULL);
DROP POLICY IF EXISTS ministry_forms_cancel ON public.promises_ministry_applications;
CREATE POLICY ministry_forms_cancel ON public.promises_ministry_applications FOR DELETE TO promises_runtime
 USING ((current_setting('app.ops_role',true)='member' AND owner_id=current_setting('app.user_id',true))
   OR (current_setting('app.ops_role',true)='admin' AND owner_id<>current_setting('app.user_id',true)));
DROP POLICY IF EXISTS ministry_forms_return ON public.promises_ministry_applications;
CREATE POLICY ministry_forms_return ON public.promises_ministry_applications FOR UPDATE TO promises_runtime
 USING (current_setting('app.ops_role',true)='admin' AND owner_id<>current_setting('app.user_id',true) AND correction IS NULL)
 WITH CHECK(current_setting('app.ops_role',true)='admin' AND owner_id<>current_setting('app.user_id',true) AND correction IS NOT NULL);

-- Independent assignments never grant access to reports, messages, evidence
-- or the underlying care table. The only returned fields are the projection
-- below. Erasing the owner or reviewer also erases their assignment.
CREATE TABLE IF NOT EXISTS public.promises_independent_reviews(
  case_id uuid PRIMARY KEY REFERENCES public.promises_escalations(case_id) ON DELETE CASCADE,
  reviewer_id text NOT NULL REFERENCES public.promises_consents(owner_id) ON DELETE CASCADE,
  reason text NOT NULL CHECK(reason IN ('boundaries','pressure','conduct','other')),
  status text NOT NULL DEFAULT 'assigned' CHECK(status IN ('assigned','in_review','resolved','not_resolved','intervention')),
  assigned_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, finished_at timestamptz,
  CHECK((status='assigned')=(started_at IS NULL)),
  CHECK((status IN ('assigned','in_review'))=(finished_at IS NULL))
);
CREATE INDEX IF NOT EXISTS promises_independent_inbox ON public.promises_independent_reviews(reviewer_id,assigned_at DESC);
ALTER TABLE public.promises_independent_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_independent_reviews FROM PUBLIC,promises_runtime;

-- A new concern is a fresh escalation, not a continuation of a previous
-- independent review. Retire the old category on withdrawal or handover.
CREATE OR REPLACE FUNCTION public.promises_retire_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $retire$
BEGIN
  DELETE FROM public.promises_independent_reviews WHERE case_id=NEW.id;
  RETURN NEW;
END
$retire$;
REVOKE ALL ON FUNCTION public.promises_retire_review() FROM PUBLIC,promises_runtime;
DROP TRIGGER IF EXISTS promises_retire_review ON public.promises_cases;
CREATE TRIGGER promises_retire_review AFTER UPDATE ON public.promises_cases
  FOR EACH ROW WHEN (NEW.status='withdrawn' OR NEW.recipient IS DISTINCT FROM OLD.recipient
    OR NEW.payload->>'concern' IS DISTINCT FROM OLD.payload->>'concern')
  EXECUTE FUNCTION public.promises_retire_review();

CREATE OR REPLACE FUNCTION public.promises_review_list()
RETURNS TABLE(id uuid,status text,reason text,assigned timestamptz,started timestamptz,finished timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $list$
  SELECT r.case_id,r.status,r.reason,r.assigned_at,r.started_at,r.finished_at
  FROM public.promises_independent_reviews r
  JOIN public.promises_escalations e ON e.case_id=r.case_id
  JOIN public.promises_cases c ON c.id=r.case_id
  WHERE c.kind='care' AND e.reviewed_at IS NULL
    AND (c.status IN ('open','accepted') OR (c.status='closed' AND c.payload ? 'concern'))
    AND nullif(current_setting('app.user_id',true),'') NOT IN(c.owner_id,c.recipient)
    AND (current_setting('app.ops_role',true) IN ('safeguarding','admin') OR
      (current_setting('app.ops_role',true)='independent' AND r.reviewer_id=current_setting('app.user_id',true)
        AND NOT EXISTS(SELECT FROM public.promises_assignments a WHERE a.user_id=r.reviewer_id AND a.expires_at>now())
        AND NOT EXISTS(SELECT FROM public.promises_reviewers g WHERE g.reviewer_id=r.reviewer_id AND g.expires_at>now())))
  ORDER BY r.finished_at NULLS FIRST,r.assigned_at DESC;
$list$;

CREATE OR REPLACE FUNCTION public.promises_review_step(target uuid,next_status text,assignee text,category text,terms text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $change$
DECLARE actor text:=nullif(current_setting('app.user_id',true),'');
  scope text:=current_setting('app.ops_role',true);
  source_reason text;
  reviewer text;
BEGIN
  IF actor IS NULL OR scope IS NULL OR next_status IS NULL THEN RETURN false; END IF;
  IF next_status='assigned' AND scope IN ('safeguarding','admin') THEN
    IF assignee IS NULL OR assignee=actor OR assignee !~ '^user_[a-zA-Z0-9]{2,100}$'
      OR category IS NULL OR category NOT IN ('boundaries','pressure','conduct','other')
      OR NOT EXISTS(SELECT FROM public.promises_consents WHERE owner_id=assignee AND version=terms)
      THEN RETURN false; END IF;
    reviewer:=assignee;
  ELSIF scope='independent' AND next_status IN ('in_review','resolved','not_resolved','intervention')
      AND assignee IS NULL AND category IS NULL AND terms IS NULL THEN
    reviewer:=actor;
  ELSE RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(reviewer,3114));
  IF EXISTS(SELECT FROM public.promises_assignments WHERE user_id=reviewer AND expires_at>now())
    OR EXISTS(SELECT FROM public.promises_reviewers WHERE reviewer_id=reviewer AND expires_at>now())
    THEN RETURN false; END IF;
  SELECT c.payload->>'concern' INTO source_reason
    FROM public.promises_cases c JOIN public.promises_escalations e ON c.id=e.case_id
    WHERE c.id=target AND c.kind='care' AND e.reviewed_at IS NULL
      AND actor NOT IN(c.owner_id,c.recipient) AND reviewer NOT IN(c.owner_id,c.recipient)
      AND (c.status IN ('open','accepted') OR (c.status='closed' AND c.payload ? 'concern'))
    FOR UPDATE OF c,e;
  IF NOT FOUND THEN RETURN false; END IF;
  IF next_status='assigned' THEN
    IF source_reason IS NOT NULL AND source_reason<>category THEN RETURN false; END IF;
    INSERT INTO public.promises_independent_reviews(case_id,reviewer_id,reason)
      VALUES(target,reviewer,category) ON CONFLICT DO NOTHING;
  ELSIF next_status='in_review' THEN
    UPDATE public.promises_independent_reviews SET status=next_status,started_at=now()
      WHERE case_id=target AND reviewer_id=actor AND status='assigned';
  ELSE
    UPDATE public.promises_independent_reviews SET status=next_status,finished_at=now()
      WHERE case_id=target AND reviewer_id=actor AND status='in_review';
  END IF;
  IF NOT FOUND THEN RETURN false; END IF;
  -- A review decision never closes the member's case. Return unresolved
  -- work to the safeguarding queue without copying any evidence.
  IF next_status IN ('not_resolved','intervention') THEN
    UPDATE public.promises_escalations SET handled_at=NULL,handled_by=NULL WHERE case_id=target;
  END IF;
  INSERT INTO public.promises_ops_audit(actor_id,role,event,subject)
    VALUES(actor,scope,'independent.'||next_status,target::text);
  RETURN true;
END
$change$;
REVOKE ALL ON FUNCTION public.promises_review_list(),public.promises_review_step(uuid,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_review_list(),public.promises_review_step(uuid,text,text,text,text) TO promises_runtime;

COMMIT;
