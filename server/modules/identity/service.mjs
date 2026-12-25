import { createHash, randomBytes } from 'node:crypto';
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

async function subscriptionAccess({ subscription, plans }, closing=false) {
  const { status, subscriptionItems } = await subscription();
  if (!Array.isArray(subscriptionItems)) return 'unavailable';
  if (closing && !['active','canceled','ended','abandoned'].includes(status)) return 'unavailable';
  if (!closing && !['active', 'canceled'].includes(status)) return 'free';
  // Erasure must cover any non-default billing plan, including a scheduled
  // change or an unpaid invoice, even when that plan grants no voice access.
  const requiresPlan = plan => closing ? plan.isDefault !== true : coversVoice(plan);
  const now = Date.now();
  const missing = new Set();
  for (const item of subscriptionItems) {
    if (closing) {
      if (['abandoned','ended','expired'].includes(item.status) ||
          (Number.isFinite(item.endedAt)&&item.endedAt<=now) ||
          (item.status==='canceled'&&Number.isFinite(item.periodEnd)&&item.periodEnd<=now)) continue;
    } else if (!currentItem(item, now)) continue;
    if (!item.plan) missing.add(item.planId);
    else if (requiresPlan(item.plan)) return 'subscription';
  }

  // Clerk can omit the embedded plan. Match only IDs on this user's current
  // items and withhold checkout if a plan cannot be identified.
  if ([...missing].some(id => typeof id !== 'string' || !id)) return 'unavailable';
  let offset = 0;
  while (missing.size) {
    const { data, totalCount } = await plans(offset);
    for (const plan of data) {
      if (missing.delete(plan.id) && requiresPlan(plan)) return 'subscription';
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

const fresh = age => Number.isInteger(age) && age >= 0 && age < 5;
const challengeHash = (user,session,token) => createHash('sha256')
  .update(JSON.stringify(['promises-erasure-v1',user,session,token])).digest('hex');

// The operator may enable email-code sign-in for a pre-existing, pinned
// super-admin. Require a provider-confirmed strategy and a matching session.
export async function pinnedStaffVerificationAge(account,env) {
  if(env.PROMISES_STAFF_EMAIL_SIGNIN!=='true' || !account.sessionId ||
      !/^user_[A-Za-z0-9]+$/.test(account.userId||'') ||
      !(env.PROMISES_SUPER_ADMINS||'').split(',').map(x=>x.trim()).includes(account.userId))return;
  let pinned;
  try { pinned=JSON.parse(env.PROMISES_STAFF_ADMIN_EMAILS||'{}')[account.userId]; } catch { return; }
  const email=account.user?.emailAddresses?.find(e=>e.id===account.user.primaryEmailAddressId&&e.verification?.status==='verified')?.emailAddress;
  if(typeof pinned!=='string'||!pinned||typeof email!=='string'||email.toLowerCase()!==pinned.toLowerCase())return;
  const age=account.firstFactorAge;
  if(!Number.isInteger(age)||age<0||age>60)return;
  try {
    if(account.user.twoFactorEnabled || account.user.emailAddresses.length!==1 || !await account.sessionActive?.())return;
    const emailAge=await account.emailCodeSessionAge?.();
    if(Number.isInteger(emailAge)&&emailAge>=0&&emailAge<60)return Math.max(age,emailAge);
  } catch { /* fail closed */ }
}

export function identityService({ publicKey, verify, billingEnabled }, {privacy, policy, env={}}={}) {
  return {
    async changeStatus(headers, action) {
      if (!['pause','resume'].includes(action)) throw new Problem(400,'Invalid status');
      const account = await verify(headers);
      const {user} = account;
      if (user.banned || user.locked || user.deprovisioned || user.privateMetadata?.suspended === true) {
        throw new Problem(403,'Account access is paused.','account_paused');
      }
      const paused = action === 'pause';
      if (!await account.sessionActive?.()) throw new Problem(401,'Sign in again to continue.');
      if(paused) {
        // Fail closed: never confirm an account pause with exposed feelings.
        // If Clerk becomes unavailable after this point, privacy remains on.
        if (!await privacy?.endSharing(account.userId))
          throw new Problem(503,'Could not confirm that sharing has stopped.');
      } else if(user.privateMetadata?.selfPaused!==true || !fresh(account.firstFactorAge) ||
          (user.twoFactorEnabled && !fresh(account.factorAge))) {
        throw new Problem(403,'Sign in again before resuming.','recent_login_required');
      }
      await account.setPaused(paused);
      return {paused};
    },
    async config() {
      const config = {clerkPublishableKey: publicKey()};
      if (policy) {
        try { config.generated = Boolean((await policy()).generated); }
        catch { config.generated = false; }
      }
      return config;
    },
    async erase(headers, body) {
      const confirming = body.action === 'deleteConfirm';
      if (confirming && (body.confirmation !== 'DELETE' ||
        typeof body.challenge !== 'string' || !/^[0-9a-f]{64}$/.test(body.challenge))) {
        throw new Problem(400,'Type DELETE to confirm.','confirmation_required');
      }
      const account = await verify(headers);
      const {userId, user, sessionId, firstFactorAge, factorAge} = account;
      if (user.banned || user.locked || user.deprovisioned || user.privateMetadata?.suspended === true)
        throw new Problem(403,'Account access is paused.','account_paused');
      if (!sessionId || !fresh(firstFactorAge) || (user.twoFactorEnabled && !fresh(factorAge)) ||
          !await account.sessionActive?.()) {
        throw new Problem(403,'Sign out and sign back in to confirm your identity.','recent_login_required');
      }
      if (typeof account.remove !== 'function' || !privacy) throw new Problem(503,'Deletion unavailable.');
      // A paused Promises account can still be removed. Authority and paid
      // obligations must be resolved before irreversible changes to its records.
      let ministers;
      try { ministers=JSON.parse(env.PROMISES_MINISTERS || '[]'); } catch {}
      if ((Array.isArray(ministers) && ministers.some(record=>record?.id===userId)) ||
          [env.PROMISES_SUPER_ADMINS,env.PROMISES_REVIEWERS].some(v=>v?.split(',').some(id=>id.trim()===userId))) {
        throw new Problem(409,'Arrange staff handover before deletion.','handover_required');
      }
      if (billingEnabled() || env.CLERK_BILLING_ENABLED === 'true') {
        let access;
        try { access = await subscriptionAccess(account,true); } catch {}
        if (access !== 'free') throw new Problem(409,'Resolve your subscription before deletion.','billing_unresolved');
      }
      const challenge = confirming ? body.challenge : randomBytes(32).toString('hex');
      const proof = challengeHash(userId, sessionId, challenge);
      const state = await privacy[confirming ? 'confirm' : 'request'](userId, proof);
      if (state === 'billing') throw new Problem(409,'Resolve your subscription before deletion.','billing_unresolved');
      if (state === 'handover') throw new Problem(409,'Arrange ministry handover before deletion.','handover_required');
      if (state === 'expired') throw new Problem(409,'Please start deletion again.','confirmation_expired');
      if (!confirming && ['issued','retry'].includes(state)) return {challenge, retry:state==='retry'};
      if (state !== 'erased' || !confirming) throw new Problem(503,'Deletion unavailable.');
      // Commit erasure before retiring credentials. A Clerk outage leaves
      // writes blocked by a hashed tombstone and permits another owner retry.
      try { if (await account.remove()) return {deleted:true}; } catch {}
      return {deleted:false, identityPending:true};
    },
    async authenticate(credentials, withBilling = false) {
      const verified = await verify(credentials);
      const principal=await accountAccess(verified, withBilling, billingEnabled());
      if(withBilling)return principal;
      const age=await pinnedStaffVerificationAge(verified,env);
      return Number.isInteger(age)?{...principal,staffVerificationAge:age,staffVerificationMethod:'clerk_email_code'}:principal;
    }
  };
}
