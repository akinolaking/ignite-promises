-- Phase 3: private submissions and explicitly moderated, anonymous board.
-- No app role has direct table access; the procedure projects role-specific fields.
BEGIN;
CREATE TABLE IF NOT EXISTS public.promises_board_requests(
 id uuid PRIMARY KEY, owner_id text NOT NULL REFERENCES public.promises_profiles(owner_id) ON DELETE CASCADE,
 intention text NOT NULL CHECK(char_length(intention) BETWEEN 1 AND 800),
 category text NOT NULL CHECK(category IN ('general','health','family','faith','work','gratitude')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','correction','approved','closed','withdrawn','expired')),
 consent_at timestamptz NOT NULL DEFAULT now(),
 approved_text text, correction text, pinned boolean NOT NULL DEFAULT false, notify boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '14 days',
 answered date, testimony text CHECK(char_length(testimony)<=500),
 CHECK(approved_text IS NULL OR char_length(approved_text) BETWEEN 1 AND 800)
);
CREATE TABLE IF NOT EXISTS public.promises_board_warriors(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id text UNIQUE NOT NULL REFERENCES public.promises_profiles(owner_id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','revoked','withdrawn')),
 declarations_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '30 days'
);
CREATE TABLE IF NOT EXISTS public.promises_board_replies(
 id uuid PRIMARY KEY, request_id uuid NOT NULL REFERENCES public.promises_board_requests(id) ON DELETE CASCADE,
 responder_id text NOT NULL REFERENCES public.promises_profiles(owner_id) ON DELETE CASCADE,
 prayer text NOT NULL CHECK(char_length(prayer) BETWEEN 1 AND 1600),
 refs jsonb NOT NULL CHECK(jsonb_typeof(refs)='array' AND jsonb_array_length(refs)<=5),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','correction','approved','declined')),
 correction text, created_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz,
 finished_at timestamptz, linked_id text CHECK(char_length(linked_id)<=80),
 report text, report_resolved boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS public.promises_decision_backup(
 owner_id text PRIMARY KEY REFERENCES public.promises_profiles(owner_id) ON DELETE CASCADE,
 decision_date date, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.promises_salvation_followups(
 id uuid PRIMARY KEY, owner_id text NOT NULL REFERENCES public.promises_profiles(owner_id) ON DELETE CASCADE,
 message text NOT NULL CHECK(char_length(message) BETWEEN 1 AND 800),
 time_window text NOT NULL CHECK(time_window IN ('Morning','Afternoon','Evening','Any')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','assigned','withdrawn')),
 case_id uuid REFERENCES public.promises_cases(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.promises_decision_backup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_salvation_followups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_decision_backup,public.promises_salvation_followups FROM PUBLIC,promises_runtime;
CREATE INDEX IF NOT EXISTS promises_board_requests_queue ON public.promises_board_requests(status,expires_at);
CREATE INDEX IF NOT EXISTS promises_board_replies_queue ON public.promises_board_replies(request_id,status);
CREATE TABLE IF NOT EXISTS public.promises_board_audit(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), action text NOT NULL, target uuid NOT NULL, actor_hash bytea, at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.promises_board_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_board_warriors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_board_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_board_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_board_requests,public.promises_board_warriors,public.promises_board_replies,public.promises_board_audit FROM PUBLIC,promises_runtime;

CREATE OR REPLACE FUNCTION public.promises_prayer_board(op text, item uuid, data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text:=nullif(current_setting('app.user_id',true),'');
 scope text:=coalesce(current_setting('app.ops_role',true),'');
 staff boolean:=scope='board_admin';
 warrior boolean; age integer; req public.promises_board_requests%ROWTYPE; reply public.promises_board_replies%ROWTYPE;
 rows jsonb; result jsonb; affected int;
BEGIN
 IF uid IS NULL OR op IS NULL OR data IS NULL OR scope NOT IN ('board_member','board_minister','board_admin') THEN RETURN '{"error":"forbidden"}'; END IF;
 -- Existing scope provides verified identity; a scoped role cannot be chosen by the payload.
 SELECT CASE WHEN profile->>'age'~'^\d{1,3}$' THEN (profile->>'age')::integer ELSE NULL END INTO age
   FROM public.promises_profiles WHERE owner_id=uid;
 PERFORM pg_advisory_xact_lock(hashtextextended(uid,1741));
 warrior:=scope='board_minister' OR EXISTS(SELECT FROM public.promises_board_warriors WHERE owner_id=uid AND status='approved' AND expires_at>now());
 -- No expired or withdrawn request can be returned to the board or receive a reply.
 UPDATE public.promises_board_requests SET status='expired',pinned=false WHERE status IN ('pending','correction','approved') AND expires_at<=now();
 DELETE FROM public.promises_board_requests WHERE expires_at<now()-interval '90 days';
 DELETE FROM public.promises_board_audit WHERE at<now()-interval '90 days';
 IF op='decisionLoad' THEN
  SELECT jsonb_build_object('date',decision_date,'recorded',true) INTO result FROM public.promises_decision_backup WHERE owner_id=uid;
  RETURN jsonb_build_object('milestone',result,'followups',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'status',q.status,'window',q.time_window,'createdAt',q.created_at,'caseStatus',c.status)),'[]') FROM public.promises_salvation_followups q LEFT JOIN public.promises_cases c ON c.id=q.case_id WHERE q.owner_id=uid));
 ELSIF op='decisionSave' THEN
  IF data->>'confirmed'<>'true' THEN RETURN '{"error":"forbidden"}'; END IF;
  INSERT INTO public.promises_decision_backup(owner_id,decision_date) VALUES(uid,(data->>'date')::date)
    ON CONFLICT(owner_id) DO UPDATE SET decision_date=EXCLUDED.decision_date,updated_at=now();
  RETURN '{"saved":true}';
 ELSIF op='decisionDelete' THEN
  DELETE FROM public.promises_decision_backup WHERE owner_id=uid;
  RETURN '{"saved":true}';
 ELSIF op='salvationFollowup' THEN
  IF age IS NULL OR age<18 OR data->>'confirmed'<>'true' THEN RETURN '{"error":"forbidden"}'; END IF;
  IF EXISTS(SELECT FROM public.promises_salvation_followups WHERE owner_id=uid AND id=item AND message=data->>'message' AND time_window=data->>'window') THEN RETURN jsonb_build_object('saved',true,'id',item); END IF;
  IF (SELECT count(*) FROM public.promises_salvation_followups WHERE owner_id=uid AND status IN ('pending','assigned'))>=3 THEN RETURN '{"error":"rate"}'; END IF;
  INSERT INTO public.promises_salvation_followups(id,owner_id,message,time_window) VALUES(item,uid,data->>'message',data->>'window') ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS affected=ROW_COUNT;IF affected=0 THEN RETURN '{"error":"conflict"}'; END IF;
  RETURN jsonb_build_object('saved',true,'id',item);
 ELSIF op='withdrawFollowup' THEN
  UPDATE public.promises_salvation_followups SET status='withdrawn',message='Withdrawn'
    WHERE id=item AND owner_id=uid AND status IN ('pending','assigned');
  GET DIAGNOSTICS affected=ROW_COUNT;IF affected=0 THEN RETURN '{"error":"conflict"}'; END IF;
  UPDATE public.promises_cases SET status='withdrawn',payload='{}',reply=NULL,updated_at=now() WHERE owner_id=uid AND id=(SELECT case_id FROM public.promises_salvation_followups WHERE id=item) AND status IN ('open','accepted','responded');
  RETURN '{"saved":true}';
 ELSIF op='assignFollowup' THEN
  IF NOT staff OR data->>'checked'<>'true' THEN RETURN '{"error":"forbidden"}'; END IF;
  SELECT owner_id INTO scope FROM public.promises_salvation_followups WHERE id=item AND status='pending' FOR UPDATE;
  IF NOT FOUND OR scope=uid OR scope=data->>'recipient' THEN RETURN '{"error":"conflict"}'; END IF;
  IF NOT EXISTS(SELECT FROM public.promises_assignments a WHERE a.user_id=data->>'recipient' AND a.scope='minister' AND a.accepted_at IS NOT NULL AND a.expires_at>now())
    AND NOT EXISTS(SELECT FROM jsonb_array_elements_text(coalesce(data->'verifiedMinisters','[]')) AS ids(value) WHERE value=data->>'recipient') THEN RETURN '{"error":"forbidden"}'; END IF;
  INSERT INTO public.promises_cases(owner_id,request_id,kind,recipient,payload)
    SELECT owner_id,id,'care',data->>'recipient',jsonb_build_object('message',message,'adult',true,'window',CASE WHEN time_window='Any' THEN NULL ELSE time_window END,'version','2026-12-14.2','purpose','salvation_followup') FROM public.promises_salvation_followups WHERE id=item
    RETURNING id INTO reply.id;
  UPDATE public.promises_salvation_followups SET status='assigned',case_id=reply.id WHERE id=item;
 ELSIF op='home' THEN
  SELECT coalesce(jsonb_agg(row ORDER BY row->>'createdAt' DESC),'[]') INTO rows FROM (
   SELECT jsonb_build_object('id',r.id,'intention',r.intention,'category',r.category,'status',r.status,'correction',r.correction,
    'notify',r.notify,'createdAt',r.created_at,'expiresAt',r.expires_at,'answered',r.answered,'testimony',r.testimony,
    'replies',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'prayer',p.prayer,'refs',p.refs,'deliveredAt',p.delivered_at,
     'finishedAt',p.finished_at,'linkedId',p.linked_id,'reported',p.report IS NOT NULL) ORDER BY p.delivered_at),'[]')
      FROM public.promises_board_replies p WHERE p.request_id=r.id AND p.status='approved'))
   AS row FROM public.promises_board_requests r WHERE r.owner_id=uid ORDER BY r.created_at DESC LIMIT 100) q;
  SELECT jsonb_build_object('id',id,'status',status,'expiresAt',expires_at) INTO result FROM public.promises_board_warriors WHERE owner_id=uid;
  RETURN jsonb_build_object('requests',rows,'warrior',result,'canRespond',warrior AND coalesce(age>=18,false));
 ELSIF op='board' THEN
  IF NOT warrior OR age IS NULL OR age<18 THEN RETURN '{"error":"forbidden"}'; END IF;
  SELECT coalesce(jsonb_agg(row),'[]') INTO rows FROM (
   SELECT jsonb_build_object('id',r.id,'category',r.category,'intention',r.approved_text,'expiresAt',r.expires_at,'pinned',r.pinned) AS row
   FROM public.promises_board_requests r WHERE r.owner_id<>uid AND r.status='approved' AND r.expires_at>now()
   ORDER BY r.pinned DESC,r.created_at DESC LIMIT 100) q;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'request',p.request_id,'prayer',p.prayer,'refs',p.refs,'status',p.status,'correction',p.correction)),'[]') INTO result
   FROM public.promises_board_replies p JOIN public.promises_board_requests r ON r.id=p.request_id
   WHERE p.responder_id=uid AND r.status='approved' AND r.expires_at>now() AND p.status IN ('pending','correction','declined','approved');
  RETURN jsonb_build_object('board',rows,'replies',result);
 ELSIF op='moderation' THEN
  IF NOT staff THEN RETURN '{"error":"forbidden"}'; END IF;
  SELECT coalesce(jsonb_agg(row),'[]') INTO rows FROM (
   SELECT jsonb_build_object('id',id,'intention',intention,'category',category,'status',status,'correction',correction,
    'approvedText',approved_text,'pinned',pinned,'expiresAt',expires_at) AS row FROM public.promises_board_requests
    WHERE status IN ('pending','correction','approved') ORDER BY created_at LIMIT 100) q;
  SELECT coalesce(jsonb_agg(row),'[]') INTO result FROM (
   SELECT jsonb_build_object('id',p.id,'request',p.request_id,'intention',r.approved_text,'prayer',p.prayer,'refs',p.refs,
    'status',p.status,'report',p.report,'reportResolved',p.report_resolved) AS row FROM public.promises_board_replies p
    JOIN public.promises_board_requests r ON r.id=p.request_id
    WHERE (p.status IN ('pending','correction') AND r.status='approved') OR (p.report IS NOT NULL AND NOT p.report_resolved)
    ORDER BY p.created_at LIMIT 100) q;
  RETURN jsonb_build_object('requests',rows,'replies',result,'followups',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'message',message,'window',time_window,'createdAt',created_at)),'[]') FROM public.promises_salvation_followups WHERE status='pending'),'ministers',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',user_id,'name',display_name,'ministry',ministry)),'[]') FROM public.promises_assignments a WHERE a.scope='minister' AND accepted_at IS NOT NULL AND expires_at>now()),'warriors',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'status',status,'createdAt',created_at,'expiresAt',expires_at)),'[]') FROM (SELECT * FROM public.promises_board_warriors WHERE status IN ('pending','approved') ORDER BY created_at LIMIT 100) q));
 ELSIF op='submit' THEN
  IF age IS NULL OR age<16 OR data->>'confirmed'<>'true' THEN RETURN '{"error":"forbidden"}'; END IF;
  IF EXISTS(SELECT FROM public.promises_board_requests WHERE id=item AND owner_id=uid AND intention=data->>'intention' AND category=data->>'category') THEN RETURN jsonb_build_object('id',item,'saved',true); END IF;
  IF (SELECT count(*) FROM public.promises_board_requests WHERE owner_id=uid AND created_at>now()-interval '1 day')>=3 THEN RETURN '{"error":"rate"}'; END IF;
  INSERT INTO public.promises_board_requests(id,owner_id,intention,category,notify) VALUES(item,uid,data->>'intention',data->>'category',(data->>'notify')::boolean) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS affected=ROW_COUNT; IF affected=0 THEN RETURN '{"error":"conflict"}'; END IF;
 ELSIF op='applyWarrior' THEN
  IF age IS NULL OR age<18 OR data->>'conduct'<>'true' OR data->>'safeguarding'<>'true' THEN RETURN '{"error":"forbidden"}'; END IF;
  INSERT INTO public.promises_board_warriors(owner_id) VALUES(uid)
    ON CONFLICT(owner_id) DO UPDATE SET status='pending',created_at=now(),declarations_at=now(),expires_at=now()+interval '30 days'
      WHERE public.promises_board_warriors.status='withdrawn' OR (public.promises_board_warriors.status='approved' AND public.promises_board_warriors.expires_at<=now());
  RETURN '{"saved":true}';
 ELSIF op='withdrawWarrior' THEN
  UPDATE public.promises_board_warriors SET status='withdrawn' WHERE owner_id=uid AND status IN ('approved','pending');
  GET DIAGNOSTICS affected=ROW_COUNT; IF affected=0 THEN RETURN '{"error":"conflict"}'; END IF;
  UPDATE public.promises_board_replies SET status='declined' WHERE responder_id=uid AND status IN ('pending','correction');
  RETURN '{"saved":true}';
 ELSIF op IN ('approveWarrior','revokeWarrior') THEN
  IF NOT staff THEN RETURN '{"error":"forbidden"}'; END IF;
  UPDATE public.promises_board_warriors w SET status=CASE WHEN op='approveWarrior' THEN 'approved' ELSE 'revoked' END,expires_at=now()+interval '30 days'
    WHERE id=item AND owner_id<>uid AND ((op='approveWarrior' AND data->>'checked'='true' AND status='pending' AND EXISTS(SELECT FROM public.promises_profiles p WHERE p.owner_id=w.owner_id AND (p.profile->>'age')::integer>=18)) OR (op='revokeWarrior' AND status IN ('pending','approved')));
  GET DIAGNOSTICS affected=ROW_COUNT; IF affected=0 THEN RETURN '{"error":"conflict"}'; END IF;
  IF op='revokeWarrior' THEN UPDATE public.promises_board_replies SET status='declined' WHERE responder_id=(SELECT owner_id FROM public.promises_board_warriors WHERE id=item) AND status IN ('pending','correction'); END IF;
 ELSIF op IN ('revise','withdraw','close','answered','undo','approveRequest','returnRequest','pin','unpin','expire','reply') THEN
  SELECT * INTO req FROM public.promises_board_requests WHERE id=item FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"error":"conflict"}'; END IF;
  IF op IN ('revise','withdraw','close','answered','undo') AND req.owner_id<>uid THEN RETURN '{"error":"forbidden"}'; END IF;
  IF op IN ('approveRequest','returnRequest','pin','unpin','expire') AND (NOT staff OR req.owner_id=uid) THEN RETURN '{"error":"forbidden"}'; END IF;
  IF op='revise' AND req.status='correction' AND data->>'confirmed'='true' THEN
    UPDATE public.promises_board_requests SET intention=data->>'intention',status='pending',correction=NULL,consent_at=now() WHERE id=item;
  ELSIF op='withdraw' AND req.status<>'withdrawn' THEN
    UPDATE public.promises_board_requests SET status='withdrawn',pinned=false,approved_text=NULL WHERE id=item;
    UPDATE public.promises_board_replies SET status='declined' WHERE request_id=item AND status IN ('pending','correction');
  ELSIF op='close' AND req.status IN ('pending','correction','approved') THEN
    UPDATE public.promises_board_requests SET status='closed',pinned=false WHERE id=item;
    UPDATE public.promises_board_replies SET status='declined' WHERE request_id=item AND status IN ('pending','correction');
  ELSIF op='answered' THEN
    UPDATE public.promises_board_requests SET answered=(data->>'date')::date,testimony=data->>'testimony',
      status=CASE WHEN data->>'close'='true' AND status IN ('pending','correction','approved') THEN 'closed' ELSE status END,
      pinned=CASE WHEN data->>'close'='true' THEN false ELSE pinned END WHERE id=item;
    IF data->>'close'='true' THEN UPDATE public.promises_board_replies SET status='declined' WHERE request_id=item AND status IN ('pending','correction'); END IF;
  ELSIF op='undo' THEN UPDATE public.promises_board_requests SET answered=NULL WHERE id=item;
  ELSIF op='approveRequest' AND req.status='pending' AND req.expires_at>now() AND data->>'checked'='true' THEN
    -- Moderator can only publish the exact author-confirmed text. Any change
    -- must first be returned for author review, never silently redacted.
    UPDATE public.promises_board_requests SET approved_text=intention,status='approved',correction=NULL WHERE id=item;
  ELSIF op='returnRequest' AND req.status='pending' THEN
    UPDATE public.promises_board_requests SET status='correction',correction=data->>'reason' WHERE id=item;
  ELSIF op IN ('pin','unpin') AND req.status='approved' THEN
    UPDATE public.promises_board_requests SET pinned=(op='pin') WHERE id=item;
  ELSIF op='expire' AND req.status IN ('pending','correction','approved') THEN
    UPDATE public.promises_board_requests SET status='expired',pinned=false,expires_at=now() WHERE id=item;
    UPDATE public.promises_board_replies SET status='declined' WHERE request_id=item AND status IN ('pending','correction');
  ELSIF op='reply' THEN
    IF NOT warrior OR age IS NULL OR age<18 OR req.owner_id=uid OR req.status<>'approved' OR req.expires_at<=now() THEN RETURN '{"error":"forbidden"}'; END IF;
    IF EXISTS(SELECT FROM public.promises_board_replies WHERE id=(data->>'replyId')::uuid AND request_id=item AND responder_id=uid AND prayer=data->>'prayer' AND refs=data->'refs') THEN RETURN jsonb_build_object('saved',true,'id',data->>'replyId'); END IF;
    IF (SELECT count(*) FROM public.promises_board_replies WHERE responder_id=uid AND created_at>now()-interval '1 day')>=8 THEN RETURN '{"error":"rate"}'; END IF;
    INSERT INTO public.promises_board_replies(id,request_id,responder_id,prayer,refs) VALUES((data->>'replyId')::uuid,item,uid,data->>'prayer',data->'refs') ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS affected=ROW_COUNT; IF affected=0 THEN RETURN '{"error":"conflict"}'; END IF;
    RETURN jsonb_build_object('saved',true,'id',data->>'replyId');
  ELSE RETURN '{"error":"conflict"}'; END IF;
 ELSIF op IN ('reviseReply','approveReply','returnReply','declineReply','finish','link','report','resolveReport') THEN
  SELECT * INTO reply FROM public.promises_board_replies WHERE id=item FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"error":"conflict"}'; END IF;
  SELECT * INTO req FROM public.promises_board_requests WHERE id=reply.request_id FOR UPDATE;
  IF op IN ('finish','link','report') AND (req.owner_id<>uid OR reply.status<>'approved') THEN RETURN '{"error":"forbidden"}'; END IF;
  IF op IN ('approveReply','returnReply','declineReply','resolveReport') AND (NOT staff OR reply.responder_id=uid OR req.owner_id=uid) THEN RETURN '{"error":"forbidden"}'; END IF;
  IF op='reviseReply' AND warrior AND reply.responder_id=uid AND reply.status='correction' AND req.status='approved' AND req.expires_at>now() THEN
    UPDATE public.promises_board_replies SET prayer=data->>'prayer',refs=data->'refs',status='pending',correction=NULL WHERE id=item;
  ELSIF op='approveReply' AND reply.status='pending' AND req.status='approved' AND req.expires_at>now() AND data->>'checked'='true'
    AND EXISTS(SELECT FROM public.promises_profiles p WHERE p.owner_id=reply.responder_id AND (p.profile->>'age')::integer>=18)
    AND (EXISTS(SELECT FROM public.promises_board_warriors w WHERE w.owner_id=reply.responder_id AND w.status='approved' AND w.expires_at>now())
      OR EXISTS(SELECT FROM public.promises_assignments a WHERE a.user_id=reply.responder_id AND a.scope='minister' AND a.accepted_at IS NOT NULL AND a.expires_at>now()) OR EXISTS(SELECT FROM jsonb_array_elements_text(coalesce(data->'verifiedMinisters','[]')) AS ids(value) WHERE value=reply.responder_id)) THEN
    UPDATE public.promises_board_replies SET status='approved',delivered_at=now(),correction=NULL WHERE id=item;
  ELSIF op='returnReply' AND reply.status='pending' THEN UPDATE public.promises_board_replies SET status='correction',correction=data->>'reason' WHERE id=item;
  ELSIF op='declineReply' AND (reply.status IN ('pending','correction') OR (reply.status='approved' AND reply.report IS NOT NULL)) THEN UPDATE public.promises_board_replies SET status='declined',correction=NULL,report_resolved=CASE WHEN report IS NOT NULL THEN true ELSE report_resolved END WHERE id=item;
  ELSIF op='finish' THEN UPDATE public.promises_board_replies SET finished_at=coalesce(finished_at,now()) WHERE id=item;
  ELSIF op='link' AND reply.finished_at IS NOT NULL AND (reply.linked_id IS NULL OR reply.linked_id=data->>'linkId') THEN
    UPDATE public.promises_board_replies SET linked_id=data->>'linkId' WHERE id=item;
  ELSIF op='report' AND reply.report IS NULL THEN UPDATE public.promises_board_replies SET report=data->>'reason' WHERE id=item;
  ELSIF op='resolveReport' AND reply.report IS NOT NULL THEN UPDATE public.promises_board_replies SET report_resolved=true WHERE id=item;
  ELSE RETURN '{"error":"conflict"}'; END IF;
 ELSE RETURN '{"error":"forbidden"}'; END IF;
 INSERT INTO public.promises_board_audit(action,target,actor_hash) VALUES(op,item,sha256(convert_to(uid,'UTF8')));
 RETURN jsonb_build_object('saved',true,'id',item);
