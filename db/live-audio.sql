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
CREATE OR REPLACE FUNCTION public.promises_live_moderate(
  op text, hashed text, allow_end boolean, target uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $role$
DECLARE
  room text := current_setting('app.room_code', true);
  uid text := nullif(current_setting('app.user_id', true), '');
  host_id text;
  linked public.promises_live_delegate%ROWTYPE;
  audience jsonb;
BEGIN
  IF uid IS NULL THEN RETURN '{"error":"forbidden"}'; END IF;
  SELECT owner_id INTO host_id FROM public.promises_live_sessions
    WHERE code = room AND ended_at IS NULL AND expires_at > clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"error":"ended"}'; END IF;
  IF op IN ('delegate','revokeRole') THEN
    IF uid IS DISTINCT FROM host_id THEN RETURN '{"error":"forbidden"}'; END IF;
    DELETE FROM public.promises_live_delegate WHERE code=room;
    IF op='delegate' THEN
      INSERT INTO public.promises_live_delegate(code,invitation,expires_at,may_end)
        VALUES(room,hashed,clock_timestamp()+interval '10 minutes',allow_end);
    END IF;
    RETURN '{"ok":true}';
  END IF;
  IF op='acceptRole' THEN
    UPDATE public.promises_live_delegate SET invitation=NULL, member=uid
      WHERE code=room AND invitation=hashed AND expires_at>clock_timestamp() AND uid<>host_id;
    IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
  END IF;
  SELECT * INTO linked FROM public.promises_live_delegate WHERE code=room;
  IF uid<>host_id AND uid IS DISTINCT FROM linked.member THEN RETURN '{"error":"forbidden"}'; END IF;
  IF op='removeListener' THEN
    DELETE FROM public.promises_live_seats WHERE code=room AND listener=target;
  ELSIF op='haltAudio' THEN
    DELETE FROM public.promises_live_audio WHERE code=room;
  ELSIF op='delegateEnd' THEN
    IF uid IS DISTINCT FROM linked.member OR linked.may_end IS NOT TRUE THEN RETURN '{"error":"forbidden"}'; END IF;
    UPDATE public.promises_live_sessions SET ended_at=now() WHERE code=room;
    DELETE FROM public.promises_live_themes WHERE code=room;
    RETURN '{"ended":true}';
  END IF;
  SELECT coalesce(jsonb_agg(listener ORDER BY listener), '[]'::jsonb) INTO audience
    FROM public.promises_live_seats WHERE code=room AND seen_at>clock_timestamp()-interval '25 seconds';
  RETURN jsonb_build_object('code',room,'listeners',audience,'mayEnd',coalesce(linked.may_end,false),
    'accepted',linked.member IS NOT NULL,'onAir',EXISTS (SELECT 1 FROM public.promises_live_audio
      WHERE code=room AND seen_at>clock_timestamp()-interval '25 seconds'));
END
$role$;
REVOKE ALL ON FUNCTION public.promises_live_moderate(text,text,boolean,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_live_moderate(text,text,boolean,uuid) TO promises_runtime;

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
BEGIN
  -- Serialise admission, host stop and end-of-session against one row. A
  -- retained listener may re-poll even while every seat is occupied.
  SELECT owner_id INTO host_id FROM public.promises_live_sessions
    WHERE code = room AND ended_at IS NULL AND expires_at > clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"error":"ended"}'; END IF;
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
    INSERT INTO public.promises_live_audio(code, stream, listener_limit)
      VALUES (room, p_stream, p_limit) ON CONFLICT DO NOTHING;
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
    IF NOT FOUND THEN
      IF p_listener IS NOT NULL THEN RETURN '{"error":"expired"}'; END IF;
      IF (SELECT count(*) FROM public.promises_live_seats WHERE code = room) >= stage.listener_limit THEN
        RETURN '{"error":"full"}';
      END IF;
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
