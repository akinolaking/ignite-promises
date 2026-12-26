-- Extend the existing reviewed ministry resource record, without importing existing content.
ALTER TABLE public.promises_resources ADD COLUMN IF NOT EXISTS faith jsonb;
ALTER TABLE public.promises_resources ADD COLUMN IF NOT EXISTS contributor_id uuid REFERENCES public.promises_today_contributors(id);
ALTER TABLE public.promises_resources ADD COLUMN IF NOT EXISTS editorial boolean NOT NULL DEFAULT false;
ALTER TABLE public.promises_resources ADD COLUMN IF NOT EXISTS feature_slot text;
ALTER TABLE public.promises_resources ADD COLUMN IF NOT EXISTS feature_until date;
ALTER TABLE public.promises_resources DROP CONSTRAINT IF EXISTS faith_resource_slot;
ALTER TABLE public.promises_resources ADD CONSTRAINT faith_resource_slot CHECK(
  (feature_slot IS NULL AND feature_until IS NULL) OR
  (status='published' AND faith IS NOT NULL AND feature_until IS NOT NULL AND
   feature_slot IN ('book-month','message-week','message-month')));
ALTER TABLE public.promises_resources DROP CONSTRAINT IF EXISTS faith_metadata;
ALTER TABLE public.promises_resources ADD CONSTRAINT faith_metadata CHECK(faith IS NULL OR (jsonb_typeof(faith)='object' AND octet_length(faith::text)<=16000));
-- Reapply idempotently; retain all legacy resource states and their review requirements.
DO $faith_checks$
DECLARE item record;
BEGIN
 FOR item IN SELECT conname FROM pg_constraint WHERE conrelid='public.promises_resources'::regclass
 AND contype='c' AND (pg_get_constraintdef(oid) LIKE '%status%pending%reviewed_by%' OR
   pg_get_constraintdef(oid) LIKE '%author_id%reviewed_by%' OR
   pg_get_constraintdef(oid) LIKE '%status%pending%published%rejected%retired%')
 LOOP EXECUTE format('ALTER TABLE public.promises_resources DROP CONSTRAINT %I',item.conname); END LOOP;
END $faith_checks$;
ALTER TABLE public.promises_resources DROP CONSTRAINT IF EXISTS faith_resource_state;
ALTER TABLE public.promises_resources ADD CONSTRAINT faith_resource_state CHECK(status IN ('draft','pending','published','rejected','retired'));
ALTER TABLE public.promises_resources DROP CONSTRAINT IF EXISTS faith_resource_review;
ALTER TABLE public.promises_resources ADD CONSTRAINT faith_resource_review CHECK(
  (status IN ('draft','pending'))=(reviewed_by IS NULL AND reviewed_at IS NULL)
  AND (reviewed_by IS NULL OR author_id<>reviewed_by OR editorial));
CREATE TABLE IF NOT EXISTS public.promises_faith_author_grants(
  contributor_id uuid PRIMARY KEY REFERENCES public.promises_today_contributors(id) ON DELETE CASCADE
);
ALTER TABLE public.promises_faith_author_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_faith_author_grants FROM PUBLIC,promises_runtime;
GRANT SELECT,INSERT,DELETE ON public.promises_faith_author_grants TO promises_runtime;
DROP POLICY IF EXISTS faith_grant_read ON public.promises_faith_author_grants;
CREATE POLICY faith_grant_read ON public.promises_faith_author_grants FOR SELECT TO promises_runtime
 USING(current_setting('app.today_role',true)='admin' OR EXISTS(SELECT 1 FROM public.promises_today_access a
  WHERE a.id=contributor_id AND a.owner_id=current_setting('app.user_id',true)));
DROP POLICY IF EXISTS faith_grant_insert ON public.promises_faith_author_grants;
CREATE POLICY faith_grant_insert ON public.promises_faith_author_grants FOR INSERT TO promises_runtime
 WITH CHECK(current_setting('app.today_role',true)='admin');
DROP POLICY IF EXISTS faith_grant_delete ON public.promises_faith_author_grants;
CREATE POLICY faith_grant_delete ON public.promises_faith_author_grants FOR DELETE TO promises_runtime
 USING(current_setting('app.today_role',true)='admin');
CREATE OR REPLACE FUNCTION public.promises_faith_author(id uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.promises_faith_author_grants g
 JOIN public.promises_today_access a ON a.id=g.contributor_id
 JOIN public.promises_today_contributors c ON c.id=a.id
 WHERE a.id=$1 AND a.owner_id=current_setting('app.user_id',true) AND c.active)
 $$;
