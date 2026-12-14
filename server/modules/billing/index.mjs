import { billingRoutes } from './routes.mjs';
import { billingService } from './service.mjs';
import { billingRepository } from './repository.mjs';
import { stripeProvider } from './providers/stripe.mjs';
import { paystackProvider } from './providers/paystack.mjs';
import { price, sandbox } from './providers/shared.mjs';

// The publicly reachable Expo backend is its own Vercel production target.
// It may read one member's test access, never create or manage payments.
const testHost = 'ignite-promises-testing.vercel.app';
const testProject = 'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b';
export function isolatedTestProject(env) {
  return env.VERCEL_ENV === 'production' && env.VERCEL_PROJECT_ID === testProject &&
    env.VERCEL_PROJECT_PRODUCTION_URL === testHost;
}
function testReader(env) {
  return isolatedTestProject(env) && env.NEON_PROJECT_ID === 'rough-queen-87958143' &&
    (!env.APP_ORIGIN || env.APP_ORIGIN === 'https://' + testHost) &&
    /^pk_test_[A-Za-z0-9+/=_-]+$/.test(env.CLERK_PUBLISHABLE_KEY || '') &&
    /^sk_test_\S+$/.test(env.CLERK_SECRET_KEY || '');
}

export function createBilling({ connect, authenticate, env = process.env, fetcher = globalThis.fetch }) {
  const store = billingRepository(connect);
  const providers = {};
  const restricted = env.VERCEL_PROJECT_ID === testProject || env.VERCEL_PROJECT_PRODUCTION_URL === testHost;
  const local = !env.VERCEL_ENV && env.NODE_ENV !== 'production';
  const preview = env.VERCEL_ENV === 'preview';
  const origin = URL.parse(env.APP_ORIGIN?.split(',')[0].trim() ||
    (env.VERCEL_URL ? 'https://' + env.VERCEL_URL : ''));
  const trusted = origin && (origin.protocol === 'https:' ||
    (local && origin.protocol === 'http:' && ['localhost','127.0.0.1'].includes(origin.hostname)));
  if (!restricted && (preview || local) && trusted && !origin.hostname.endsWith('mypromises.xyz')) {
    if (sandbox(env.STRIPE_SECRET_KEY)) providers.stripe = stripeProvider({env, fetcher});
    if (sandbox(env.PAYSTACK_SECRET_KEY)) providers.paystack = paystackProvider({env, fetcher, store});
  }
  const service = billingService({store, providers, price, origin:origin?.origin, reader:testReader(env)});
  return { access:service.access, routes:billingRoutes({service, authenticate, restricted}) };
}
