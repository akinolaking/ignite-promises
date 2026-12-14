/** Vercel Node handlers. All private queries bind their owner to a verified Clerk session. */
import { scopedNeon } from '../../db/scoped-neon.mjs';

const productionOrigin = 'https://mypromises.xyz';
const productionKey = 'pk_live_' + Buffer.from('clerk.mypromises.xyz$').toString('base64');

export class Problem extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const bad = (message = 'Invalid request') => { throw new Problem(400, message); };

export function endpoint(methods, run) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!methods.includes(req.method)) {
      res.setHeader('Allow', methods.join(', '));
      return res.status(405).json({ error: 'Method not allowed' });
    }
    try {
      const result = await run(req);
      return res.status(200).json(result);
    } catch (err) {
      // No tokens, journal text, provider errors or account details in logs or responses.
      if (err instanceof Problem) {
        const body = { error: err.message };
        if (err.code) body.code = err.code;
        return res.status(err.status).json(body);
      }
      return res.status(503).json({ error: 'Service currently unavailable. Please try again.' });
    }
  };
}

function origins() {
  const { APP_ORIGIN, VERCEL_URL, VERCEL_PROJECT_PRODUCTION_URL } = process.env;
  const list = APP_ORIGIN ? APP_ORIGIN.split(',') :
    [VERCEL_URL, VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean).map(host => 'https://' + host);
  const parsed = list.map(v => URL.parse(v.trim()));
  if (parsed.some(url => !url || !['https:', 'http:'].includes(url.protocol))) return [];
  return parsed.map(url => url.origin);
}

export function publicKey() {
  const { APP_ORIGIN, VERCEL_ENV, NODE_ENV, CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY } = process.env;
  const allowed = origins();
  if (!CLERK_SECRET_KEY || !/^pk_(test|live)_/.test(CLERK_PUBLISHABLE_KEY || '') || !allowed.length) return null;
  // Never trust a generated deployment hostname or a development Clerk instance on the public app.
  if ((VERCEL_ENV ?? NODE_ENV) === 'production' || allowed.includes(productionOrigin)) {
    if (APP_ORIGIN !== productionOrigin || CLERK_PUBLISHABLE_KEY !== productionKey ||
        !/^sk_live_\S+$/.test(CLERK_SECRET_KEY)) return null;
  }
  return CLERK_PUBLISHABLE_KEY;
}

// A canceled item can still cover the remainder of a paid period.
function currentItem(item, now) {
  const { status, periodStart, periodEnd, endedAt } = item;
  if (!['active', 'canceled'].includes(status) || endedAt != null ||
      !Number.isFinite(periodStart) || periodStart > now) return false;
  return (status === 'active' && periodEnd === null) ||
    (Number.isFinite(periodEnd) && periodEnd > now);
}

function coversVoice(plan) {
  return plan.forPayerType === 'user' && plan.isDefault === false &&
    (plan.slug === 'ad_free' || plan.features?.some(feature => feature.slug === 'voice_checkins'));
}

async function subscriptionAccess(billing, userId) {
  const { status, subscriptionItems } = await billing.getUserBillingSubscription(userId);
  if (!Array.isArray(subscriptionItems)) return 'unavailable';
  if (!['active', 'canceled'].includes(status)) return 'free';
  const now = Date.now();
  const missing = new Set();
  for (const item of subscriptionItems) {
    if (!currentItem(item, now)) continue;
    if (!item.plan) missing.add(item.planId);
    else if (coversVoice(item.plan)) return 'subscription';
  }

  // Clerk can omit the embedded plan. Match only IDs on this user's current
  // items and withhold checkout if a plan cannot be identified.
  if ([...missing].some(id => typeof id !== 'string' || !id)) return 'unavailable';
  let offset = 0;
  while (missing.size) {
    const { data, totalCount } = await billing.getPlanList({ payerType: 'user', limit: 100, offset });
    for (const plan of data) {
      if (missing.delete(plan.id) && coversVoice(plan)) return 'subscription';
    }
    offset += data.length;
    if (!data.length || !(offset < totalCount)) break;
  }
  return missing.size ? 'unavailable' : 'free';
}

