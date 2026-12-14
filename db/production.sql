-- Apply as the schema owner after schema.sql and live.sql on the same branch.
-- Provision the runtime password separately. Never use the owner URL in the app.
BEGIN;
-- Existing permissive policies combine with OR. Refuse unexpected access
-- rather than silently retaining a second path around the application policies.
DROP POLICY IF EXISTS promises_profile_owner ON public.promises_profiles;
DROP POLICY IF EXISTS promises_entry_owner ON public.promises_entries;
DROP POLICY IF EXISTS promises_room_view ON public.promises_live_sessions;
DROP POLICY IF EXISTS promises_room_create ON public.promises_live_sessions;
DROP POLICY IF EXISTS promises_room_close ON public.promises_live_sessions;
DROP POLICY IF EXISTS promises_room_expire ON public.promises_live_sessions;
DROP POLICY IF EXISTS promises_theme_view ON public.promises_live_themes;
DROP POLICY IF EXISTS promises_theme_insert ON public.promises_live_themes;
DROP POLICY IF EXISTS promises_theme_update ON public.promises_live_themes;
DROP POLICY IF EXISTS promises_theme_remove ON public.promises_live_themes;

DO $migration$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'promises_runtime') THEN
    CREATE ROLE promises_runtime LOGIN NOINHERIT;
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles r WHERE rolname = 'promises_runtime'
      AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication
           OR NOT rolcanlogin OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid)
           OR EXISTS (SELECT 1 FROM pg_class WHERE relowner = r.oid)
           OR EXISTS (SELECT 1 FROM pg_database WHERE datdba = r.oid)
           OR has_schema_privilege(r.oid, 'public', 'CREATE'))
  ) THEN
    RAISE EXCEPTION 'promises_runtime must be an unprivileged, non-owner login';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policy WHERE polpermissive
      AND (0 = ANY(polroles) OR 'promises_runtime'::regrole = ANY(polroles))
      AND polrelid IN ('public.promises_profiles'::regclass, 'public.promises_entries'::regclass,
                       'public.promises_live_sessions'::regclass, 'public.promises_live_themes'::regclass)
  ) THEN
    RAISE EXCEPTION 'Review existing permissive policies before deploying';
  END IF;
END
$migration$;

GRANT USAGE ON SCHEMA public TO promises_runtime;
REVOKE ALL ON public.promises_profiles, public.promises_entries,
  public.promises_live_sessions, public.promises_live_themes FROM PUBLIC, promises_runtime;

