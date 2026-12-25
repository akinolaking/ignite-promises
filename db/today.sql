-- Daily devotional storage. Publication and membership are independent of private feelings.
CREATE TABLE IF NOT EXISTS public.promises_today_contributors (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, ministry text NOT NULL,
 avatar text, active boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.promises_today_access (
 id uuid PRIMARY KEY REFERENCES public.promises_today_contributors(id), email text NOT NULL UNIQUE,
 owner_id text UNIQUE
);
CREATE TABLE IF NOT EXISTS public.promises_today_series (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contributor_id uuid NOT NULL REFERENCES public.promises_today_contributors(id),
 title text NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','retired')),
 start_date date CHECK(EXTRACT(DOW FROM start_date)=5), is_default boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(status='draft' OR start_date IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS promises_today_default_week ON public.promises_today_series(start_date) WHERE status='published' AND is_default;
CREATE TABLE IF NOT EXISTS public.promises_today_days (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), series_id uuid NOT NULL REFERENCES public.promises_today_series(id),
 position int NOT NULL CHECK(position BETWEEN 0 AND 6), content jsonb NOT NULL,
 UNIQUE(series_id,position), CHECK(char_length(content->>'excerpt') BETWEEN 1 AND 250)
);
CREATE TABLE IF NOT EXISTS public.promises_today_follows (
 owner_id text NOT NULL, contributor_id uuid NOT NULL REFERENCES public.promises_today_contributors(id),
 PRIMARY KEY(owner_id,contributor_id)
);
CREATE TABLE IF NOT EXISTS public.promises_today_deliveries (
 owner_id text NOT NULL, day date NOT NULL, card_id uuid NOT NULL REFERENCES public.promises_today_days(id),
 PRIMARY KEY(owner_id,day)
);
CREATE TABLE IF NOT EXISTS public.promises_today_saves (
 owner_id text NOT NULL, card_id uuid NOT NULL REFERENCES public.promises_today_days(id),
 snapshot jsonb NOT NULL, saved_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(owner_id,card_id)
);
CREATE TABLE IF NOT EXISTS public.promises_today_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id text NOT NULL, event text NOT NULL,
 subject uuid NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
DO $today$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['contributors','access','series','days','follows','deliveries','saves','audit'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY','promises_today_'||tbl);
   EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,promises_runtime','promises_today_'||tbl);
   EXECUTE format('DROP POLICY IF EXISTS today_read ON public.%I','promises_today_'||tbl);
   EXECUTE format('DROP POLICY IF EXISTS today_insert ON public.%I','promises_today_'||tbl);
   EXECUTE format('DROP POLICY IF EXISTS today_update ON public.%I','promises_today_'||tbl);
   EXECUTE format('DROP POLICY IF EXISTS today_delete ON public.%I','promises_today_'||tbl);
 END LOOP;
END $today$;
GRANT SELECT,INSERT,UPDATE(active) ON public.promises_today_contributors TO promises_runtime;
GRANT SELECT,INSERT,UPDATE(owner_id) ON public.promises_today_access TO promises_runtime;
GRANT SELECT,INSERT,UPDATE(status,start_date,is_default) ON public.promises_today_series TO promises_runtime;
GRANT SELECT,INSERT ON public.promises_today_days TO promises_runtime;
GRANT SELECT,INSERT,DELETE ON public.promises_today_follows,public.promises_today_saves TO promises_runtime;
GRANT SELECT,INSERT ON public.promises_today_deliveries,public.promises_today_audit TO promises_runtime;

CREATE POLICY today_read ON public.promises_today_access FOR SELECT TO promises_runtime USING (
 current_setting('app.today_role',true)='admin' OR owner_id=current_setting('app.user_id',true)
 OR (current_setting('app.today_role',true)='claim' AND owner_id IS NULL AND email=current_setting('app.today_email',true)));
CREATE POLICY today_insert ON public.promises_today_access FOR INSERT TO promises_runtime WITH CHECK(current_setting('app.today_role',true)='admin' AND owner_id IS NULL);
CREATE POLICY today_update ON public.promises_today_access FOR UPDATE TO promises_runtime USING (
 current_setting('app.today_role',true)='claim' AND owner_id IS NULL AND email=current_setting('app.today_email',true))
 WITH CHECK(owner_id=current_setting('app.user_id',true) AND email=current_setting('app.today_email',true));
CREATE POLICY today_read ON public.promises_today_contributors FOR SELECT TO promises_runtime USING (
 active OR current_setting('app.today_role',true)='admin'
 OR EXISTS(SELECT 1 FROM public.promises_today_access a WHERE a.id=promises_today_contributors.id));
CREATE POLICY today_insert ON public.promises_today_contributors FOR INSERT TO promises_runtime WITH CHECK(current_setting('app.today_role',true)='admin' AND NOT active);
CREATE POLICY today_update ON public.promises_today_contributors FOR UPDATE TO promises_runtime USING (
 current_setting('app.today_role',true)='admin' OR (current_setting('app.today_role',true)='claim' AND EXISTS(
 SELECT 1 FROM public.promises_today_access a WHERE a.id=promises_today_contributors.id AND a.owner_id=current_setting('app.user_id',true))))
 WITH CHECK(current_setting('app.today_role',true)='admin' OR (current_setting('app.today_role',true)='claim' AND active AND EXISTS(
 SELECT 1 FROM public.promises_today_access a WHERE a.id=promises_today_contributors.id AND a.owner_id=current_setting('app.user_id',true))));
CREATE POLICY today_read ON public.promises_today_series FOR SELECT TO promises_runtime USING (
 (status='published' AND start_date<=(now() AT TIME ZONE 'Europe/London')::date AND EXISTS(SELECT 1 FROM public.promises_today_contributors c WHERE c.id=contributor_id AND c.active))
 OR current_setting('app.today_role',true)='admin'
 OR (current_setting('app.today_role',true)='editor' AND EXISTS(SELECT 1 FROM public.promises_today_access a WHERE a.id=contributor_id AND a.owner_id=current_setting('app.user_id',true))));
CREATE POLICY today_insert ON public.promises_today_series FOR INSERT TO promises_runtime WITH CHECK(status='draft' AND start_date IS NULL AND NOT is_default AND (
 current_setting('app.today_role',true)='admin' OR (current_setting('app.today_role',true)='editor' AND EXISTS(
 SELECT 1 FROM public.promises_today_access a JOIN public.promises_today_contributors c ON c.id=a.id WHERE a.id=contributor_id AND a.owner_id=current_setting('app.user_id',true) AND c.active))));
CREATE POLICY today_update ON public.promises_today_series FOR UPDATE TO promises_runtime USING(current_setting('app.today_role',true)='admin') WITH CHECK(current_setting('app.today_role',true)='admin');
CREATE POLICY today_read ON public.promises_today_days FOR SELECT TO promises_runtime USING (
 EXISTS(SELECT 1 FROM public.promises_today_series s WHERE s.id=series_id AND (
 current_setting('app.today_role',true)='admin' OR (current_setting('app.today_role',true)='editor' AND EXISTS(
 SELECT 1 FROM public.promises_today_access a WHERE a.id=s.contributor_id AND a.owner_id=current_setting('app.user_id',true)))
 OR (s.status='published' AND s.start_date+position<=(now() AT TIME ZONE 'Europe/London')::date))));
CREATE POLICY today_insert ON public.promises_today_days FOR INSERT TO promises_runtime WITH CHECK(
 EXISTS(SELECT 1 FROM public.promises_today_series s WHERE s.id=series_id AND s.status='draft' AND (
 current_setting('app.today_role',true)='admin' OR (current_setting('app.today_role',true)='editor' AND EXISTS(
 SELECT 1 FROM public.promises_today_access a WHERE a.id=s.contributor_id AND a.owner_id=current_setting('app.user_id',true))))));
DO $today$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['follows','deliveries','saves'] LOOP
  EXECUTE format('CREATE POLICY today_read ON public.%I FOR SELECT TO promises_runtime USING(owner_id=current_setting(''app.user_id'',true))','promises_today_'||tbl);
  EXECUTE format('CREATE POLICY today_insert ON public.%I FOR INSERT TO promises_runtime WITH CHECK(owner_id=current_setting(''app.user_id'',true))','promises_today_'||tbl);
  EXECUTE format('CREATE POLICY today_delete ON public.%I FOR DELETE TO promises_runtime USING(owner_id=current_setting(''app.user_id'',true))','promises_today_'||tbl);
 END LOOP;
END $today$;
CREATE POLICY today_read ON public.promises_today_audit FOR SELECT TO promises_runtime USING(current_setting('app.today_role',true)='admin');
CREATE POLICY today_insert ON public.promises_today_audit FOR INSERT TO promises_runtime WITH CHECK(actor_id=current_setting('app.user_id',true) AND current_setting('app.today_role',true) IN ('admin','editor','claim'));
-- Atomic claim: only an unclaimed invitation for the verified email can activate a profile.
CREATE OR REPLACE FUNCTION public.promises_today_claim() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_catalog AS $$
DECLARE target uuid; uid text:=current_setting('app.user_id',true); email_value text:=current_setting('app.today_email',true);
BEGIN
 IF current_setting('app.today_role',true) IS DISTINCT FROM 'claim' OR uid IS NULL OR uid='' OR email_value IS NULL OR email_value='' THEN RETURN NULL; END IF;
 UPDATE public.promises_today_access SET owner_id=uid WHERE email=email_value AND owner_id IS NULL RETURNING id INTO target;
 IF target IS NULL THEN RETURN NULL; END IF;
 UPDATE public.promises_today_contributors SET active=true WHERE id=target;
 INSERT INTO public.promises_today_audit(actor_id,event,subject) VALUES(uid,'claim',target);
 RETURN target;
END; $$;
REVOKE ALL ON FUNCTION public.promises_today_claim() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_today_claim() TO promises_runtime;
-- The runtime cannot directly reactivate a previously revoked profile or claim access.
REVOKE UPDATE(owner_id) ON public.promises_today_access FROM promises_runtime;
REVOKE UPDATE(active) ON public.promises_today_contributors FROM promises_runtime;
GRANT UPDATE(active) ON public.promises_today_contributors TO promises_runtime;
DROP POLICY IF EXISTS today_update ON public.promises_today_contributors;
CREATE POLICY today_update ON public.promises_today_contributors FOR UPDATE TO promises_runtime USING(current_setting('app.today_role',true)='admin') WITH CHECK(current_setting('app.today_role',true)='admin');
