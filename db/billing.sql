-- Apply after schema.sql, live.sql and production.sql. Keep test and paid ledgers physically separate.
-- Test access is never consulted on production, even with a shared database.
BEGIN;
CREATE TABLE IF NOT EXISTS public.promises_test_checkouts (
  owner_id text PRIMARY KEY,
  attempt_id uuid NOT NULL UNIQUE,
  provider text NOT NULL CHECK (provider IN ('stripe','paystack','googleplay')),
  state text NOT NULL DEFAULT 'starting'
    CHECK (state IN ('starting','open','active','expired','revoked','paused')),
  session_id text,
  redirect_url text,
  plan_code text,
  customer_id text,
  payment_id text,
  paid_until timestamptz,
  revision integer NOT NULL DEFAULT 0,
  changed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (state <> 'active' OR (payment_id IS NOT NULL AND paid_until IS NOT NULL)),
  CHECK (state = 'open' OR redirect_url IS NULL),
  UNIQUE(provider,session_id),
  UNIQUE(provider,customer_id),
  UNIQUE(provider,payment_id)
);
CREATE TABLE IF NOT EXISTS public.promises_test_billing_events (
  provider text NOT NULL CHECK (provider IN ('stripe','paystack','googleplay')),
  event_id text NOT NULL,
  attempt_id uuid NOT NULL,
  owner_id text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(provider,event_id)
);
CREATE TABLE IF NOT EXISTS public.promises_test_plan (
  singleton boolean PRIMARY KEY CHECK (singleton),
  claim uuid NOT NULL,
  plan_code text CHECK (plan_code ~ '^PLN_[A-Za-z0-9]+$'),
  claimed_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.promises_test_checkouts, public.promises_test_billing_events,
  public.promises_test_plan FROM PUBLIC, promises_runtime;
ALTER TABLE public.promises_test_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_test_billing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_test_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_test_checkouts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.promises_test_billing_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.promises_test_plan FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS promises_checkout_owner ON public.promises_test_checkouts;
DROP POLICY IF EXISTS promises_checkout_match ON public.promises_test_checkouts;
DROP POLICY IF EXISTS promises_receipt_owner ON public.promises_test_billing_events;
DROP POLICY IF EXISTS promises_plan_owner ON public.promises_test_plan;
CREATE POLICY promises_checkout_owner ON public.promises_test_checkouts TO promises_runtime
  USING (owner_id = nullif(current_setting('app.user_id',true),''))
  WITH CHECK (owner_id = nullif(current_setting('app.user_id',true),''));
-- A verified webhook can locate only the checkout matching its opaque
-- provider reference. Reconciliation writes in the matched owner's scope.
CREATE POLICY promises_checkout_match ON public.promises_test_checkouts FOR SELECT TO promises_runtime
  USING (current_setting('app.user_id',true) IN (
    'hook:' || provider || ':' || attempt_id::text,
    'hook:' || provider || ':' || customer_id,
    'hook:' || provider || ':' || payment_id));
CREATE POLICY promises_receipt_owner ON public.promises_test_billing_events TO promises_runtime
  USING (owner_id = nullif(current_setting('app.user_id',true),''))
  WITH CHECK (owner_id = nullif(current_setting('app.user_id',true),''));
CREATE POLICY promises_plan_owner ON public.promises_test_plan TO promises_runtime
  USING (current_setting('app.user_id',true) = 'plan:paystack')
  WITH CHECK (current_setting('app.user_id',true) = 'plan:paystack');
GRANT SELECT, INSERT, UPDATE (attempt_id,provider,state,session_id,redirect_url,
  plan_code,customer_id,payment_id,paid_until,revision,changed_at)
  ON public.promises_test_checkouts TO promises_runtime;
GRANT SELECT, INSERT ON public.promises_test_billing_events TO promises_runtime;
GRANT SELECT, INSERT, UPDATE (claim,claimed_at,plan_code) ON public.promises_test_plan TO promises_runtime;
-- Idempotent extension for existing pilot ledgers.
ALTER TABLE public.promises_test_checkouts DROP CONSTRAINT IF EXISTS promises_test_checkouts_provider_check;
ALTER TABLE public.promises_test_checkouts ADD CONSTRAINT promises_test_checkouts_provider_check CHECK (provider IN ('stripe','paystack','googleplay'));
ALTER TABLE public.promises_test_billing_events DROP CONSTRAINT IF EXISTS promises_test_billing_events_provider_check;
ALTER TABLE public.promises_test_billing_events ADD CONSTRAINT promises_test_billing_events_provider_check CHECK (provider IN ('stripe','paystack','googleplay'));

-- Paid data starts empty. Test records can never migrate or be promoted by a switch.
CREATE TABLE IF NOT EXISTS public.promises_paid_checkouts (LIKE public.promises_test_checkouts INCLUDING ALL);
CREATE TABLE IF NOT EXISTS public.promises_paid_billing_events (LIKE public.promises_test_billing_events INCLUDING ALL);
REVOKE ALL ON public.promises_paid_checkouts, public.promises_paid_billing_events FROM PUBLIC, promises_runtime;
ALTER TABLE public.promises_paid_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_paid_billing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises_paid_checkouts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.promises_paid_billing_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS promises_paid_checkout_owner ON public.promises_paid_checkouts;
DROP POLICY IF EXISTS promises_paid_checkout_match ON public.promises_paid_checkouts;
DROP POLICY IF EXISTS promises_paid_receipt_owner ON public.promises_paid_billing_events;
CREATE POLICY promises_paid_checkout_owner ON public.promises_paid_checkouts TO promises_runtime
  USING (owner_id = nullif(current_setting('app.user_id',true),''))
  WITH CHECK (owner_id = nullif(current_setting('app.user_id',true),''));
CREATE POLICY promises_paid_checkout_match ON public.promises_paid_checkouts FOR SELECT TO promises_runtime
  USING (current_setting('app.user_id',true) IN (
    'hook:' || provider || ':' || attempt_id::text,
    'hook:' || provider || ':' || customer_id,
    'hook:' || provider || ':' || payment_id));
CREATE POLICY promises_paid_receipt_owner ON public.promises_paid_billing_events TO promises_runtime
  USING (owner_id = nullif(current_setting('app.user_id',true),''))
  WITH CHECK (owner_id = nullif(current_setting('app.user_id',true),''));
GRANT SELECT, INSERT, UPDATE (attempt_id,provider,state,session_id,redirect_url,
  plan_code,customer_id,payment_id,paid_until,revision,changed_at)
  ON public.promises_paid_checkouts TO promises_runtime;
GRANT SELECT, INSERT ON public.promises_paid_billing_events TO promises_runtime;

-- A verified Android message can locate only a receipt digest that was
-- already bound by the authenticated member. Raw tokens never reach SQL.
DROP POLICY IF EXISTS promises_play_lookup ON public.promises_test_checkouts;
CREATE POLICY promises_play_lookup ON public.promises_test_checkouts FOR SELECT TO promises_runtime
  USING (provider='googleplay' AND session_id ~ '^[a-f0-9]{64}$'
    AND current_setting('app.user_id',true)='hook:play:'||session_id);

-- Reconciliation claims only opaque attempt IDs from one ledger. The
-- permission to claim never grants a member access to other owners' rows.
-- A failed process leaves a short lease. Already verified grants have a
-- separate hard expiry, independent of scheduler activity.
DO $setup$
DECLARE ledger text; rel text; context_key text; fn text;
BEGIN
  FOREACH ledger IN ARRAY ARRAY['test','paid'] LOOP
    rel := 'promises_'||ledger||'_checkouts';
    context_key := 'sweep:billing:'||ledger;
    fn := 'promises_claim_'||ledger||'_checkouts';
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS next_review_at timestamptz NOT NULL DEFAULT now()',rel);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (next_review_at, attempt_id)
       WHERE state IN (''open'',''paused'',''active'',''revoked'') AND provider IN (''stripe'',''paystack'')',rel||'_review',rel);
    -- FORCE RLS also applies to the schema owner executing this narrowly
    -- scoped function. The runtime cannot use this policy directly.
    EXECUTE format('DROP POLICY IF EXISTS promises_claim_review ON public.%I',rel);
    EXECUTE format('CREATE POLICY promises_claim_review ON public.%I TO %I
       USING (current_setting(''app.user_id'',true)=%L AND state IN (''open'',''paused'',''active'',''revoked'')
         AND provider IN (''stripe'',''paystack''))
       WITH CHECK (current_setting(''app.user_id'',true)=%L)',rel,current_user,context_key,context_key);
    EXECUTE format($create$
      CREATE OR REPLACE FUNCTION public.%I()
        RETURNS TABLE(gateway text, reference uuid)
        LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $claim$
        WITH due AS (
          SELECT c.attempt_id FROM public.%I c
          WHERE current_setting('app.user_id',true)=%L
            AND c.state IN ('open','paused','active','revoked')
            AND c.provider IN ('stripe','paystack')
            AND c.next_review_at<=now()
          ORDER BY c.next_review_at,c.attempt_id
          LIMIT 12 FOR UPDATE SKIP LOCKED
        )
        UPDATE public.%I c
          SET next_review_at=now()+CASE
            WHEN c.state='active' AND c.paid_until>now()+interval '2 hours' THEN interval '1 hour'
            WHEN c.state='revoked' OR (c.state='paused' AND c.changed_at<now()-interval '1 day') THEN interval '6 hours'
            ELSE interval '10 minutes' END
          FROM due WHERE c.attempt_id=due.attempt_id
          RETURNING c.provider,c.attempt_id
        $claim$
    $create$,fn,rel,context_key,rel);
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I() FROM PUBLIC',fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I() TO promises_runtime',fn);
    EXECUTE format('GRANT UPDATE (next_review_at) ON public.%I TO promises_runtime',rel);
  END LOOP;
END; $setup$;
-- Read only aggregate billing states through the migration owner's view.
-- Direct checkout access for the application role remains owner-scoped.
DROP POLICY IF EXISTS promises_paid_counts ON public.promises_paid_checkouts;
CREATE POLICY promises_paid_counts ON public.promises_paid_checkouts FOR SELECT TO CURRENT_USER
 USING (current_setting('app.ops_role',true)='admin' AND nullif(current_setting('app.user_id',true),'') IS NOT NULL);
CREATE OR REPLACE VIEW public.promises_ops_billing WITH (security_barrier=true) AS
 SELECT provider,CASE WHEN state='active' AND paid_until<=now() THEN 'expired' ELSE state END AS status,
 count(*)::int AS count FROM public.promises_paid_checkouts
 WHERE current_setting('app.ops_role',true)='admin' AND nullif(current_setting('app.user_id',true),'') IS NOT NULL
 GROUP BY 1,2;
REVOKE ALL ON public.promises_ops_billing FROM PUBLIC;
GRANT SELECT ON public.promises_ops_billing TO promises_runtime;
COMMIT;
