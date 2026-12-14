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
GRANT SELECT, INSERT, UPDATE(expires_at, approved_by), DELETE ON public.promises_reviewers TO promises_runtime;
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
        (SELECT count(*)::int FROM public.promises_live_sessions WHERE ended_at IS NULL AND expires_at > now()) AS rooms,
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
  result jsonb := '[]'::jsonb;
BEGIN
  IF current_setting('app.ops_role',true) IS DISTINCT FROM 'admin'
    OR nullif(current_setting('app.user_id',true),'') IS NULL THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE='42501';
  END IF;
  FOR item IN
    SELECT code, title, created_at, expires_at,
      encode(sha256(convert_to(owner_id || ':' || request_key, 'UTF8')), 'hex') AS handle,
      left(encode(sha256(convert_to(owner_id, 'UTF8')), 'hex'),10) AS host
    FROM public.promises_live_sessions WHERE ended_at IS NULL AND expires_at > now()
    ORDER BY created_at DESC LIMIT 100
  LOOP
    state := NULL;
    IF to_regclass('public.promises_live_audio') IS NOT NULL AND to_regclass('public.promises_live_seats') IS NOT NULL THEN
      SELECT jsonb_build_object('limit', a.listener_limit,
        'connected', (SELECT count(*) FROM public.promises_live_seats s WHERE s.code=a.code
                       AND s.connected AND s.seen_at >= now() - interval '25 seconds'))
        INTO state FROM public.promises_live_audio a
        WHERE a.code=item.code AND a.seen_at >= now() - interval '25 seconds';
    END IF;
    result := result || jsonb_build_array(jsonb_build_object(
      'handle', item.handle, 'host', item.host, 'title', item.title,
      'started', item.created_at, 'expires', item.expires_at, 'audio', state));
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
    WHERE ended_at IS NULL AND expires_at > now()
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
COMMIT;