export async function accountAccess(clerk, userId, withBilling) {
  // Read the user on every authenticated route, even with an unexpired session token.
  const user = await clerk.users.getUser(userId);
  if (user.banned || user.locked || user.deprovisioned || user.privateMetadata?.suspended === true) {
    throw new Problem(403, 'Account access is paused.', 'account_paused');
  }
  if (!withBilling) return { userId };
  const billingEnabled = process.env.CLERK_BILLING_ENABLED === 'true';
  const result = access => ({
    userId, billingEnabled, access, adFree: access === 'subscription' || access === 'included'
  });
  if (user.publicMetadata?.adFree === true) return result('included');
  if (!billingEnabled) return result('free');
  try {
    return result(await subscriptionAccess(clerk.billing, userId));
  } catch {
    // Keep journal sync available if Clerk Billing alone is unreachable.
    return result('unavailable');
  }
}

export async function session(req, withBilling = false) {
  const authorization = req.headers.authorization;
  const denied = () => { throw new Problem(401, 'Sign in again to continue'); };
  if (!/^Bearer [^\s]+$/.test(authorization || '')) return denied();
  const publishableKey = publicKey();
  if (!publishableKey) throw new Problem(503, 'Accounts are not configured');
  const allowed = origins();
  const origin = req.headers.origin ?? allowed[0];
  if (!allowed.includes(origin)) return denied();
  const { createClerkClient } = await import('@clerk/backend');
  const clerk = createClerkClient({ publishableKey, secretKey: process.env.CLERK_SECRET_KEY });
  const state = await clerk.authenticateRequest(new Request(origin + '/api/', { headers: { authorization, origin } }), {
    // Mobile sessions may omit azp. Always verify any signed party below.
    authorizedParties: req.headers.origin ? allowed : undefined, acceptsToken: 'session_token'
  });
  if (!state.isAuthenticated) return denied();
  const { userId, sessionId, sessionClaims } = state.toAuth();
  if (sessionClaims?.azp != null && !allowed.includes(sessionClaims.azp)) return denied();
  if (!userId || !sessionId) return denied();
  return accountAccess(clerk, userId, withBilling);
}

export async function database(context) {
  if (!process.env.DATABASE_URL) throw new Problem(503, 'Cloud sync is not configured');
  const { neon } = await import('@neondatabase/serverless');
  return scopedNeon(neon(process.env.DATABASE_URL), context);
}

export function readBody(req, fields) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
    throw new Problem(415, 'Expected application/json');
  }
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return bad(); }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(k => !fields.includes(k))) bad();
  return body;
}

export function preferences(profile) {
  const valid = {
    name: v => typeof v === 'string' && v.length <= 80,
    scene: v => ['blue', 'night', 'green', 'purple'].includes(v),
    tradition: v => typeof v === 'string' && v.length <= 80,
    goal: v => Number.isInteger(v) && v >= 1 && v <= 7,
    showScore: v => typeof v === 'boolean'
  };
  if (!profile || typeof profile !== 'object' || Array.isArray(profile) ||
      Object.entries(profile).some(([k, v]) => !Object.hasOwn(valid, k) || !valid[k](v))) bad('Invalid preferences');
  return profile;
}

export function confirmedEntry(body, moods) {
  const { moodId, day, ref, reflection = '' } = body;
  const choice = moods.find(m => m.id === moodId && m.ref === ref);
  if (!choice || choice.ref !== ref) bad('Choose a valid feeling and reference');
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day ||
      day.slice(0, 4) === '0000') bad('Invalid local date');
  if (typeof reflection !== 'string' || reflection.length > 2000) bad('Invalid reflection');
  return { moodId, day, ref, reflection: reflection.trim() };
}
