-- Separate product feedback; never mix with prayer/care or incident content.
BEGIN;
CREATE TABLE IF NOT EXISTS public.promises_feedback(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id text NOT NULL REFERENCES public.promises_profiles(owner_id) ON DELETE CASCADE,
 request_key text NOT NULL CHECK(request_key ~ '^[a-zA-Z0-9-]{8,80}$'),
 category text NOT NULL CHECK(category IN ('improvement','issue','general')),
 message text CHECK(message IS NULL OR length(message) BETWEEN 1 AND 1500),
 reply_allowed boolean NOT NULL DEFAULT false,
 build text CHECK(build IS NULL OR build ~ '^[0-9.]{1,16}$'),
 platform text CHECK(platform IS NULL OR platform IN ('android','ios','web')),
 screen text CHECK(screen IS NULL OR screen ~ '^[a-zA-Z]{1,40}$'),
 screenshot text CHECK(screenshot IS NULL OR octet_length(screenshot)<=90000),
 screenshot_type text CHECK(screenshot_type IS NULL OR screenshot_type IN ('image/png','image/jpeg')),
 CHECK((screenshot IS NULL)=(screenshot_type IS NULL)),
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','acknowledged','planned','resolved','closed','withdrawn')),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high')),
 incident_id uuid REFERENCES public.promises_incidents(id) ON DELETE SET NULL,
 assigned_to text, reply text CHECK(reply IS NULL OR length(reply) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id,request_key),
 CHECK(status='withdrawn' OR message IS NOT NULL),
 CHECK(reply_allowed OR reply IS NULL)
);
CREATE TABLE IF NOT EXISTS public.promises_feedback_audit(
 feedback_id uuid NOT NULL REFERENCES public.promises_feedback(id) ON DELETE CASCADE,
 actor_id text NOT NULL, action text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.promises_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_feedback_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_feedback,public.promises_feedback_audit FROM PUBLIC,promises_runtime;
GRANT SELECT,INSERT,UPDATE ON public.promises_feedback TO promises_runtime;
GRANT INSERT,SELECT ON public.promises_feedback_audit TO promises_runtime;
DROP POLICY IF EXISTS feedback_owner_read ON public.promises_feedback;
CREATE POLICY feedback_owner_read ON public.promises_feedback FOR SELECT TO promises_runtime USING(owner_id=current_setting('app.user_id',true) OR current_setting('app.ops_role',true)='admin');
DROP POLICY IF EXISTS feedback_member_create ON public.promises_feedback;
CREATE POLICY feedback_member_create ON public.promises_feedback FOR INSERT TO promises_runtime WITH CHECK(owner_id=current_setting('app.user_id',true) AND status='new' AND assigned_to IS NULL AND reply IS NULL AND priority='normal');
DROP POLICY IF EXISTS feedback_owner_withdraw ON public.promises_feedback;
CREATE POLICY feedback_owner_withdraw ON public.promises_feedback FOR UPDATE TO promises_runtime USING(owner_id=current_setting('app.user_id',true) OR current_setting('app.ops_role',true)='admin') WITH CHECK(current_setting('app.ops_role',true)='admin' OR (owner_id=current_setting('app.user_id',true) AND status='withdrawn' AND message IS NULL AND reply IS NULL));
DROP POLICY IF EXISTS feedback_staff_audit ON public.promises_feedback_audit;
CREATE POLICY feedback_staff_audit ON public.promises_feedback_audit TO promises_runtime USING(current_setting('app.ops_role',true)='admin') WITH CHECK(current_setting('app.ops_role',true)='admin' AND actor_id=current_setting('app.user_id',true));
CREATE INDEX IF NOT EXISTS promises_feedback_status_idx ON public.promises_feedback(status,created_at DESC);
-- Owner deletion cascades both feedback and audit. Closed/withdrawn content
-- is excluded after 90 days; production operator can purge expired rows
-- after reviewing the retention policy. Do not export private member records.
CREATE OR REPLACE FUNCTION public.promises_feedback_purge_expired()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE removed integer;
BEGIN
 IF current_setting('app.ops_role',true) IS DISTINCT FROM 'admin' OR nullif(current_setting('app.user_id',true),'') IS NULL THEN RETURN 0; END IF;
 DELETE FROM public.promises_feedback WHERE status IN ('closed','withdrawn') AND updated_at<now()-interval '90 days';
 GET DIAGNOSTICS removed=ROW_COUNT;
 RETURN removed;
END; $$;
REVOKE ALL ON FUNCTION public.promises_feedback_purge_expired() FROM PUBLIC,promises_runtime;
GRANT EXECUTE ON FUNCTION public.promises_feedback_purge_expired() TO promises_runtime;
COMMIT;