-- Called at the start of each transaction. The third set_config argument
-- clears all three settings on commit or rollback, including pooled connections.
CREATE OR REPLACE FUNCTION public.promises_set_context(uid text, room text, digest text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $context$
BEGIN
  IF current_user <> 'promises_runtime'
     OR NOT row_security_active('public.promises_profiles')
     OR NOT row_security_active('public.promises_entries')
     OR NOT row_security_active('public.promises_live_sessions')
     OR NOT row_security_active('public.promises_live_themes') THEN
    RAISE EXCEPTION 'Database isolation unavailable';
  END IF;
  IF uid IS NULL OR room IS NULL OR digest IS NULL OR (uid = '' AND room = '')
     OR (room <> '' AND room !~ '^[A-Z0-9]{6}$')
     OR (digest <> '' AND (room = '' OR uid <> '' OR digest !~ '^[0-9a-f]{64}$')) THEN
    RAISE EXCEPTION 'Invalid database context';
  END IF;
  PERFORM set_config('app.user_id', uid, true),
          set_config('app.room_code', room, true),
          set_config('app.token_hash', digest, true);
END
$context$;
REVOKE ALL ON FUNCTION public.promises_set_context(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_set_context(text, text, text) TO promises_runtime;

GRANT SELECT (owner_id, profile), INSERT (owner_id, profile), UPDATE (profile)
  ON public.promises_profiles TO promises_runtime;
GRANT SELECT (id, owner_id, day, mood_id, ref, reflection, created_at),
  INSERT (owner_id, day, mood_id, ref, reflection), UPDATE (mood_id, ref, reflection), DELETE
  ON public.promises_entries TO promises_runtime;

CREATE POLICY promises_profile_owner ON public.promises_profiles TO promises_runtime
  USING (owner_id = nullif(current_setting('app.user_id', true), ''))
  WITH CHECK (owner_id = nullif(current_setting('app.user_id', true), ''));
CREATE POLICY promises_entry_owner ON public.promises_entries TO promises_runtime
  USING (owner_id = nullif(current_setting('app.user_id', true), ''))
  WITH CHECK (owner_id = nullif(current_setting('app.user_id', true), ''));

GRANT SELECT (code, owner_id, request_key, title, mood_id, expires_at, ended_at),
  INSERT (code, owner_id, request_key, title, mood_id), UPDATE (ended_at), DELETE
  ON public.promises_live_sessions TO promises_runtime;
GRANT SELECT (code, token_hash, theme), INSERT (code, token_hash, theme), UPDATE (theme), DELETE
  ON public.promises_live_themes TO promises_runtime;

-- Host creation, retry and its summary have a verified user but no code yet.
CREATE POLICY promises_room_view ON public.promises_live_sessions FOR SELECT TO promises_runtime
  USING (code = current_setting('app.room_code', true)
         OR (current_setting('app.room_code', true) = ''
             AND owner_id = nullif(current_setting('app.user_id', true), '')));
CREATE POLICY promises_room_create ON public.promises_live_sessions FOR INSERT TO promises_runtime
  WITH CHECK (owner_id = nullif(current_setting('app.user_id', true), '')
              AND current_setting('app.room_code', true) = '');

-- A voter needs FOR SHARE to serialize against closing. Only the host can
-- write ended_at, and no participant can reopen or rename a room.
CREATE POLICY promises_room_close ON public.promises_live_sessions FOR UPDATE TO promises_runtime
  USING (code = current_setting('app.room_code', true)
         AND (owner_id = nullif(current_setting('app.user_id', true), '')
              OR nullif(current_setting('app.token_hash', true), '') IS NOT NULL))
  WITH CHECK (code = current_setting('app.room_code', true)
              AND owner_id = nullif(current_setting('app.user_id', true), '')
              AND ended_at IS NOT NULL);
CREATE POLICY promises_room_expire ON public.promises_live_sessions FOR DELETE TO promises_runtime
  USING (owner_id = nullif(current_setting('app.user_id', true), '') AND expires_at <= now());

-- Grouped counts for the addressed room. Only the API receives rows.
CREATE POLICY promises_theme_view ON public.promises_live_themes FOR SELECT TO promises_runtime
  USING (EXISTS (SELECT 1 FROM public.promises_live_sessions s
                 WHERE s.code = promises_live_themes.code));
CREATE POLICY promises_theme_insert ON public.promises_live_themes FOR INSERT TO promises_runtime
  WITH CHECK (code = current_setting('app.room_code', true)
              AND token_hash = current_setting('app.token_hash', true)
              AND EXISTS (SELECT 1 FROM public.promises_live_sessions s
                          WHERE s.code = promises_live_themes.code
                            AND s.ended_at IS NULL AND s.expires_at > now()));
CREATE POLICY promises_theme_update ON public.promises_live_themes FOR UPDATE TO promises_runtime
  USING (code = current_setting('app.room_code', true)
         AND token_hash = current_setting('app.token_hash', true)
         AND EXISTS (SELECT 1 FROM public.promises_live_sessions s
                     WHERE s.code = promises_live_themes.code
                       AND s.ended_at IS NULL AND s.expires_at > now()));
CREATE POLICY promises_theme_remove ON public.promises_live_themes FOR DELETE TO promises_runtime
  USING (code = current_setting('app.room_code', true)
         AND (token_hash = current_setting('app.token_hash', true)
              OR EXISTS (SELECT 1 FROM public.promises_live_sessions s
                         WHERE s.code = promises_live_themes.code AND s.ended_at IS NOT NULL
                           AND s.owner_id = nullif(current_setting('app.user_id', true), ''))));
COMMIT;
