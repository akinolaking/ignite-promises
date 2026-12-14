import { billingRoutes } from './routes.mjs';
import { billingService } from './service.mjs';
import { billingRepository } from './repository.mjs';
import { stripeProvider } from './providers/stripe.mjs';
import { paystackProvider } from './providers/paystack.mjs';
import { price, sandbox } from './providers/shared.mjs';

export function createBilling({ connect, authenticate, env = process.env, fetcher = globalThis.fetch }) {
  const store = billingRepository(connect);
  const providers = {};
  const local = !env.VERCEL_ENV && env.NODE_ENV !== 'production';
  const preview = env.VERCEL_ENV === 'preview';
  const origin = URL.parse(env.APP_ORIGIN?.split(',')[0].trim() ||
    (env.VERCEL_URL ? 'https://' + env.VERCEL_URL : ''));
  const trusted = origin && (origin.protocol === 'https:' ||
    (local && origin.protocol === 'http:' && ['localhost','127.0.0.1'].includes(origin.hostname)));
  if ((preview || local) && trusted && !origin.hostname.endsWith('mypromises.xyz')) {
    if (sandbox(env.STRIPE_SECRET_KEY)) providers.stripe = stripeProvider({env, fetcher});
    if (sandbox(env.PAYSTACK_SECRET_KEY)) providers.paystack = paystackProvider({env, fetcher, store});
  }
  const service = billingService({store, providers, price, origin:origin?.origin});
  return { access:service.access, routes:billingRoutes({service, authenticate}) };
}
