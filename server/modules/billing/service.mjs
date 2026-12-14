import { Problem, bad } from '../../shared/errors.mjs';
import { randomUUID } from 'node:crypto';

const current = row => row?.state === 'active' && new Date(row.paid_until).getTime() > Date.now();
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
const duration = row => row.provider==='googleplay' ? 900000 : 120000;
const stale = row => row?.state==='starting' && Date.parse(row.changed_at) <= Date.now()-duration(row);

export function billingService({ store, providers, price, origin, reader = false, enabled = [], live = false, play }) {
  const configured = Boolean(Object.keys(providers).length || play);
  const supported = row => row?.provider==='googleplay' ? Boolean(play) : Boolean(providers[row?.provider]);
  function checkPlay(principal) {
    if (!play || principal.access==='unavailable') throw new Problem(503,'Google Play is unavailable.','play_unavailable');
    if (principal.adFree) throw new Problem(409,'Pro is already active.','already_active');
  }
  async function reconcile(row, event) {
    if (!row || !providers[row.provider] || ['starting','expired'].includes(row.state)) return row;
    const gateway = providers[row.provider];
    const status = await gateway.status(row, event);
    // An early success webhook can arrive while the checkout is still settling.
    // Ask the gateway for a retry without consuming the event ID or re-enabling checkout.
    if (event?.paid && (status?.state==='open' || (status?.state==='paused' && !row.paid_until))) {
      throw new Problem(503,'Payment confirmation is still processing.');
    }
    if (!status || (status.state === 'open' && row.state !== 'open')) return row;
    if (status.state==='active') {
      // Reconciliation may REMOVE access. Only a signed positive event tied
      // to this exact payment and a fresh server lookup can grant or extend it.
      if (row.state==='revoked' && row.payment_id===status.payment) return row;
      if (!gateway.confirms(row,status,event)) {
        if (row.state==='open') {
          return store.apply(row,{state:'paused',customer:status.customer,payment:status.payment},
            'await:'+row.attempt_id+':'+row.revision);
        }
        return row;
      }
      if (row.paid_until && Date.parse(status.until)<new Date(row.paid_until).getTime()) return row;
    }
    if (!event && status.state === row.state && (status.payment ?? row.payment_id) === row.payment_id &&
        Date.parse(status.until || '1970-01-01') === new Date(row.paid_until || 0).getTime()) return row;
    return store.apply(row, status, event?.event || 'sync:' + row.attempt_id + ':' + row.revision);
  }
  return {
    async access(principal) {
      if (!principal?.userId || principal.adFree || (!configured && !reader)) return principal;
      try {
        if (reader) return await store.hasTestAccess(principal.userId) ? grant(principal) : principal;
        const row = await store.get(principal.userId);
        return supported(row) && current(row) ? grant(principal) : principal;
      } catch {
        // Preserve access to the underlying Free experience on a storage outage.
        return principal;
      }
    },
    async playIntent(principal) {
      checkPlay(principal);
      const owner=principal.userId;
      // Acquire the same per-owner checkout lease as a browser purchase.
      const row = await store.reserve(owner,'googleplay',randomUUID());
      if (!row) {
        const existing = await store.get(owner);
        if (current(existing)) throw new Problem(409,'Pro is already active.','already_active');
        if (existing?.provider!=='googleplay' || existing.state!=='starting') inProgress();
      }
      return play.intent(owner);
    },
    async playVerify(principal,token) {
      checkPlay(principal);
      const owner=principal.userId;
      const receipt=await play.verify(owner,token);
      const {status,fingerprint}=receipt;
      let row=await store.get(owner);
      // A restore may be the first server contact. Never acknowledge a
      // purchase over an existing web subscription or a different Play token.
      if (!row || (row.state==='expired' && row.session_id!==fingerprint)) {
        if (!['active','pending'].includes(status.state)) throw new Problem(409,'No active purchase to restore.','play_inactive');
        row=await store.reserve(owner,'googleplay',randomUUID());
      }
      if (!row || row.provider!=='googleplay') inProgress();
      if (row.state==='starting') {
        if (!['active','pending'].includes(status.state)) throw new Problem(409,'No active purchase to restore.','play_inactive');
        row=await store.linkPlay(row,fingerprint);
      }
      if (row.session_id!==fingerprint) inProgress();
      // A pending purchase can settle long after the initial lease expires.
      // Keep this hash bound and block a second sale until Play resolves it.
      if (status.state==='pending') {
        throw new Problem(409,'Finish your pending purchase in Google Play.','play_pending');
      }
      // Only the one-way receipt hash is stored. The native app can present
      // the purchase again if the provider or the final commit is interrupted.
      const acknowledged=await receipt.acknowledge();
      if (status.state!==row.state || (status.payment && status.payment!==row.payment_id) ||
          (status.until && Date.parse(status.until)!==new Date(row.paid_until).getTime())) {
        row=await store.apply(row,status,'play:'+row.attempt_id+':'+row.revision);
      }
      return {plan:current(row)?'pro':'free',state:row.state,until:row.paid_until?new Date(row.paid_until).toISOString():null,acknowledged};
    },
    async manage(principal) {
      if (!configured || !origin) throw new Problem(503, 'Subscription management unavailable.');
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
      const basic = { mode:live?'live':'test', ...(live ? {liveCheckout:enabled.includes('stripe')} : {}), amount:price, currency:'USD', interval:'month',
        plan:principal.adFree ? 'pro' : 'free', pending:false, pendingProvider:null,
        ready:false, providers:[], manager:principal.access === 'subscription' ? 'clerk' : null };
      if (!configured || !origin || principal.adFree) return basic;
      let row;
      try { row = await store.get(principal.userId); }
      catch { return basic; }
      // A process may have stopped before returning a payment URL.
      // Let the reservation SQL decide whether its lease has expired.
      if (stale(row)) row = undefined;
      if (row && row.state!=='expired' && !supported(row)) return basic;
      if (row?.provider==='googleplay' && row.state!=='expired') {
        return {...basic,plan:current(row)?'pro':'free',manager:'googleplay',pending:!current(row)};
      }
      try { row = await reconcile(row); }
      catch {
        // Never create a second subscription because reconciliation failed.
        if (!checkout(row)) return { ...basic, plan:current(row) ? 'pro' : 'free',
          manager:row?.customer_id ? row.provider : null, retry:true };
        return { ...basic, pending:true, pendingProvider:row.provider, retry:true };
      }
      const pro = current(row);
      const pending = Boolean(row && !pro && row.state !== 'expired');
      const canStart = enabled.length>0 && !pro && (!pending || (checkout(row) && enabled.includes(row.provider))) &&
        principal.access !== 'unavailable';
      return { ...basic, plan:pro ? 'pro' : 'free', pending, pendingProvider:pending ? row.provider : null,
        awaitingEvent:Boolean(row?.state==='paused' && row.payment_id && !row.paid_until),
        manager:row?.customer_id && row.state !== 'expired' ? row.provider : null,
        ready:Boolean(canStart), providers:canStart ? (pending ? [row.provider] : enabled) : [] };
    },
    async start(principal, provider) {
      if (!['stripe','paystack'].includes(provider)) bad('Choose a supported provider.');
      if (!origin || !providers[provider] || !enabled.includes(provider) || principal.access === 'unavailable') {
        throw new Problem(503, 'Checkout unavailable.', 'checkout_unavailable');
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
      if (!providers[provider]) throw new Problem(503, 'Payment provider unavailable.');
      const event = providers[provider].webhook(raw, headers);
      if (event && typeof event.id === 'string' && /^[\w.=-]{1,160}$/.test(event.id)) {
        const row = await store.locate(provider, event.id);
        if (row?.state==='starting') throw new Problem(503,'Retry after checkout initialization.');
        if (row) await reconcile(row, event);
      }
      return {received:true};
    }
  };
}
