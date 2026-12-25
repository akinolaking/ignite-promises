-- Scope free-tier Clerk email reverification to actual staff assignments only.
-- Never expose a staff directory or invitation email from this helper.
CREATE OR REPLACE FUNCTION public.promises_staff_mfa_eligible(verified_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.promises_assignments
 WHERE user_id=current_setting('app.user_id',true) AND expires_at>now())
 OR EXISTS(SELECT 1 FROM public.promises_reviewers WHERE reviewer_id=current_setting('app.user_id',true) AND expires_at>now())
 OR EXISTS(SELECT 1 FROM public.promises_today_access a JOIN public.promises_today_contributors c USING(id)
 WHERE ((a.owner_id=current_setting('app.user_id',true) AND c.active AND a.email=verified_email) OR (a.owner_id IS NULL AND a.email=verified_email)))
$$;
REVOKE ALL ON FUNCTION public.promises_staff_mfa_eligible(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_staff_mfa_eligible(text) TO promises_runtime;
