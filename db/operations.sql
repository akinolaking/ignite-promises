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
    AND owner_id <> current_setting('app.user_id',true) AND status <> 'withdrawn')
  OR (current_setting('app.ops_role',true) = 'minister' AND kind = 'care'
    AND recipient = nullif(current_setting('app.user_id',true),'') AND status <> 'withdrawn'));
DROP POLICY IF EXISTS case_assigned_change ON public.promises_cases;
CREATE POLICY case_assigned_change ON public.promises_cases FOR UPDATE TO promises_runtime USING (
  (current_setting('app.ops_role',true) = 'reviewer' AND kind = 'report'
    AND owner_id <> current_setting('app.user_id',true) AND status IN ('open','flagged'))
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
  result jsonb := '[]'::jsonb;
BEGIN
  IF current_setting('app.ops_role',true) IS DISTINCT FROM 'admin'
    OR nullif(current_setting('app.user_id',true),'') IS NULL THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE='42501';
  END IF;
  FOR item IN
    SELECT code, title, coalesce(starts_at,created_at) AS started_at, expires_at, relay_stream IS NOT NULL AS relay,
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
    audience := NULL;
    IF to_regclass('public.promises_live_visits') IS NOT NULL THEN
      SELECT jsonb_build_object('admitted',count(*) FILTER(WHERE NOT blocked AND NOT waiting),'waiting',count(*) FILTER(WHERE NOT blocked AND waiting))
        INTO audience FROM public.promises_live_visits WHERE code=item.code AND seen_at>=now()-interval '45 seconds';
    END IF;
    result := result || jsonb_build_array(jsonb_build_object(
      'handle', item.handle, 'host', item.host, 'title', item.title,
      'started', item.started_at,'relay',item.relay, 'expires', item.expires_at, 'audio', state,'audience',audience));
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
-- No access is granted until the intended recipient accepts within 48 hours.
ALTER TABLE public.promises_ops_audit DROP CONSTRAINT IF EXISTS promises_ops_audit_role_check;
ALTER TABLE public.promises_ops_audit ADD CONSTRAINT promises_ops_audit_role_check
 CHECK (role IN ('admin','reviewer','minister','technical','safeguarding','invitee','member'));
ALTER TABLE public.promises_ops_audit DROP CONSTRAINT IF EXISTS promises_ops_audit_event_check;
ALTER TABLE public.promises_ops_audit ADD CONSTRAINT promises_ops_audit_event_check CHECK (event IN
 ('reports.read','reports.flagged','reports.resolved','room.stopped','reviewer.granted','reviewer.revoked',
  'care.accepted','care.read','care.responded','care.closed','care.rerouted','care.escalated','care.claimed','care.prompted',
  'staff.invited','staff.accepted','staff.declined','staff.revoked','resource.submitted','resource.published',
  'resource.rejected','resource.retired','incident.opened','incident.claimed','incident.resolved',
  'provider.enabled','provider.paused','live.resolved','health.read','safeguarding.read'));

CREATE TABLE IF NOT EXISTS public.promises_assignments(
  user_id text PRIMARY KEY, invite_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK(scope IN ('minister','reviewer','technical','safeguarding')),
  display_name text NOT NULL CHECK(char_length(display_name) BETWEEN 1 AND 80),
  ministry text CHECK(char_length(ministry) BETWEEN 1 AND 100),
  verified boolean NOT NULL CHECK(verified),
  safeguarding_checked boolean NOT NULL,
  approved_by text NOT NULL CHECK(user_id<>approved_by), created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz, expires_at timestamptz NOT NULL DEFAULT now()+interval '48 hours',
  CHECK(scope<>'minister' OR (ministry IS NOT NULL AND safeguarding_checked)),
  CHECK(scope<>'safeguarding' OR safeguarding_checked)
);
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
CREATE TABLE IF NOT EXISTS public.promises_incidents(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), opened_by text NOT NULL, assigned_to text, resolved_by text,
  category text NOT NULL CHECK(category IN ('audio','billing','accounts','ai','sync','security')),
  priority text NOT NULL CHECK(priority IN ('urgent','standard')),
  created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.promises_controls(
  provider text PRIMARY KEY CHECK(provider IN ('scripture','music','generated')),
  enabled boolean NOT NULL, changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.promises_controls(provider,enabled) VALUES
 ('scripture',true),('music',true),('generated',true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.promises_requests(
  id uuid PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
  route text NOT NULL CHECK(route IN ('config','account','me','entries','operations','cockpit','ministry','partners','billing',
    'stripeWebhook','paystackWebhook','live','media','unknown')),
  method text NOT NULL CHECK(method IN ('GET','POST','PUT','DELETE','OTHER')),
  status int NOT NULL CHECK(status BETWEEN 100 AND 599),
  elapsed_ms int NOT NULL CHECK(elapsed_ms BETWEEN 0 AND 900000)
);
CREATE INDEX IF NOT EXISTS promises_requests_at ON public.promises_requests(at DESC);
REVOKE ALL ON public.promises_assignments,public.promises_resources,public.promises_escalations,
  public.promises_incidents,public.promises_controls,public.promises_requests FROM PUBLIC,promises_runtime;
GRANT SELECT,INSERT,DELETE,UPDATE(accepted_at,expires_at) ON public.promises_assignments TO promises_runtime;
GRANT SELECT,INSERT,UPDATE(status,reviewed_by,reviewed_at) ON public.promises_resources TO promises_runtime;
GRANT SELECT,INSERT,UPDATE(assigned_to,resolved_by,resolved_at) ON public.promises_incidents TO promises_runtime;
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
 AND accepted_at IS NULL AND expires_at<=now()+interval '48 hours');
DROP POLICY IF EXISTS assignment_accept ON public.promises_assignments;
CREATE POLICY assignment_accept ON public.promises_assignments FOR UPDATE TO promises_runtime
 USING(user_id=current_setting('app.user_id',true) AND current_setting('app.ops_role',true)='invitee'
       AND accepted_at IS NULL AND expires_at>now())
 WITH CHECK(user_id=current_setting('app.user_id',true) AND current_setting('app.ops_role',true)='invitee'
       AND accepted_at=now() AND expires_at<=now()+interval '30 days');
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
 WITH CHECK(current_setting('app.ops_role',true)='admin' AND reviewed_by=current_setting('app.user_id',true));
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
   e.handled_by=current_setting('app.user_id',true) AS mine,e.prompted_at AS prompted
 FROM public.promises_cases c LEFT JOIN public.promises_escalations e ON c.id=e.case_id
 WHERE c.kind='care' AND c.status IN ('open','accepted')
   AND (e.case_id IS NOT NULL OR c.created_at<now()-interval '24 hours')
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
    GROUP BY ref HAVING count(DISTINCT owner_id)>=5 ORDER BY n DESC,ref LIMIT 5) t) AS readings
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
    PERFORM 1 FROM public.promises_cases WHERE id=target AND kind='care' AND status IN ('open','accepted')
     AND (created_at<=now()-interval '24 hours' OR EXISTS(SELECT 1 FROM public.promises_escalations WHERE case_id=target)) FOR UPDATE;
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

COMMIT;
