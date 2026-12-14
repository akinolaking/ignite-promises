import { Problem } from '../../shared/errors.mjs';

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

async function subscriptionAccess({ subscription, plans }) {
  const { status, subscriptionItems } = await subscription();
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
    const { data, totalCount } = await plans(offset);
    for (const plan of data) {
      if (missing.delete(plan.id) && coversVoice(plan)) return 'subscription';
    }
    offset += data.length;
    if (!data.length || !(offset < totalCount)) break;
  }
  return missing.size ? 'unavailable' : 'free';
}

async function accountAccess(verified, withBilling, billingEnabled) {
  const { userId, user } = verified;
  if (user.banned || user.locked || user.deprovisioned || user.privateMetadata?.suspended === true) {
    throw new Problem(403, 'Account access is paused.', 'account_paused');
  }
  if (user.privateMetadata?.selfPaused === true) throw new Problem(403,'Your account is paused.','self_paused');
  if (!withBilling) return Number.isInteger(verified.factorAge) && verified.factorAge >= 0 ?
    { userId, factorAge: verified.factorAge } : { userId };
  const result = access => ({
    userId, billingEnabled, access, adFree: access === 'subscription' || access === 'included'
  });
  if (user.publicMetadata?.adFree === true) return result('included');
  if (!billingEnabled) return result('free');
  try {
    return result(await subscriptionAccess(verified));
  } catch {
    // Keep journal sync available if Clerk Billing alone is unreachable.
    return result('unavailable');
  }
}

export function identityService({ publicKey, verify, billingEnabled }) {
  return {
    async changeStatus(headers, action) {
      if (!['pause','resume'].includes(action)) throw new Problem(400,'Invalid status');
      const account = await verify(headers);
      const {user} = account;
      if (user.banned || user.locked || user.deprovisioned || user.privateMetadata?.suspended === true) {
        throw new Problem(403,'Account access is paused.','account_paused');
      }
      const paused = action === 'pause';
      await account.setPaused(paused);
      return {paused};
    },
    config: () => ({ clerkPublishableKey: publicKey() }),
    async authenticate(credentials, withBilling = false) {
      const verified = await verify(credentials);
      return accountAccess(verified, withBilling, billingEnabled());
    }
  };
}
