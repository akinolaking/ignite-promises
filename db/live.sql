-- Run as the schema owner before production.sql. Reapplying is safe.
BEGIN;
CREATE TABLE IF NOT EXISTS promises_live_sessions (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{6}$'),
  owner_id text NOT NULL,
  request_key text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  mood_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '3 hours',
  ended_at timestamptz,
  UNIQUE (owner_id, request_key)
);
CREATE INDEX IF NOT EXISTS promises_live_expiry ON promises_live_sessions (expires_at);
CREATE TABLE IF NOT EXISTS promises_live_themes (
  code text NOT NULL REFERENCES promises_live_sessions(code) ON DELETE CASCADE,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  theme text NOT NULL CHECK (theme IN ('peace','hope','comfort','strength','gratitude','guidance')),
  PRIMARY KEY (code, token_hash)
);
REVOKE ALL ON promises_live_sessions, promises_live_themes FROM PUBLIC;
ALTER TABLE promises_live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE promises_live_themes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_live_sessions
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS relay_stream uuid,
  ADD COLUMN IF NOT EXISTS locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guest_limit smallint DEFAULT 5 CHECK (guest_limit = 5 OR guest_limit IS NULL);

-- Admission and responses have different lifetimes. A visitor may withdraw a
-- previous response even after leaving. Never store a raw key or a guest name.
CREATE TABLE IF NOT EXISTS public.promises_live_visits (
  code text NOT NULL REFERENCES public.promises_live_sessions(code) ON DELETE CASCADE,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  visitor uuid NOT NULL DEFAULT gen_random_uuid(),
  ticket bigint GENERATED ALWAYS AS IDENTITY,
  seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  waiting boolean NOT NULL DEFAULT true,
  blocked boolean NOT NULL DEFAULT false,
  audio_only boolean NOT NULL DEFAULT false,
  PRIMARY KEY (code, token_hash),
  UNIQUE (code, visitor)
);
CREATE INDEX IF NOT EXISTS promises_live_queue ON public.promises_live_visits(code, waiting, ticket) WHERE NOT blocked;
CREATE INDEX IF NOT EXISTS promises_live_heartbeat ON public.promises_live_visits(code, seen_at) WHERE NOT blocked;
-- A report survives ordinary room expiry. There is no join to a user profile,
-- and no participant text, IP address, SDP, audio or theme in the report.
CREATE TABLE IF NOT EXISTS public.promises_live_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9]{6}$'),
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  reason text NOT NULL CHECK (reason IN ('content','safety','sound')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz,
  UNIQUE(code,token_hash)
);
ALTER TABLE public.promises_live_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_live_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_live_visits, public.promises_live_reports FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.promises_clear_visits() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $clear$
BEGIN
  DELETE FROM public.promises_live_visits WHERE code = new.code;
  DELETE FROM public.promises_live_themes WHERE code = new.code;
  RETURN new;
END
$clear$;
REVOKE ALL ON FUNCTION public.promises_clear_visits() FROM PUBLIC;
DROP TRIGGER IF EXISTS promises_release_visits ON public.promises_live_sessions;
CREATE TRIGGER promises_release_visits AFTER UPDATE OF ended_at ON public.promises_live_sessions
FOR EACH ROW WHEN (new.ended_at IS NOT NULL) EXECUTE FUNCTION public.promises_clear_visits();

