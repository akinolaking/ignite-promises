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
COMMIT;
