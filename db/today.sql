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

-- Build 23: keep excerpt and existing delivery/snapshot identities unchanged.
DO $reflection$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.promises_today_days'::regclass AND conname='today_reflection_length') THEN
  ALTER TABLE public.promises_today_days ADD CONSTRAINT today_reflection_length CHECK(
    NOT (content ? 'reflection') OR (jsonb_typeof(content->'reflection')='string'
      AND char_length(btrim(content->>'reflection')) BETWEEN 1 AND 4500
      AND cardinality(regexp_split_to_array(btrim(content->>'reflection'), '\\s+')) BETWEEN 1 AND 250));
 END IF;
END $reflection$;

CREATE TABLE IF NOT EXISTS public.promises_today_revisions (
 card_id uuid NOT NULL REFERENCES public.promises_today_days(id),
 revision_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 previous_content jsonb NOT NULL,
 reflection text NOT NULL CHECK(char_length(reflection) BETWEEN 1 AND 4500
   AND cardinality(regexp_split_to_array(btrim(reflection), '\\s+')) BETWEEN 1 AND 250),
 at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.promises_today_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_today_revisions FROM PUBLIC,promises_runtime;

CREATE TABLE IF NOT EXISTS public.promises_today_votes (
 owner_id text NOT NULL,
 card_id uuid NOT NULL REFERENCES public.promises_today_days(id),
 direction text NOT NULL CHECK(direction IN ('up','down')),
 PRIMARY KEY(owner_id, card_id)
);
ALTER TABLE public.promises_today_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_today_votes FROM PUBLIC,promises_runtime;
GRANT SELECT,INSERT,UPDATE(direction),DELETE ON public.promises_today_votes TO promises_runtime;
DROP POLICY IF EXISTS today_read ON public.promises_today_votes;
DROP POLICY IF EXISTS today_insert ON public.promises_today_votes;
DROP POLICY IF EXISTS today_update ON public.promises_today_votes;
DROP POLICY IF EXISTS today_delete ON public.promises_today_votes;
CREATE POLICY today_read ON public.promises_today_votes FOR SELECT TO promises_runtime
 USING(current_setting('app.today_role',true)='member' AND owner_id=current_setting('app.user_id',true));
CREATE POLICY today_insert ON public.promises_today_votes FOR INSERT TO promises_runtime
 WITH CHECK(current_setting('app.today_role',true)='member' AND owner_id=current_setting('app.user_id',true)
  AND owner_id<>'today:public'
  AND EXISTS(SELECT 1 FROM public.promises_today_deliveries v WHERE v.owner_id=current_setting('app.user_id',true) AND v.card_id=promises_today_votes.card_id)
  AND EXISTS(SELECT 1 FROM public.promises_today_days d JOIN public.promises_today_series s ON s.id=d.series_id
    JOIN public.promises_today_contributors c ON c.id=s.contributor_id WHERE d.id=promises_today_votes.card_id AND s.status='published' AND c.active
    AND s.start_date+d.position<=(now() AT TIME ZONE 'Europe/London')::date));
CREATE POLICY today_update ON public.promises_today_votes FOR UPDATE TO promises_runtime
 USING(current_setting('app.today_role',true)='member' AND owner_id=current_setting('app.user_id',true))
 WITH CHECK(current_setting('app.today_role',true)='member' AND owner_id=current_setting('app.user_id',true)
  AND EXISTS(SELECT 1 FROM public.promises_today_deliveries v WHERE v.owner_id=current_setting('app.user_id',true) AND v.card_id=promises_today_votes.card_id)
  AND EXISTS(SELECT 1 FROM public.promises_today_days d JOIN public.promises_today_series s ON s.id=d.series_id
    JOIN public.promises_today_contributors c ON c.id=s.contributor_id WHERE d.id=promises_today_votes.card_id AND s.status='published' AND c.active
    AND s.start_date+d.position<=(now() AT TIME ZONE 'Europe/London')::date));
CREATE POLICY today_delete ON public.promises_today_votes FOR DELETE TO promises_runtime
 USING(current_setting('app.today_role',true)='member' AND owner_id=current_setting('app.user_id',true));

-- No editor or administrator may query individual reader identities. Counts
-- are deliberately withheld below five responses per devotional.
CREATE OR REPLACE FUNCTION public.promises_today_vote_insights()
RETURNS TABLE(card_id uuid,series_id uuid,day_position integer,up integer,down integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_catalog AS $$
 SELECT d.id,s.id,d.position,
 CASE WHEN count(v.card_id)>=5 THEN count(*) FILTER (WHERE direction='up')::int END,
 CASE WHEN count(v.card_id)>=5 THEN count(*) FILTER (WHERE direction='down')::int END
 FROM public.promises_today_days d JOIN public.promises_today_series s ON s.id=d.series_id
 JOIN public.promises_today_contributors c ON c.id=s.contributor_id
 LEFT JOIN public.promises_today_votes v ON v.card_id=d.id
 WHERE s.status IN ('published','retired') AND s.start_date+d.position<=(now() AT TIME ZONE 'Europe/London')::date
 AND (current_setting('app.today_role',true)='admin'
   OR (current_setting('app.today_role',true)='editor' AND c.active AND EXISTS(
    SELECT 1 FROM public.promises_today_access a WHERE a.id=s.contributor_id AND a.owner_id=current_setting('app.user_id',true))))
 GROUP BY d.id,s.id,d.position;
$$;
REVOKE ALL ON FUNCTION public.promises_today_vote_insights() FROM PUBLIC,promises_runtime;
GRANT EXECUTE ON FUNCTION public.promises_today_vote_insights() TO promises_runtime;

-- A reviewed revision replaces ONLY the current reflection; old saved snapshots,
-- excerpt, source, publication date, deliveries and stable card ID do not change.
CREATE OR REPLACE FUNCTION public.promises_today_revise(target uuid,expected text,updated text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_catalog AS $$
DECLARE old_content jsonb;
BEGIN
 IF current_setting('app.today_role',true) IS DISTINCT FROM 'admin'
 OR nullif(current_setting('app.user_id',true),'') IS NULL
 OR updated IS NULL OR char_length(btrim(updated)) NOT BETWEEN 1 AND 4500
 OR cardinality(regexp_split_to_array(btrim(updated), '\\s+')) NOT BETWEEN 1 AND 250 THEN RETURN false; END IF;
 SELECT d.content INTO old_content FROM public.promises_today_days d
 JOIN public.promises_today_series s ON s.id=d.series_id
 WHERE d.id=target AND s.status IN ('published','draft') FOR UPDATE OF d;
 IF NOT FOUND THEN RETURN false; END IF;
 IF old_content->>'reflection' IS NOT DISTINCT FROM updated THEN RETURN true; END IF;
 IF coalesce(old_content->>'reflection','') IS DISTINCT FROM expected THEN RETURN false; END IF;
 INSERT INTO public.promises_today_revisions(card_id,previous_content,reflection) VALUES(target,old_content,updated);
 UPDATE public.promises_today_days SET content=content||jsonb_build_object('reflection',updated) WHERE id=target;
 INSERT INTO public.promises_today_audit(actor_id,event,subject) VALUES(current_setting('app.user_id',true),'revise',target);
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.promises_today_revise(uuid,text,text) FROM PUBLIC,promises_runtime;
GRANT EXECUTE ON FUNCTION public.promises_today_revise(uuid,text,text) TO promises_runtime;

-- Revoke both active contributors and unused invitations atomically. An
-- unused invitation must not remain claimable after an administrator revokes it.
CREATE OR REPLACE FUNCTION public.promises_today_revoke(target uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_catalog AS $$
DECLARE uid text:=nullif(current_setting('app.user_id',true),''); removed integer; changed integer;
BEGIN
 IF current_setting('app.today_role',true) IS DISTINCT FROM 'admin' OR uid IS NULL THEN RETURN false; END IF;
 -- Lock the same access row updated by the claim procedure before locking
 -- the contributor. This serializes a concurrent claim and cancellation.
 PERFORM id FROM public.promises_today_access WHERE id=target FOR UPDATE;
 PERFORM id FROM public.promises_today_contributors WHERE id=target FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 DELETE FROM public.promises_today_access WHERE id=target AND owner_id IS NULL;
 GET DIAGNOSTICS removed=ROW_COUNT;
 UPDATE public.promises_today_contributors SET active=false WHERE id=target AND active;
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF removed+changed>0 THEN INSERT INTO public.promises_today_audit(actor_id,event,subject) VALUES(uid,'revoke',target); END IF;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.promises_today_revoke(uuid) FROM PUBLIC,promises_runtime;
GRANT EXECUTE ON FUNCTION public.promises_today_revoke(uuid) TO promises_runtime;
