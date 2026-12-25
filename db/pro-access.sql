BEGIN;
SET LOCAL lock_timeout='2s';
ALTER TABLE public.promises_controls DROP CONSTRAINT IF EXISTS promises_controls_provider_check;
ALTER TABLE public.promises_controls ADD CONSTRAINT promises_controls_provider_check
 CHECK (provider IN ('scripture','music','generated','pro'));
INSERT INTO public.promises_controls(provider,enabled) VALUES ('pro',false) ON CONFLICT (provider) DO NOTHING;
COMMIT;
