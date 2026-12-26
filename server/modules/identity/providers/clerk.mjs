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
  const user = await clerk.users.getUser(userId);
  const cutoff=user.privateMetadata?.promisesPauseCutoff;
  // A resumed account must never revive a session opened before a pause.
  // This also covers delayed token expiry and partial provider revocation.
  if(cutoff!=null) {
    const current=await clerk.sessions.getSession(sessionId);
    if(!validAfterPause(current,userId,sessionId,cutoff))
      throw new Problem(403,'Sign out and sign back in to continue.','account_paused');
  }
  // Keep the SDK client and its credentials within the adapter. Every request
  // rechecks the current user even if the session token has not expired yet.
  return {
    userId, sessionId, firstFactorAge: sessionClaims?.fva?.[0], factorAge: sessionClaims?.fva?.[1],
    // A valid short-lived token can outlast a revoked session. Recheck the
    // Clerk session itself before issuing or consuming erasure confirmation.
    async emailCodeSessionAge() {
      if (sessionClaims?.act || user.twoFactorEnabled || user.emailAddresses?.length !== 1) return;
      const session = await clerk.sessions.getSession(sessionId);
      if (!session.clientId || session.id !== sessionId || session.userId !== userId ||
          session.actor || session.status !== 'active') return;
      const client = await clerk.clients.getClient(session.clientId);
      return emailCodeSessionAge(session, client, sessionClaims?.fva?.[0]);
    },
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
    // First-name updates are scoped to the already authenticated user, never
    // a member selected by the requesting client.
    setFirstName:firstName=>setClerkFirstName(clerk,user,firstName),
    setCountry:country=>setClerkCountry(clerk,user,country),
    setPaused: paused => updatePause(clerk,userId,paused),
    async memberPage(offset,query,includeCountry=false) {
      const page=await clerk.users.getUserList({limit:25,offset,...(query?{query}:{})});
      return {total:page.totalCount,users:page.data.map(member=>directoryMember(member,includeCountry))};
    },
    async memberExists(target){return (await clerk.users.getUser(target)).id===target;},
    async memberStatus(target,suspend) {
      const member=await (suspend?clerk.users.banUser(target):clerk.users.unbanUser(target));
      if(member.id!==target||member.banned!==suspend)throw new Problem(503,'Could not confirm the account change.');
      return {id:target,banned:member.banned};
    },
    user,
    subscription: () => clerk.billing.getUserBillingSubscription(userId),
    plans: offset => clerk.billing.getPlanList({ payerType: 'user', limit: 100, offset })
  };
}

export async function setClerkFirstName(clerk,user,firstName) {
  if (!user?.id || !firstName) return false;
  if (user.firstName===firstName) return true;
  const updated=await clerk.users.updateUser(user.id,{firstName});
  return updated?.id===user.id&&updated.firstName===firstName;
}
export async function setClerkCountry(clerk,user,country) {
  if (!user?.id || !(country===null||typeof country==='string'&&/^[A-Z]{2}$/.test(country))) return false;
  if ((user.privateMetadata?.promisesCountry??null)===country) return true;
  const updated=await clerk.users.updateUserMetadata(user.id,{privateMetadata:{promisesCountry:country}});
  return updated?.id===user.id&&(updated.privateMetadata?.promisesCountry??null)===country;
}
export function directoryMember(member,includeCountry=false) {
  const primary=member.emailAddresses?.find(e=>e.id===member.primaryEmailAddressId);
  return {id:member.id,name:[member.firstName,member.lastName].filter(Boolean).join(' ')||primary?.emailAddress||'Member',
    needsProfileName:!member.firstName?.trim(),
    email:primary?.emailAddress??null,verified:primary?.verification?.status==='verified',
    banned:!!member.banned,locked:!!member.locked,selfPaused:member.privateMetadata?.selfPaused===true,
    createdAt:member.createdAt,lastSignInAt:member.lastSignInAt??null,
    ...(includeCountry?{country:typeof member.privateMetadata?.promisesCountry==='string'&&/^[A-Z]{2}$/.test(member.privateMetadata.promisesCountry)?member.privateMetadata.promisesCountry:null}:{})};
}

export function validAfterPause(current,userId,sessionId,cutoff) {
  return Number.isSafeInteger(cutoff) && Number.isSafeInteger(current?.createdAt) &&
    current.createdAt>cutoff && current.userId===userId && current.id===sessionId &&
    current.status==='active' && !current.actor;
}

export async function updatePause(clerk,userId,paused) {
  const cutoff=Date.now();
  const privateMetadata=paused?{selfPaused:true,promisesPauseCutoff:cutoff}:{selfPaused:false};
  const updated=await clerk.users.updateUserMetadata(userId,{privateMetadata});
  if(updated?.id!==userId || updated.privateMetadata?.selfPaused!==paused ||
     (paused && updated.privateMetadata?.promisesPauseCutoff!==cutoff))
    throw new Problem(503,'Could not confirm the account change.');
  if(!paused)return;
  // Revoke only this account's earlier sessions. Bound the work on a request.
  // The persisted cutoff is the access barrier even if list/revoke is delayed.
  try {
    for(let pass=0;pass<4;pass++) {
      const page=await clerk.sessions.getSessionList({userId,status:'active',limit:25});
      const eligible=page.data.filter(s=>s.userId===userId && s.status==='active' &&
          Number.isSafeInteger(s.createdAt) && s.createdAt<=cutoff);
      if(!eligible.length)break;
      await Promise.allSettled(eligible.map(s=>clerk.sessions.revokeSession(s.id)));
      if(page.data.length<25)break;
    }
  } catch {
    // No provider details or session IDs belong in application logs.
    console.warn('Session revocation deferred. Pre-pause sessions remain blocked.');
  }
}

// Clerk reports the strategy at client level. Never infer it from token age.
// Only accept a client with exactly one session, bound to this account. Cap
// freshness at session creation even if another method was used to reverify.
export function emailCodeSessionAge(session,client,factorAge,now=Date.now()) {
  if (!session?.id || !session.userId || !session.clientId || session.actor || session.status!=='active' ||
      client?.id!==session.clientId || client.lastActiveSessionId!==session.id ||
      client.lastAuthenticationStrategy!=='email_code' ||
      client.sessionIds?.length!==1 || client.sessionIds[0]!==session.id ||
      client.sessions?.length!==1 || client.sessions[0]?.id!==session.id ||
      client.sessions[0].userId!==session.userId || client.sessions[0].actor ||
      client.sessions[0].status!=='active' || !Number.isSafeInteger(session.createdAt) ||
      session.createdAt>now || !Number.isInteger(factorAge) || factorAge<0) return;
  const age=Math.max(factorAge, Math.floor((now-session.createdAt)/60000));
  return age<60 ? age : undefined;
}
