-- Independently gated in-app notification read state.
-- The event itself remains in its existing account-owned source record.
BEGIN;
CREATE TABLE IF NOT EXISTS public.promises_notification_reads (
  owner_id text NOT NULL REFERENCES public.promises_profiles(owner_id) ON DELETE CASCADE,
  event_id text NOT NULL CHECK(event_id ~ '^[a-f0-9]{64}$'),
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,event_id)
);
ALTER TABLE public.promises_notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promises_notification_reads FROM PUBLIC,promises_runtime;
GRANT SELECT(owner_id,event_id,read_at), INSERT(owner_id,event_id), DELETE ON public.promises_notification_reads TO promises_runtime;
DROP POLICY IF EXISTS notifications_owner ON public.promises_notification_reads;
CREATE POLICY notifications_owner ON public.promises_notification_reads TO promises_runtime
  USING(owner_id=nullif(current_setting('app.user_id',true),''))
  WITH CHECK(owner_id=nullif(current_setting('app.user_id',true),''));
COMMIT;
