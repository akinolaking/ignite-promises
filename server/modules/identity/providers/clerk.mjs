import { Problem } from '../../../shared/errors.mjs';

import { appSites } from '../../../shared/transport.mjs';
const productionKey = 'pk_live_' + Buffer.from('clerk.mypromises.xyz$').toString('base64');

function origins() {
  const { APP_ORIGIN, VERCEL_URL, VERCEL_PROJECT_PRODUCTION_URL } = process.env;
  const list = APP_ORIGIN ? APP_ORIGIN.split(',') :
    [VERCEL_URL, VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_BRANCH_URL].filter(Boolean).map(host => 'https://' + host);
  const parsed = list.map(v => URL.parse(v.trim()));
  if (parsed.some(url => !url || !['https:', 'http:'].includes(url.protocol))) return [];
  return parsed.map(url => url.origin);
}

export function publicKey() {
  const { APP_ORIGIN, VERCEL_ENV, NODE_ENV, CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY } = process.env;
  const allowed = origins();
  if (!CLERK_SECRET_KEY || !/^pk_(test|live)_/.test(CLERK_PUBLISHABLE_KEY || '') || !allowed.length) return null;
  if (process.env.VERCEL_PROJECT_ID === 'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b' &&
      process.env.VERCEL_PROJECT_PRODUCTION_URL === 'ignite-promises-testing.vercel.app' &&
      allowed.includes('https://ignite-promises-testing.vercel.app') &&
      CLERK_PUBLISHABLE_KEY.startsWith('pk_test_') && CLERK_SECRET_KEY.startsWith('sk_test_')) return CLERK_PUBLISHABLE_KEY;
  // Never trust a generated deployment hostname or a development Clerk instance on the public app.
  if ((VERCEL_ENV ?? NODE_ENV) === 'production' || allowed.some(h=>appSites.includes(h))) {
    if (!APP_ORIGIN || !APP_ORIGIN.split(',').every(h=>appSites.includes(h.trim())) || CLERK_PUBLISHABLE_KEY !== productionKey ||
        !/^sk_live_\S+$/.test(CLERK_SECRET_KEY)) return null;
  }
  return CLERK_PUBLISHABLE_KEY;
}

export const billingEnabled = () => process.env.CLERK_BILLING_ENABLED === 'true';

export async function verify({ authorization, origin: source }) {
  const denied = () => { throw new Problem(401, 'Sign in again to continue'); };
  if (!/^Bearer [^\s]+$/.test(authorization || '')) return denied();
  const publishableKey = publicKey();
  if (!publishableKey) throw new Problem(503, 'Accounts are not configured');
  const allowed = origins();
  const origin = source ?? allowed[0];
  if (!allowed.includes(origin)) return denied();
  const { createClerkClient } = await import('@clerk/backend');
  const clerk = createClerkClient({ publishableKey, secretKey: process.env.CLERK_SECRET_KEY });
  const state = await clerk.authenticateRequest(new Request(origin + '/api/', { headers: { authorization, origin } }), {
    // Mobile sessions may omit azp. Always verify any signed party below.
    authorizedParties: source ? allowed : undefined, acceptsToken: 'session_token'
  });
  if (!state.isAuthenticated) return denied();
  const { userId, sessionId, sessionClaims } = state.toAuth();
  if (sessionClaims?.azp != null && !allowed.includes(sessionClaims.azp)) return denied();
  if (!userId || !sessionId) return denied();
  // Keep the SDK client and its credentials within the adapter. Every request
  // rechecks the current user even if the session token has not expired yet.
  return {
    userId, sessionId, firstFactorAge: sessionClaims?.fva?.[0], factorAge: sessionClaims?.fva?.[1],
    // A valid short-lived token can outlast a revoked session. Recheck the
    // Clerk session itself before issuing or consuming erasure confirmation.
    async sessionActive() {
      const current = await clerk.sessions.getSession(sessionId);
      return current.id === sessionId && current.userId === userId && current.status === 'active' &&
        !current.actor && !sessionClaims?.act;
    },
    async remove() {
      try {
        const deleted = await clerk.users.deleteUser(userId);
        return deleted?.id === userId;
      } catch (error) {
        // An overlapping confirmed deletion may already have finished.
        if (error?.status !== 404) throw error;
        try { await clerk.users.getUser(userId); }
        catch (check) { if (check?.status === 404) return true; }
        return false;
      }
    },
    setPaused: paused => clerk.users.updateUserMetadata(userId, { privateMetadata: { selfPaused: paused } }),
    user: await clerk.users.getUser(userId),
    subscription: () => clerk.billing.getUserBillingSubscription(userId),
    plans: offset => clerk.billing.getPlanList({ payerType: 'user', limit: 100, offset })
  };
}
