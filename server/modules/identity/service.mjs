import { createHash, randomBytes } from 'node:crypto';
import { Problem, bad } from '../../shared/errors.mjs';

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

export function identityService({ publicKey, verify, billingEnabled }, {privacy, staffMfa, policy, env={}, validCountry=value=>value===null}={}) {
  async function staffFactor(verified,principal,credentials){
    if(credentials['x-promises-staff-mfa']!=='1'||!staffMfa)return principal;
    const alternate=await staffMfa.factorAge(verified).catch(()=>undefined);
    return Number.isInteger(alternate)?{...principal,staffVerificationAge:alternate,staffVerificationMethod:'clerk_email_code'}:principal;
  }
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
      const config = {clerkPublishableKey: publicKey(),...(env.PROMISES_PROFILE_COUNTRY_V2==='true'?{profileCountry:true}:{}),...(env.PROMISES_PROFILE_NAME_SYNC_V2==='true'?{profileNameSync:true}:{})};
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
    async members(credentials,query,body) {
      const verified=await verify(credentials);
      const principal=await staffFactor(verified,await accountAccess(verified,false,billingEnabled()),credentials);
      const admins=(env.PROMISES_SUPER_ADMINS||'').split(',').map(x=>x.trim());
      if(!admins.includes(principal.userId)||!await verified.sessionActive?.())throw new Problem(403,'Administrator access required.','staff_required');
      const max=body?5:60;
      const recent=age=>Number.isInteger(age)&&age>=0&&age<=max;
      if(!recent(principal.factorAge)&&!(principal.staffVerificationMethod==='clerk_email_code'&&recent(principal.staffVerificationAge)&&principal.staffVerificationAge<max))throw new Problem(403,'Verify staff access again.','mfa_required');
      if(!body){
        const offset=Number(query.get('offset')||'0'),search=query.get('search')||'';
        if(!Number.isSafeInteger(offset)||offset<0||offset>10000||search.length>100||[...query.keys()].some(k=>!['offset','search'].includes(k))||query.getAll('offset').length>1||query.getAll('search').length>1)bad();
        await privacy.staffAudit(principal.userId,'members.read');
        const result=await verified.memberPage(offset,search,env.PROMISES_PROFILE_COUNTRY_V2==='true');
        const missing=env.PROMISES_PROFILE_NAME_SYNC_V2==='true'?result.users.filter(x=>x.needsProfileName===true).map(x=>x.id):[];
        // A directory read must never overwrite a real Clerk identity name or
        // access an arbitrary caller-selected account. On a DB outage keep
        // the provider's label; the owner can retry synchronization later.
        let fallback=new Map();
        if(missing.length&&privacy.staffProfileNames){
          try {fallback=new Map((await privacy.staffProfileNames(principal.userId,missing)).map(row=>[row.id,row.name]));}
          catch {}
        }
        return {total:result.total,offset,users:result.users.map(({needsProfileName,...x})=>({...x,protected:admins.includes(x.id),
          ...(needsProfileName&&fallback.get(x.id)?{name:fallback.get(x.id),nameSource:'profile'}:{}),
          ...(env.PROMISES_PROFILE_COUNTRY_V2==='true'?{country:validCountry(x.country)?x.country:null}:{})}))};
      }
      if(query.size||!['suspend','restore'].includes(body.action)||!/^user_[A-Za-z0-9]+$/.test(body.id||'')||body.confirmation!==body.action.toUpperCase())bad();
      if(admins.includes(body.id)||body.id===principal.userId)throw new Problem(403,'Super-admin accounts must be managed by the authorised identity operator.');
      if(!await verified.memberExists(body.id))throw new Problem(404,'Member not found.');
      await privacy.staffAudit(principal.userId,body.action==='suspend'?'members.suspend.requested':'members.restore.requested',body.id);
      if(body.action==='suspend'&&!await privacy.endSharing(body.id))throw new Problem(503,'Could not safely end existing sharing.');
      const result=await verified.memberStatus(body.id,body.action==='suspend');
      await privacy.staffAudit(principal.userId,body.action==='suspend'?'members.suspended':'members.restored',body.id);
      return result;
    },
    async staffMfa(credentials) {
      const verified=await verify(credentials);
      await accountAccess(verified,false,billingEnabled());
      if(!await verified.sessionActive?.())throw new Problem(401,'Sign in again.');
      return staffMfa.status(verified);
    },
    async authenticateApplicant(credentials) {
      const verified=await verify(credentials);
      const principal=await accountAccess(verified,false,billingEnabled());
      if(!await verified.sessionActive?.())throw new Problem(401,'Sign in again to continue.');
      const age=await staffMfa?.applicantFactorAge(verified);
      return Number.isInteger(age)?{...principal,applicationVerificationAge:age}:principal;
    },
    async authenticateEditorial(credentials) {
      const verified=await verify(credentials);
      const principal=await accountAccess(verified,false,billingEnabled());
      if(!await verified.sessionActive?.())throw new Problem(401,'Sign in again to continue.');
      const email=verified.user.emailAddresses?.find(e=>e.id===verified.user.primaryEmailAddressId&&e.verification?.status==='verified');
      return {...await staffFactor(verified,principal,credentials),verifiedEmail:email?.emailAddress};
    },
    async syncFirstName(credentials, owner, firstName, onlyIfBlank=false) {
      const verified = await verify(credentials);
      const principal = await accountAccess(verified,false,billingEnabled());
      if (principal.userId !== owner || !await verified.sessionActive?.())
        throw new Problem(401,'Sign in again to save your name.');
      // A legacy settings client may clear its personal display name; never
      // silently erase a person's provider name. Explicit nonblank names only.
      if (!firstName||(onlyIfBlank&&verified.user?.firstName?.trim())) return;
      if(typeof firstName!=='string'||firstName.length>80||
        /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(firstName))
        bad('Invalid first name');
      if (!await verified.setFirstName?.(firstName))
        throw new Problem(503,'Could not confirm the saved name. Please try again.');
    },
    async syncCountry(credentials,owner,country) {
      if(!validCountry(country))bad('Invalid country');
      const verified=await verify(credentials);
      const principal=await accountAccess(verified,false,billingEnabled());
      if(principal.userId!==owner||!await verified.sessionActive?.())
        throw new Problem(401,'Sign in again to save your country.');
      if(!await verified.setCountry?.(country))
        throw new Problem(503,'Could not confirm your country. Please try again.');
    },
    async authenticate(credentials, withBilling = false) {
      const verified = await verify(credentials);
      const principal=await accountAccess(verified,withBilling,billingEnabled());
      return withBilling?principal:staffFactor(verified,principal,credentials);
    }
  };
}
