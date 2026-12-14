-- Apply after live.sql and production.sql. No audio samples are stored here.
BEGIN;
CREATE TABLE IF NOT EXISTS public.promises_live_audio (
  code text PRIMARY KEY REFERENCES public.promises_live_sessions(code) ON DELETE CASCADE,
  stream uuid NOT NULL DEFAULT gen_random_uuid(),
  listener_limit smallint NOT NULL CHECK (listener_limit BETWEEN 1 AND 12),
  seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.promises_live_seats (
  code text NOT NULL REFERENCES public.promises_live_audio(code) ON DELETE CASCADE,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  listener uuid NOT NULL DEFAULT gen_random_uuid(),
  seen_at timestamptz NOT NULL DEFAULT now(),
  offer text CHECK (octet_length(offer) <= 16384),
  answer text CHECK (octet_length(answer) <= 16384),
  connected boolean NOT NULL DEFAULT false,
  PRIMARY KEY (code, token_hash),
  UNIQUE (code, listener)
);
REVOKE ALL ON public.promises_live_audio, public.promises_live_seats FROM PUBLIC, promises_runtime;
ALTER TABLE public.promises_live_audio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_live_seats ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS promises_audio_expiry ON public.promises_live_audio (seen_at);
-- At most one active delegate per room. Only the digest of an unused invitation is retained.
CREATE TABLE IF NOT EXISTS public.promises_live_delegate (
  code text PRIMARY KEY REFERENCES public.promises_live_sessions(code) ON DELETE CASCADE,
  invitation text CHECK (invitation ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  member text,
  may_end boolean NOT NULL DEFAULT false,
  CHECK ((invitation IS NULL) <> (member IS NULL))
);
REVOKE ALL ON public.promises_live_delegate FROM PUBLIC, promises_runtime;
ALTER TABLE public.promises_live_delegate ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_live_delegate ADD COLUMN IF NOT EXISTS guest_hash text,
  ADD COLUMN IF NOT EXISTS invited_seat uuid,
  ADD COLUMN IF NOT EXISTS may_cue boolean NOT NULL DEFAULT false;
-- Explicitly remove the old signature. There is no alternate entry point
-- through which an invitation can bypass admission.
DROP FUNCTION IF EXISTS public.promises_live_moderate(text,text,boolean,uuid);
CREATE OR REPLACE FUNCTION public.promises_live_moderate(
  op text, hashed text, allow_end boolean, target uuid, guest_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $role$
DECLARE
  room text := current_setting('app.room_code', true);
  uid text := nullif(current_setting('app.user_id', true), '');
  host_id text;
  linked public.promises_live_delegate%ROWTYPE;
  audience jsonb;
  participants jsonb;
  waiting_count int;
  secured boolean;
  protected_room boolean;
  pending jsonb;
  health jsonb;
  named_seat uuid;
BEGIN
  IF uid IS NULL THEN RETURN '{"error":"forbidden"}'; END IF;
  SELECT owner_id,pass_hash IS NOT NULL INTO host_id,protected_room FROM public.promises_live_sessions
    WHERE code = room AND ended_at IS NULL AND expires_at > clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"error":"ended"}'; END IF;
  IF op IN ('delegate','revokeRole') THEN
    IF uid IS DISTINCT FROM host_id THEN RETURN '{"error":"forbidden"}'; END IF;
    IF op='delegate' AND ((protected_room AND target IS NULL) OR (target IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.promises_live_visits WHERE code=room AND visitor=target AND NOT waiting
        AND NOT blocked AND seen_at>clock_timestamp()-interval '45 seconds'
    ))) THEN RETURN '{"error":"forbidden"}'; END IF;
    DELETE FROM public.promises_live_delegate WHERE code=room;
    IF op='delegate' THEN
      INSERT INTO public.promises_live_delegate(code,invitation,expires_at,may_end,invited_seat,may_cue)
        VALUES(room,hashed,clock_timestamp()+interval '10 minutes',allow_end,target,coalesce(guest_key='cue',false));
    END IF;
    RETURN '{"ok":true}';
  END IF;
  IF uid<>host_id AND NOT EXISTS (
    SELECT 1 FROM public.promises_live_visits WHERE code=room AND token_hash=guest_key
      AND NOT waiting AND NOT blocked AND seen_at>clock_timestamp()-interval '45 seconds'
  ) THEN RETURN '{"error":"forbidden"}'; END IF;
  IF op='acceptRole' THEN
    SELECT visitor INTO named_seat FROM public.promises_live_visits WHERE code=room AND token_hash=guest_key;
    UPDATE public.promises_live_delegate SET invitation=NULL, member=uid, guest_hash=guest_key
      WHERE code=room AND invitation=hashed AND expires_at>clock_timestamp() AND uid<>host_id
        AND (invited_seat IS NULL OR invited_seat=named_seat);
    IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
  END IF;
  SELECT * INTO linked FROM public.promises_live_delegate WHERE code=room;
  IF uid<>host_id AND (uid IS DISTINCT FROM linked.member OR guest_key IS DISTINCT FROM linked.guest_hash)
    THEN RETURN '{"error":"forbidden"}'; END IF;
  IF op='rotatePass' THEN
    IF uid<>host_id OR NOT protected_room OR hashed IS NULL OR hashed !~ '^[0-9a-f]{64}$'
      THEN RETURN '{"error":"forbidden"}'; END IF;
    UPDATE public.promises_live_sessions SET pass_hash=hashed,
      pass_until=least(expires_at,greatest(clock_timestamp(),starts_at)+interval '30 minutes')
      WHERE code=room;
    DELETE FROM public.promises_live_visits WHERE code=room AND waiting AND NOT blocked;
    RETURN jsonb_build_object('ok',true,'until',(SELECT pass_until FROM public.promises_live_sessions WHERE code=room));
  ELSIF op='approveGuest' THEN
    IF uid<>host_id OR NOT protected_room THEN RETURN '{"error":"forbidden"}'; END IF;
    UPDATE public.promises_live_visits SET approved=true WHERE code=room AND visitor=target
      AND waiting AND NOT blocked AND seen_at>clock_timestamp()-interval '45 seconds'
      AND EXISTS(SELECT 1 FROM public.promises_live_sessions WHERE code=room AND NOT locked AND pass_until>clock_timestamp());
    IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
  ELSIF op='cue' THEN
    IF uid<>host_id AND NOT coalesce(linked.may_cue,false) THEN RETURN '{"error":"forbidden"}'; END IF;
    IF hashed IS NULL OR hashed::jsonb->>'caption' ~ '[<>[:cntrl:]]' THEN RETURN '{"error":"forbidden"}'; END IF;
    UPDATE public.promises_live_sessions SET mood_id=hashed::jsonb->>'moodId',
       caption=hashed::jsonb->>'caption',cue_at=clock_timestamp() WHERE code=room;
    RETURN jsonb_build_object('ok',true,'code',room);
  ELSIF op IN ('lock','unlock') THEN
    IF uid<>host_id THEN RETURN '{"error":"forbidden"}'; END IF;
    UPDATE public.promises_live_sessions SET locked=(op='lock') WHERE code=room;
  ELSIF op='removeGuest' THEN
    UPDATE public.promises_live_visits SET blocked=true WHERE code=room AND visitor=target AND NOT blocked;
    IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
  ELSIF op='removeListener' THEN
    DELETE FROM public.promises_live_seats WHERE code=room AND listener=target;
  ELSIF op='haltAudio' THEN
    UPDATE public.promises_live_sessions SET relay_stream=NULL,relay_phone_until=NULL WHERE code=room;
    DELETE FROM public.promises_live_audio WHERE code=room;
  ELSIF op='delegateEnd' THEN
    IF uid IS DISTINCT FROM linked.member OR linked.may_end IS NOT TRUE THEN RETURN '{"error":"forbidden"}'; END IF;
    UPDATE public.promises_live_sessions SET ended_at=now() WHERE code=room;
    DELETE FROM public.promises_live_themes WHERE code=room;
    RETURN '{"ended":true}';
  END IF;
  SELECT coalesce(jsonb_agg(listener ORDER BY listener), '[]'::jsonb) INTO audience
    FROM public.promises_live_seats WHERE code=room AND seen_at>clock_timestamp()-interval '25 seconds';
  IF uid=host_id AND protected_room THEN
    SELECT coalesce(jsonb_agg(visitor ORDER BY ticket),'[]'::jsonb) INTO pending
      FROM (SELECT visitor,ticket FROM public.promises_live_visits WHERE code=room AND waiting AND NOT approved
        AND NOT blocked AND seen_at>clock_timestamp()-interval '45 seconds' ORDER BY ticket LIMIT 50) fresh;
  END IF;
  SELECT jsonb_build_object('present',count(*),
      'started',count(play_delay),'withinFive',count(*) FILTER(WHERE play_delay<=5000),
      'reconnects',coalesce(sum(reconnects),0),'loss',coalesce(sum(packets_lost),0),
      'stalls',coalesce(sum(stalls),0),'stalled',coalesce(sum(stalled_ms),0),
      'heard',coalesce(sum(heard_ms),0),'waitingAudio',count(*) FILTER(WHERE audio_poll>clock_timestamp()-interval '16 seconds'))
    INTO health FROM public.promises_live_visits WHERE code=room AND NOT blocked AND NOT waiting
      AND seen_at>clock_timestamp()-interval '45 seconds';
  SELECT locked INTO secured FROM public.promises_live_sessions WHERE code=room;
  SELECT count(*) INTO waiting_count FROM public.promises_live_visits
    WHERE code=room AND waiting AND NOT blocked AND seen_at>clock_timestamp()-interval '45 seconds';
  SELECT coalesce(jsonb_agg(visitor ORDER BY ticket), '[]'::jsonb) INTO participants
    FROM (SELECT visitor,ticket FROM public.promises_live_visits WHERE code=room AND NOT waiting AND NOT blocked
      AND seen_at>clock_timestamp()-interval '45 seconds' ORDER BY ticket DESC LIMIT 100) v;
  RETURN jsonb_build_object('code',room,'listeners',audience,'guests',participants,
    'pending',coalesce(pending,'[]'::jsonb),'quality',health,'mayCue',coalesce(linked.may_cue,false),
    'waiting',waiting_count,'locked',secured,'mayEnd',coalesce(linked.may_end,false),
    'accepted',linked.member IS NOT NULL,'onAir',EXISTS (SELECT 1 FROM public.promises_live_sessions
      WHERE code=room AND relay_stream IS NOT NULL AND (relay_phone_until IS NULL OR relay_phone_until>clock_timestamp()))
    OR EXISTS (SELECT 1 FROM public.promises_live_audio
      WHERE code=room AND seen_at>clock_timestamp()-interval '25 seconds'));
END
$role$;
REVOKE ALL ON FUNCTION public.promises_live_moderate(text,text,boolean,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_live_moderate(text,text,boolean,uuid,text) TO promises_runtime;

-- A departed or removed participant must also lose their signalling
-- capability. Removing an audio-only peer releases its room slot.
CREATE OR REPLACE FUNCTION public.promises_live_disconnect() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $disconnect$
BEGIN
  IF TG_TABLE_NAME='promises_live_seats' THEN
    DELETE FROM public.promises_live_visits WHERE code=old.code AND token_hash=old.token_hash AND audio_only AND NOT blocked;
  ELSE
    DELETE FROM public.promises_live_seats WHERE code=old.code AND token_hash=old.token_hash;
    DELETE FROM public.promises_live_delegate WHERE code=old.code AND guest_hash=old.token_hash;
    IF TG_OP='UPDATE' THEN
      DELETE FROM public.promises_live_themes WHERE code=old.code AND token_hash=old.token_hash;
    END IF;
  END IF;
  RETURN NULL;
END
$disconnect$;
REVOKE ALL ON FUNCTION public.promises_live_disconnect() FROM PUBLIC;
DROP TRIGGER IF EXISTS promises_disconnect_guest ON public.promises_live_visits;
CREATE TRIGGER promises_disconnect_guest AFTER DELETE OR UPDATE OF blocked ON public.promises_live_visits
FOR EACH ROW EXECUTE FUNCTION public.promises_live_disconnect();
DROP TRIGGER IF EXISTS promises_disconnect_peer ON public.promises_live_seats;
CREATE TRIGGER promises_disconnect_peer AFTER DELETE ON public.promises_live_seats
FOR EACH ROW EXECUTE FUNCTION public.promises_live_disconnect();

-- Deleting the stage erases pending network descriptions and releases all seats.
CREATE OR REPLACE FUNCTION public.promises_close_audio() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $end$
BEGIN
  DELETE FROM public.promises_live_audio WHERE code = new.code;
  DELETE FROM public.promises_live_delegate WHERE code = new.code;
  RETURN new;
END
$end$;
REVOKE ALL ON FUNCTION public.promises_close_audio() FROM PUBLIC;
DROP TRIGGER IF EXISTS promises_stop_broadcast ON public.promises_live_sessions;
CREATE TRIGGER promises_stop_broadcast AFTER UPDATE OF ended_at ON public.promises_live_sessions
FOR EACH ROW WHEN (new.ended_at IS NOT NULL) EXECUTE FUNCTION public.promises_close_audio();

-- The restricted runtime has no table access. This fixed function uses only
-- transaction-local verified identity and guest token hash, never a claimed owner.
CREATE OR REPLACE FUNCTION public.promises_live_signal(
  p_action text, p_stream uuid, p_listener uuid, p_sdp text, p_limit integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $signal$
DECLARE
  room text := current_setting('app.room_code', true);
  uid text := nullif(current_setting('app.user_id', true), '');
  digest text := nullif(current_setting('app.token_hash', true), '');
  host_id text;
  stage public.promises_live_audio%ROWTYPE;
  seat public.promises_live_seats%ROWTYPE;
  audience jsonb;
  admission jsonb;
  audio_position integer;
  remaining integer;
BEGIN
  -- Serialise admission, host stop and end-of-session against one row. A
  -- retained listener may re-poll even while every seat is occupied.
  SELECT owner_id INTO host_id FROM public.promises_live_sessions
    WHERE code = room AND ended_at IS NULL AND expires_at > clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"error":"ended"}'; END IF;
  IF EXISTS(SELECT 1 FROM public.promises_live_sessions WHERE code=room AND starts_at>clock_timestamp())
    THEN RETURN '{"error":"offline"}'; END IF;
  IF p_action IN ('broadcast', 'audience', 'offer', 'stopAudio') THEN
    IF uid IS DISTINCT FROM host_id OR digest IS NOT NULL THEN RETURN '{"error":"forbidden"}'; END IF;
  ELSIF p_action IN ('listen', 'answer', 'connected', 'leaveAudio') THEN
    IF digest IS NULL OR uid IS NOT NULL THEN RETURN '{"error":"forbidden"}'; END IF;
  ELSE RETURN '{"error":"forbidden"}';
  END IF;
  DELETE FROM public.promises_live_audio WHERE code = room
    AND seen_at < clock_timestamp() - interval '25 seconds';
  IF p_action = 'broadcast' THEN
    IF p_limit IS NULL OR p_limit NOT IN (5,12) OR p_stream IS NULL THEN RETURN '{"error":"forbidden"}'; END IF;
    IF EXISTS(SELECT 1 FROM public.promises_live_sessions WHERE code=room AND relay_stream IS NOT NULL
       AND relay_phone_until>clock_timestamp()) THEN RETURN '{"error":"busy"}'; END IF;
    INSERT INTO public.promises_live_audio(code, stream, listener_limit)
      VALUES (room, p_stream, p_limit) ON CONFLICT DO NOTHING;
    IF FOUND THEN
      UPDATE public.promises_live_sessions SET guest_limit=CASE WHEN p_limit=5 THEN 5 ELSE NULL END WHERE code=room;
    END IF;
  END IF;
  SELECT * INTO stage FROM public.promises_live_audio WHERE code = room;
  IF NOT FOUND THEN RETURN '{"error":"offline"}'; END IF;
  IF stage.stream IS DISTINCT FROM p_stream AND NOT
      (p_action = 'listen' AND p_stream IS NULL AND p_listener IS NULL) THEN
    IF p_action = 'broadcast' THEN RETURN '{"error":"busy"}'; END IF;
    RETURN '{"error":"expired"}';
  END IF;
  DELETE FROM public.promises_live_seats WHERE code = room
    AND seen_at < clock_timestamp() - interval '25 seconds';

  IF p_action = 'broadcast' THEN
    RETURN jsonb_build_object('stream', stage.stream, 'limit', stage.listener_limit);
  ELSIF p_action = 'stopAudio' THEN
    DELETE FROM public.promises_live_audio WHERE code = room;
  ELSIF p_action = 'audience' THEN
    UPDATE public.promises_live_audio SET seen_at = clock_timestamp() WHERE code = room;
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', listener, 'answer', answer)), '[]'::jsonb)
      INTO audience FROM public.promises_live_seats WHERE code = room;
    RETURN jsonb_build_object('listeners', audience);
  ELSIF p_action = 'offer' THEN
    UPDATE public.promises_live_seats SET offer = p_sdp WHERE code = room
      AND listener = p_listener AND (offer IS NULL OR offer = p_sdp) AND NOT connected;
    IF NOT FOUND THEN RETURN '{"error":"expired"}'; END IF;
  ELSIF p_action = 'listen' THEN
    SELECT * INTO seat FROM public.promises_live_seats WHERE code = room AND token_hash = digest;
    IF NOT FOUND AND p_listener IS NOT NULL THEN RETURN '{"error":"expired"}'; END IF;
    -- Existing visitors may queue separately for a direct audio place.
    -- The oldest active request wins. Non-queueing clients keep the 409
    -- response and cannot jump the queue. Room locking serialises claims.
    IF seat.listener IS NULL THEN
      SELECT stage.listener_limit-count(*) INTO remaining FROM public.promises_live_seats WHERE code=room;
      IF p_limit=1 THEN
        UPDATE public.promises_live_visits SET audio_request=CASE WHEN audio_poll>clock_timestamp()-interval '16 seconds'
          THEN audio_request ELSE clock_timestamp() END,audio_poll=clock_timestamp()
          WHERE code=room AND token_hash=digest AND NOT blocked AND NOT waiting
            AND seen_at>clock_timestamp()-interval '45 seconds';
      END IF;
      SELECT pos INTO audio_position FROM (
        SELECT token_hash,row_number() OVER (ORDER BY audio_request,ticket) AS pos
        FROM public.promises_live_visits WHERE code=room AND NOT blocked AND NOT waiting
          AND audio_poll>clock_timestamp()-interval '16 seconds' AND seen_at>clock_timestamp()-interval '45 seconds'
        ) queued WHERE token_hash=digest;
      IF audio_position IS NOT NULL AND audio_position>remaining THEN
        IF p_limit=1 THEN RETURN jsonb_build_object('audioWaiting',audio_position); END IF;
        RETURN '{"error":"full"}';
      ELSIF audio_position IS NULL AND remaining <= (SELECT count(*) FROM public.promises_live_visits
          WHERE code=room AND NOT waiting AND NOT blocked AND audio_poll>clock_timestamp()-interval '16 seconds') THEN
        RETURN '{"error":"full"}';
      END IF;
    END IF;
    admission := public.promises_live_visit('listen',NULL);
    IF admission->>'error'='blocked' THEN RETURN '{"error":"forbidden"}'; END IF;
    IF admission->>'admitted' IS DISTINCT FROM 'true' THEN RETURN '{"error":"full"}'; END IF;
    IF seat.listener IS NULL THEN
      UPDATE public.promises_live_visits SET audio_poll=NULL,audio_request=NULL WHERE code=room AND token_hash=digest;
      INSERT INTO public.promises_live_seats(code,token_hash) VALUES (room,digest) RETURNING * INTO seat;
    ELSE
      IF p_listener IS NOT NULL AND p_listener IS DISTINCT FROM seat.listener THEN RETURN '{"error":"expired"}'; END IF;
      UPDATE public.promises_live_seats SET seen_at = clock_timestamp()
        WHERE code = room AND listener = seat.listener;
    END IF;
    RETURN jsonb_build_object('stream', stage.stream, 'listener', seat.listener, 'offer', seat.offer);
  ELSIF p_action = 'answer' THEN
    UPDATE public.promises_live_seats SET answer = p_sdp WHERE code = room AND listener = p_listener
      AND token_hash = digest AND offer IS NOT NULL AND (answer IS NULL OR answer = p_sdp) AND NOT connected;
    IF NOT FOUND THEN RETURN '{"error":"expired"}'; END IF;
  ELSIF p_action = 'connected' THEN
    UPDATE public.promises_live_seats SET offer = NULL, answer = NULL, connected = true
      WHERE code = room AND listener = p_listener AND token_hash = digest AND answer IS NOT NULL;
  ELSIF p_action = 'leaveAudio' THEN
    DELETE FROM public.promises_live_seats WHERE code = room AND listener = p_listener AND token_hash = digest;
  END IF;
  RETURN '{"ok":true}';
END
$signal$;
REVOKE ALL ON FUNCTION public.promises_live_signal(text,uuid,uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_live_signal(text,uuid,uuid,text,integer) TO promises_runtime;
COMMIT;
-- Also schedule this statement as schema owner every minute to sweep abandoned rooms:
-- DELETE FROM public.promises_live_audio WHERE seen_at < now() - interval '25 seconds';