REVOKE ALL ON FUNCTION public.promises_faith_author(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_faith_author(uuid) TO promises_runtime;
GRANT UPDATE(title,content,faith,feature_slot,feature_until) ON public.promises_resources TO promises_runtime;
DROP POLICY IF EXISTS faith_resource_author_read ON public.promises_resources;
CREATE POLICY faith_resource_author_read ON public.promises_resources FOR SELECT TO promises_runtime
 USING(current_setting('app.ops_role',true)='faith_author' AND author_id=current_setting('app.user_id',true)
   AND public.promises_faith_author(contributor_id));
DROP POLICY IF EXISTS faith_resource_author_insert ON public.promises_resources;
CREATE POLICY faith_resource_author_insert ON public.promises_resources FOR INSERT TO promises_runtime
 WITH CHECK(current_setting('app.ops_role',true)='faith_author' AND author_id=current_setting('app.user_id',true)
   AND public.promises_faith_author(contributor_id) AND status IN ('draft','pending') AND faith IS NOT NULL AND NOT editorial
   AND feature_slot IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL);
DROP POLICY IF EXISTS faith_resource_author_edit ON public.promises_resources;
CREATE POLICY faith_resource_author_edit ON public.promises_resources FOR UPDATE TO promises_runtime
 USING(current_setting('app.ops_role',true)='faith_author' AND author_id=current_setting('app.user_id',true)
  AND public.promises_faith_author(contributor_id) AND status IN ('draft','rejected'))
 WITH CHECK(current_setting('app.ops_role',true)='faith_author' AND author_id=current_setting('app.user_id',true)
  AND public.promises_faith_author(contributor_id) AND status IN ('draft','pending') AND NOT editorial
  AND feature_slot IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL);
DROP POLICY IF EXISTS faith_resource_admin_insert ON public.promises_resources;
CREATE POLICY faith_resource_admin_insert ON public.promises_resources FOR INSERT TO promises_runtime
 WITH CHECK(current_setting('app.ops_role',true)='admin' AND author_id=current_setting('app.user_id',true)
  AND editorial AND contributor_id IS NULL AND status IN ('draft','pending') AND faith IS NOT NULL AND feature_slot IS NULL);
DROP POLICY IF EXISTS faith_resource_admin_edit ON public.promises_resources;
CREATE POLICY faith_resource_admin_edit ON public.promises_resources FOR UPDATE TO promises_runtime
 USING(current_setting('app.ops_role',true)='admin' AND editorial AND author_id=current_setting('app.user_id',true))
 WITH CHECK(current_setting('app.ops_role',true)='admin' AND editorial AND author_id=current_setting('app.user_id',true)
  AND (status<>'published' OR (reviewed_rights IS TRUE AND checked_readability IS TRUE AND reviewed_by=current_setting('app.user_id',true))));
-- Featuring content already independently reviewed must not change its reviewer.
DROP POLICY IF EXISTS faith_resource_admin_feature ON public.promises_resources;
CREATE POLICY faith_resource_admin_feature ON public.promises_resources FOR UPDATE TO promises_runtime
 USING(current_setting('app.ops_role',true)='admin' AND status='published' AND faith IS NOT NULL)
 WITH CHECK(current_setting('app.ops_role',true)='admin' AND status='published' AND faith IS NOT NULL
  AND reviewed_rights IS TRUE AND checked_readability IS TRUE);
CREATE TABLE IF NOT EXISTS public.promises_faith_bookmarks(
 owner_id text NOT NULL REFERENCES public.promises_profiles(owner_id) ON DELETE CASCADE,
 resource_id uuid NOT NULL REFERENCES public.promises_resources(id) ON DELETE CASCADE,
 PRIMARY KEY(owner_id,resource_id)
);
ALTER TABLE public.promises_faith_bookmarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_faith_bookmarks FROM PUBLIC,promises_runtime;
GRANT SELECT,INSERT,DELETE ON public.promises_faith_bookmarks TO promises_runtime;
DROP POLICY IF EXISTS faith_bookmark_owner ON public.promises_faith_bookmarks;
CREATE POLICY faith_bookmark_owner ON public.promises_faith_bookmarks TO promises_runtime
 USING(owner_id=current_setting('app.user_id',true))
 WITH CHECK(owner_id=current_setting('app.user_id',true));
DROP POLICY IF EXISTS resource_view ON public.promises_resources;
CREATE POLICY resource_view ON public.promises_resources FOR SELECT TO promises_runtime
 USING(current_setting('app.ops_role',true)='admin' OR
  (current_setting('app.ops_role',true)='minister' AND author_id=current_setting('app.user_id',true) AND faith IS NULL) OR
  (current_setting('app.ops_role',true)='member' AND status='published' AND
   (contributor_id IS NULL OR EXISTS(SELECT 1 FROM public.promises_today_contributors c WHERE c.id=contributor_id AND c.active))));
DROP POLICY IF EXISTS resource_submit ON public.promises_resources;
CREATE POLICY resource_submit ON public.promises_resources FOR INSERT TO promises_runtime
 WITH CHECK(current_setting('app.ops_role',true)='minister' AND author_id=current_setting('app.user_id',true)
  AND status='pending' AND faith IS NULL AND contributor_id IS NULL AND NOT editorial AND feature_slot IS NULL);
DROP POLICY IF EXISTS resource_control ON public.promises_resources;
CREATE POLICY resource_control ON public.promises_resources FOR UPDATE TO promises_runtime
 USING(current_setting('app.ops_role',true)='admin' AND author_id<>current_setting('app.user_id',true))
 WITH CHECK(current_setting('app.ops_role',true)='admin' AND reviewed_by=current_setting('app.user_id',true)
 AND (status<>'published' OR (reviewed_rights IS TRUE AND checked_readability IS TRUE)));