-- This function also runs inside WebRTC admission. One lock and the same
-- room-scoped digest cover screen, listener and co-host across all workers.
CREATE OR REPLACE FUNCTION public.promises_live_visit(op text, detail text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $visit$
DECLARE
  room text := current_setting('app.room_code', true);
  digest text := nullif(current_setting('app.token_hash', true), '');
  session_row public.promises_live_sessions%ROWTYPE;
  guest public.promises_live_visits%ROWTYPE;
  stamp timestamptz;
  available integer;
  place integer;
BEGIN
  IF digest IS NULL OR digest !~ '^[a-f0-9]{64}$' OR nullif(current_setting('app.user_id',true),'') IS NOT NULL
     OR op IS NULL OR op NOT IN ('join','share','depart','listen','report') THEN RETURN '{"error":"forbidden"}'; END IF;
  -- A Pro heartbeat has no last-seat race. A shared row lock permits
  -- different visitors to renew concurrently but excludes close, lock,
  -- revocation and plan changes. Lease expiry is also applied by readers.
  IF op='join' THEN
    SELECT * INTO session_row FROM public.promises_live_sessions
      WHERE code=room AND guest_limit IS NULL FOR SHARE;
    IF FOUND THEN
      stamp:=clock_timestamp();
      IF session_row.ended_at IS NOT NULL OR session_row.expires_at<=stamp THEN RETURN '{"error":"ended"}'; END IF;
      IF session_row.starts_at>stamp THEN RETURN '{"scheduled":true}'; END IF;
      IF session_row.locked THEN
        SELECT * INTO guest FROM public.promises_live_visits WHERE code=room AND token_hash=digest;
        IF guest.blocked THEN RETURN '{"error":"blocked"}'; END IF;
        IF guest.code IS NULL OR guest.waiting OR guest.seen_at<=stamp-interval '45 seconds'
          THEN RETURN '{"locked":true}'; END IF;
      END IF;
      INSERT INTO public.promises_live_visits AS v (code,token_hash,seen_at,waiting)
        VALUES(room,digest,stamp,false)
        ON CONFLICT(code,token_hash) DO UPDATE SET
          seen_at=greatest(v.seen_at,EXCLUDED.seen_at),waiting=false,audio_only=false
          WHERE NOT v.blocked
        RETURNING * INTO guest;
      IF NOT FOUND THEN RETURN '{"error":"blocked"}'; END IF;
      RETURN jsonb_build_object('admitted',true,'visitor',guest.visitor,'relay',session_row.relay_stream);
    END IF;
  END IF;
  SELECT * INTO session_row FROM public.promises_live_sessions WHERE code=room FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"error":"missing"}'; END IF;
  stamp := clock_timestamp();
  IF session_row.ended_at IS NOT NULL OR session_row.expires_at <= stamp THEN RETURN '{"error":"ended"}'; END IF;
  IF session_row.starts_at > stamp THEN RETURN '{"scheduled":true}'; END IF;
  DELETE FROM public.promises_live_visits WHERE code=room AND NOT blocked AND seen_at <= stamp - interval '45 seconds';
  SELECT * INTO guest FROM public.promises_live_visits WHERE code=room AND token_hash=digest;
  IF op='depart' THEN
    DELETE FROM public.promises_live_visits WHERE code=room AND token_hash=digest AND NOT blocked;
    RETURN '{"departed":true}';
  ELSIF op='report' THEN
    IF guest.code IS NULL OR guest.waiting THEN RETURN '{"error":"forbidden"}'; END IF;
    INSERT INTO public.promises_live_reports(code,token_hash,reason) VALUES(room,digest,detail) ON CONFLICT DO NOTHING;
    RETURN '{"reported":true}';
  ELSIF op='share' AND detail IS NULL THEN
    DELETE FROM public.promises_live_themes WHERE code=room AND token_hash=digest;
  END IF;
  IF guest.blocked THEN RETURN '{"error":"blocked"}'; END IF;
  IF session_row.locked AND (guest.code IS NULL OR guest.waiting) THEN RETURN '{"locked":true}'; END IF;
  IF guest.code IS NULL THEN
    INSERT INTO public.promises_live_visits(code,token_hash,seen_at,waiting,audio_only)
      VALUES(room,digest,stamp,session_row.guest_limit IS NOT NULL,op='listen') RETURNING * INTO guest;
  ELSE
    UPDATE public.promises_live_visits SET seen_at=stamp, audio_only=(audio_only AND op='listen')
      WHERE code=room AND token_hash=digest;
  END IF;
  IF guest.waiting THEN
    -- Promote the oldest tickets first, including when a newcomer polls first.
    IF session_row.guest_limit IS NOT NULL THEN
      SELECT greatest(0,session_row.guest_limit-count(*)) INTO available
        FROM public.promises_live_visits WHERE code=room AND NOT waiting AND NOT blocked;
    END IF;
    UPDATE public.promises_live_visits SET waiting=false WHERE code=room AND ticket IN
      (SELECT ticket FROM public.promises_live_visits WHERE code=room AND waiting AND NOT blocked
       ORDER BY ticket LIMIT available);
    IF EXISTS (SELECT 1 FROM public.promises_live_visits WHERE code=room AND token_hash=digest AND waiting) THEN
      IF op='listen' AND guest.audio_only THEN
        DELETE FROM public.promises_live_visits WHERE code=room AND token_hash=digest;
        RETURN '{"error":"full"}';
      END IF;
      SELECT count(*) INTO place FROM public.promises_live_visits
        WHERE code=room AND waiting AND NOT blocked AND ticket<=guest.ticket;
      RETURN jsonb_build_object('waiting',true,'position',place);
    END IF;
  END IF;
  IF op='share' AND detail IS NOT NULL THEN
    INSERT INTO public.promises_live_themes(code, token_hash, theme) VALUES(room,digest,detail)
      ON CONFLICT(code, token_hash) DO UPDATE SET theme=EXCLUDED.theme;
  END IF;
  RETURN jsonb_build_object('admitted',true,'visitor',guest.visitor,'relay',session_row.relay_stream);
END
$visit$;
REVOKE ALL ON FUNCTION public.promises_live_visit(text,text) FROM PUBLIC;
-- The app verifies the HMAC on probes. This routine has no access to the
-- signing key and returns only room status and revoked, ephemeral visitor IDs.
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
      THEN RETURN '{"error":"forbidden"}'; END IF;
    SELECT coalesce(jsonb_agg(visitor),'[]'::jsonb) INTO revoked FROM public.promises_live_visits
      WHERE code=room AND blocked;
    RETURN jsonb_build_object('active',true,'revoked',revoked);
  END IF;
  IF uid IS DISTINCT FROM stage.owner_id THEN RETURN '{"error":"forbidden"}'; END IF;
  IF op='openRelay' AND stream IS NOT NULL THEN
    UPDATE public.promises_live_sessions SET relay_stream=stream, guest_limit=NULL WHERE code=room;
  ELSIF op='closeRelay' THEN
    UPDATE public.promises_live_sessions SET relay_stream=NULL WHERE code=room;
  ELSE RETURN '{"error":"forbidden"}';
  END IF;
  RETURN '{"ok":true}';
END
$relay$;
REVOKE ALL ON FUNCTION public.promises_live_relay(text,uuid) FROM PUBLIC;
COMMIT;

-- The application clears responses at host close, denies reads on expiry and
-- purges the host’s own expired sessions on creation. Schedule as owner for all hosts
-- DELETE FROM promises_live_sessions WHERE expires_at <= now();