END; $$;
REVOKE ALL ON FUNCTION public.promises_prayer_board(text,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_prayer_board(text,uuid,jsonb) TO promises_runtime;

CREATE OR REPLACE FUNCTION public.promises_board_notification_events()
RETURNS TABLE(id text,at timestamptz,thread uuid) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to('board-prayer:'||p.id::text,'UTF8')),'hex'),p.delivered_at,r.id
 FROM public.promises_board_replies p JOIN public.promises_board_requests r ON r.id=p.request_id
 WHERE r.owner_id=nullif(current_setting('app.user_id',true),'') AND r.notify
 AND p.status='approved' AND p.delivered_at>now()-interval '90 days';
$$;
REVOKE ALL ON FUNCTION public.promises_board_notification_events() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_board_notification_events() TO promises_runtime;
CREATE OR REPLACE FUNCTION public.promises_board_pause() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid text:=nullif(current_setting('app.user_id',true),'');
BEGIN
 IF uid IS NULL THEN RETURN false; END IF;
 UPDATE public.promises_board_requests SET status='withdrawn',pinned=false,approved_text=NULL WHERE owner_id=uid AND status IN ('pending','correction','approved');
 UPDATE public.promises_board_replies SET status='declined' WHERE status IN ('pending','correction') AND (responder_id=uid OR request_id IN(SELECT id FROM public.promises_board_requests WHERE owner_id=uid));
 UPDATE public.promises_board_warriors SET status='withdrawn' WHERE owner_id=uid AND status IN ('pending','approved');
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.promises_board_pause() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promises_board_pause() TO promises_runtime;
CREATE OR REPLACE FUNCTION public.promises_board_erase_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 DELETE FROM public.promises_board_audit WHERE actor_hash=sha256(convert_to(OLD.owner_id,'UTF8'));
 RETURN OLD;
END; $$;
REVOKE ALL ON FUNCTION public.promises_board_erase_audit() FROM PUBLIC;
DROP TRIGGER IF EXISTS promises_board_erase_audit ON public.promises_profiles;
CREATE TRIGGER promises_board_erase_audit BEFORE DELETE ON public.promises_profiles FOR EACH ROW EXECUTE FUNCTION public.promises_board_erase_audit();
COMMIT;
