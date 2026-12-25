import { billingRoutes } from './routes.mjs';
import { billingService } from './service.mjs';
import { billingRepository } from './repository.mjs';
import { googlePlayProvider } from './providers/googleplay.mjs';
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

const productionHost = 'https://app.mypromises.xyz';
const signed = value => /^whsec_[a-zA-Z0-9_-]{16,}$/.test(value || '');
function paidDeployment(env) {
  return env.PROMISES_BILLING_MODE === 'live' && env.VERCEL_ENV === 'production' &&
    env.VERCEL_PROJECT_ID === 'prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk' &&
    env.APP_ORIGIN?.split(',')[0] === productionHost &&
    env.NEON_PROJECT_ID && env.NEON_PROJECT_ID !== 'rough-queen-87958143' &&
    URL.parse(env.DATABASE_URL)?.username === 'promises_runtime' &&
    /^pk_live_/.test(env.CLERK_PUBLISHABLE_KEY || '') && /^sk_live_/.test(env.CLERK_SECRET_KEY || '');
}

export function createBilling({ connect, authenticate, proEnabled, env = process.env, fetcher = globalThis.fetch }) {
  const live = Boolean(paidDeployment(env));
  const store = billingRepository(connect, live);
  const providers = {}, enabled = [];
  const restricted = env.VERCEL_PROJECT_ID === testProject || env.VERCEL_PROJECT_PRODUCTION_URL === testHost;
  const local = !env.VERCEL_ENV && env.NODE_ENV !== 'production';
  const preview = env.VERCEL_ENV === 'preview' && env.VERCEL_GIT_COMMIT_REF === 'feature/promises-edge-checkin';
  const origin = URL.parse(env.APP_ORIGIN?.split(',')[0].trim() ||
    (env.VERCEL_URL ? 'https://' + env.VERCEL_URL : ''));
  const trusted = origin && (origin.protocol === 'https:' ||
    (local && origin.protocol === 'http:' && ['localhost','127.0.0.1'].includes(origin.hostname)));
  const testing = !restricted && (preview || local) && trusted &&
    !origin.hostname.endsWith('mypromises.xyz') && env.PROMISES_BILLING_MODE !== 'live';
  if (testing) {
    if (sandbox(env.STRIPE_SECRET_KEY)) {
      providers.stripe = stripeProvider({env, fetcher});
      if (signed(env.STRIPE_WEBHOOK_SECRET) && env.PROMISES_STRIPE_RECEIVER_VERIFIED === 'true') enabled.push('stripe');
    }
    if (sandbox(env.PAYSTACK_SECRET_KEY)) {
      providers.paystack = paystackProvider({env, fetcher, store});
      if (signed(env.PAYSTACK_WEBHOOK_SECRET) && env.PROMISES_PAYSTACK_RECEIVER_VERIFIED === 'true') enabled.push('paystack');
    }
  } else if (live && /^sk_live_[a-zA-Z0-9_]{20,}$/.test(env.STRIPE_LIVE_SECRET_KEY || '') &&
      signed(env.STRIPE_LIVE_WEBHOOK_SECRET)) {
    providers.stripe = stripeProvider({env:{STRIPE_SECRET_KEY:env.STRIPE_LIVE_SECRET_KEY,
      STRIPE_WEBHOOK_SECRET:env.STRIPE_LIVE_WEBHOOK_SECRET}, fetcher, live});
    if (env.PROMISES_STRIPE_LIVE_RECEIVER_VERIFIED === 'true' &&
        env.PROMISES_STRIPE_LIVE_CHECKOUT === 'enabled') enabled.push('stripe');
  }
  // Store verification is confined to a closed Android sandbox until native
  // billing and server notifications have been tested together.
  const play = testing && env.PROMISES_PLAY_TEST_ENABLED === 'true'
    ? googlePlayProvider({env,fetcher}) : null;
  const service = billingService({store, providers, enabled, price, origin:origin?.origin,
    reader:testReader(env), live, play, report(provider,reason) {
      // Only fixed provider names and event categories. Never forward
      // receipts, request bodies, provider messages or account identifiers.
      if (env.VERCEL==='1' || env.PROMISES_BILLING_RECONCILE) {
        console.warn(JSON.stringify({event:'billing.review',provider,reason,mode:live?'live':'test'}));
      }
    }});
  const mode=live?'live':'test';
  const scheduled=env.PROMISES_BILLING_RECONCILE===mode && !restricted &&
    (live || (testing && preview)) && Object.keys(providers).length>0;
  const gateways=['stripe','paystack','googleplay'].map(provider=>({
    provider,configured:live&&!!providers[provider],enabled:live&&enabled.includes(provider)
  }));
  return { gateways, access:service.access, routes:billingRoutes({service, authenticate, restricted, proEnabled}),
    ...(scheduled ? { sweep:service.sweep } : {}),
    ...(preview && testing && play?.consume && env.PROMISES_PLAY_TEST_NOTIFICATIONS==='enabled'
      ? { playUpdates:service.playUpdates } : {}) };
}
