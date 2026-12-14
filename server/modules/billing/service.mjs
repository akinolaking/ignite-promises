import { Problem, bad } from '../../shared/errors.mjs';
import { randomUUID } from 'node:crypto';

const current = row => row?.state === 'active' && Date.parse(row.paid_until) > Date.now();
const checkout = row => row?.state === 'open' && row.redirect_url;
const grant = principal => ({ ...principal, adFree:true, access:'subscription' });
const inProgress = () => { throw new Problem(409, 'A checkout is already in progress. Refresh your plan.', 'checkout_pending'); };
function destination(provider, url) {
  const allowed = provider === 'stripe' ? 'https://checkout.stripe.com' : 'https://checkout.paystack.com';
  const parsed = URL.parse(url);
  if (!parsed || parsed.origin !== allowed || parsed.username || parsed.password || !parsed.pathname.slice(1)) {
    throw new Problem(503, 'Invalid checkout destination.');
  }
  return parsed.href;
}
export function billingService({ store, providers, price, origin, reader = false }) {
  const available = Object.keys(providers);
  async function reconcile(row, event) {
    if (!row || !providers[row.provider] || ['starting','expired'].includes(row.state)) return row;
    const status = await providers[row.provider].status(row, event);
    if (!status || (status.state === 'open' && row.state !== 'open')) return row;
    if (!event && status.state === row.state && (status.payment ?? row.payment_id) === row.payment_id &&
        Date.parse(status.until || '1970-01-01') === Date.parse(row.paid_until || '1970-01-01')) return row;
    return store.apply(row, status, event?.event || 'sync:' + row.attempt_id + ':' + row.revision);
  }
  return {
    async access(principal) {
      if (!principal?.userId || principal.adFree || (!available.length && !reader)) return principal;
      try {
        if (reader) return await store.hasTestAccess(principal.userId) ? grant(principal) : principal;
        const row = await store.get(principal.userId);
        return providers[row?.provider] && current(row) ? grant(principal) : principal;
      } catch {
        // Preserve access to the underlying Free experience on a storage outage.
        return principal;
      }
    },
    async manage(principal) {
      if (!available.length || !origin) throw new Problem(503, 'Subscription management unavailable.');
      const row = await store.get(principal.userId);
      if (!row?.customer_id || !providers[row.provider] || row.owner_id !== principal.userId ||
          !['active','paused','revoked'].includes(row.state)) {
        throw new Problem(404, 'No managed subscription on this account.');
      }
      const url = URL.parse(await providers[row.provider].manage(row, origin));
      const valid = row.provider === 'stripe'
        ? url?.origin === 'https://billing.stripe.com' && url.pathname.startsWith('/p/')
        : url?.origin === 'https://paystack.com' && url.pathname.startsWith('/manage/subscriptions/');
      if (!valid || url.username || url.password) throw new Problem(503, 'Invalid subscription destination.');
      return {url:url.href};
    },
    async summary(principal) {
      const basic = { mode:'test', amount:price, currency:'USD', interval:'month',
        plan:principal.adFree ? 'pro' : 'free', pending:false, pendingProvider:null,
        ready:false, providers:[], manager:principal.access === 'subscription' ? 'clerk' : null };
      if (!available.length || !origin || principal.adFree) return basic;
      let row;
      try { row = await store.get(principal.userId); }
      catch { return basic; }
      // A process may have stopped before returning a payment URL.
      // Let the reservation SQL decide whether its lease has expired.
      if (row?.state === 'starting' && Date.parse(row.changed_at) <= Date.now() - 120000) row = undefined;
      if (row && !providers[row.provider]) return basic;
      try { row = await reconcile(row); }
      catch {
        // Never create a second subscription because reconciliation failed.
        if (!checkout(row)) return { ...basic, plan:current(row) ? 'pro' : 'free',
          manager:row?.customer_id ? row.provider : null, retry:true };
        return { ...basic, pending:true, pendingProvider:row.provider, ready:true,
          providers:[row.provider], retry:true };
      }
      const pro = current(row);
      const pending = Boolean(row && !pro && row.state !== 'expired');
      const canStart = !pro && (!pending || checkout(row)) && principal.access !== 'unavailable';
      return { ...basic, plan:pro ? 'pro' : 'free', pending, pendingProvider:pending ? row.provider : null,
        manager:row?.customer_id && row.state !== 'expired' ? row.provider : null,
        ready:Boolean(canStart), providers:canStart ? (pending ? [row.provider] : available) : [] };
    },
    async start(principal, provider) {
      if (!['stripe','paystack'].includes(provider)) bad('Choose a supported provider.');
      if (!origin || !providers[provider] || principal.access === 'unavailable') {
        throw new Problem(503, 'Test checkout unavailable.', 'checkout_unavailable');
      }
      if (principal.adFree) throw new Problem(409, 'Pro is already active.', 'already_active');
      const owner = principal.userId;
      const attempt = await store.reserve(owner, provider, randomUUID());
      if (!attempt) {
        const existing = await store.get(owner);
        if (current(existing)) throw new Problem(409, 'Pro is already active.', 'already_active');
        if (!checkout(existing) || existing.provider !== provider) inProgress();
        return {url:destination(provider, existing.redirect_url)};
      }
      let session;
      try {
        session = await providers[provider].start(attempt, origin);
        session.url = destination(provider, session.url);
      } catch (error) {
        // A failed initialization never delivered a checkout URL to a member.
        await store.finish(attempt, null);
        throw error;
      }
      await store.finish(attempt, session);
      return {url:session.url};
    },
    async webhook(provider, headers, raw) {
      if (!providers[provider]) throw new Problem(503, 'Test payments disabled.');
      const event = providers[provider].webhook(raw, headers);
      if (event && typeof event.id === 'string' && /^[\w.=-]{1,160}$/.test(event.id)) {
        const row = await store.locate(provider, event.id);
        if (row) await reconcile(row, event);
      }
      return {received:true};
    }
  };
}
