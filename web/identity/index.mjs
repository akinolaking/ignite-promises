import { recap, journalLimit } from '../../modules/journey/index.mjs';
import { apiCredentials, apiPath } from '../shared/request.mjs';
// Clerk's browser bundles are hosted by the Frontend API encoded in its publishable key.
// https://clerk.com/docs/js-frontend/getting-started/quickstart
let clerk, unsubscribe, active, loading;
let generation = 0;

function empty(configured) {
  return { configured, userId: null, name: '', adFree: false, sync: false, profile: {}, history: [] };
}

function script(src, key) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    const timeout = setTimeout(() => { el.remove(); reject(new Error('Account service timed out')); }, 12000);
    el.async = true;
    el.crossOrigin = 'anonymous';
    el.referrerPolicy = 'no-referrer';
    if (key) el.setAttribute('data-clerk-publishable-key', key);
    el.onload = () => { clearTimeout(timeout); resolve(); };
    el.onerror = () => { clearTimeout(timeout); reject(new Error('Account service unavailable')); };
    el.src = src;
    document.head.appendChild(el);
  });
}

async function loadClerk(key) {
  if (!/^pk_(test|live)_[A-Za-z0-9+/]+=*$/.test(key)) throw new Error('Invalid key');
  const domain = atob(key.split('_')[2]);
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}\$$/i.test(domain)) throw new Error('Invalid account domain');
  const base = 'https://' + domain.slice(0, -1) + '/npm/@clerk/';
  await script(base + 'ui@1/dist/ui.browser.js');
  await script(base + 'clerk-js@6/dist/clerk.browser.js', key);
  await window.Clerk.load({ ui: { ClerkUI: window.__internal_ClerkUICtor }, telemetry: false });
  return window.Clerk;
}

function current(account) {
  return !!account && account === active && clerk?.user?.id === account.userId &&
    clerk?.session?.id === account.sessionId;
}

export async function api(path, method = 'GET', data, signal) {
  // Never send a session token to provider URLs or follow redirects with it.
  const memberRoute = /^\/api\/(operations|cockpit|ministry|partners|billing|account)$/.test(path) && ['GET','POST'].includes(method);
  const historyPage = method === 'GET' && /^\/api\/me\?(?:export=1(?:&before=\d{4}-\d{2}-\d{2})?|before=\d{4}-\d{2}-\d{2})$/.test(path);
  const chapter = method === 'GET' && /^\/api\/media\?id=[a-z][a-z0-9_-]{0,47}&chapter=WEB$/.test(path);
  if (!memberRoute && !chapter && !historyPage && path !== '/api/me' && path !== '/api/entries' && !(path === '/api/live' && method === 'POST') &&
      !(path === '/api/me?access=1' && method === 'GET')) {
    throw new Error('Unknown account endpoint');
  }
  const account = active;
  if (!current(account)) throw new Error('Sign in to continue');
  signal?.throwIfAborted();
  account.controller.signal.throwIfAborted();
  const token = await clerk.session.getToken();
  if (!token || !current(account)) throw new Error('Your session changed');
  const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
  if (path.startsWith('/api/me') || path === '/api/entries') headers['X-Time-Zone'] = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const reply = await fetch(new URL(apiPath(path), window.location.origin), {
    method, headers, body: JSON.stringify(data), credentials: apiCredentials(), cache: 'no-store',
    redirect: 'error', signal: AbortSignal.any([account.controller.signal, AbortSignal.timeout(15000), signal].filter(Boolean))
  });
  if (!reply.ok && path === '/api/account' && ['deleteRequest','deleteConfirm'].includes(data?.action)) {
    const error = await reply.json().catch(()=>null);
    if (!current(account)) throw new Error('Your session changed');
    const code = error?.code;
    if (Object.hasOwn(deletionErrors, code)) throw Object.assign(new Error(deletionErrors[code]),{code});
    throw new Error('Deletion status unavailable');
  }
  if (reply.status === 409 && path==='/api/entries') {
    const error=await reply.json().catch(()=>null);
    if (!current(account)) throw new Error('Your session changed');
    throw Object.assign(new Error('This day changed.'),{status:409, code:error?.code==='entry_changed'?'entry_changed':'reflection_locked'});
  }
  if (reply.status === 403) {
    const result = await reply.json().catch(() => null);
    if (current(account) && ['mfa_required','staff_required','consent_required'].includes(result?.code)) {
      const messages={mfa_required:'Sign in with two-step verification to continue.',staff_required:'You do not have access to this workspace.',consent_required:'Review the current terms before continuing.'};
      throw Object.assign(new Error(messages[result.code]),{code:result.code});
    }
    if (current(account) && result?.code === 'self_paused') {
      account.selfPaused();
      throw new Error('Your account is paused.');
    }
    if (current(account) && result?.code === 'account_paused') {
      account.pause();
      throw new Error('Account access is paused.');
    }
  }
  if (reply.status === 503 && path === '/api/billing' && data?.provider === 'paystack') {
    const result = await reply.json().catch(() => null);
    if (!current(account)) throw new Error('Your session changed');
    // Never forward a server message, provider text or unknown error code.
    const code = result?.code === 'paystack_usd_unsupported'
      ? 'paystack_usd_unsupported' : 'paystack_unavailable';
    throw Object.assign(new Error('Paystack checkout unavailable.'),{code});
  }
  if (!reply.ok) throw Object.assign(new Error(reply.status === 401 ? 'Sign in again to continue' : 'Could not sync your account'), {status:reply.status});
  const result = await reply.json();
  if (!current(account)) throw new Error('Your session changed');
  signal?.throwIfAborted();
  account.controller.signal.throwIfAborted();
  return result;
}

function readAccess(result) {
  const billingEnabled = result.billingEnabled === true;
  if (result.access === 'unavailable' || typeof result.adFree !== 'boolean') {
    return { adFree: false, billingEnabled, access: 'unavailable' };
  }
  const access = result.adFree ? (result.access === 'subscription' ? 'subscription' : 'included') : 'free';
  if (result.adFree && result.proUntil!=null) {
    const deadline=Date.parse(result.proUntil);
    if (!Number.isFinite(deadline) || deadline<=Date.now()) return {adFree:false,billingEnabled,access:'free'};
    return { adFree:true, billingEnabled, access, proUntil:new Date(deadline).toISOString() };
  }
  return { adFree: result.adFree, billingEnabled, access };
}

// If a gateway month ends while the response is in transit, cap the
// returned history as well as the badge. Never merge two snapshots that
// could sit on opposite sides of a renewal or refund.
export function scopedJourney(result) {
  const access=readAccess(result);
  const history=Array.isArray(result.history) ? result.history : [];
  if (result.adFree===true && !access.adFree && result.proUntil!=null) {
    const now=new Date();
    const today=[now.getFullYear(),now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
    const {from}=recap([], 'month', today);
    const visible=history.filter(e=>e.day>=from && e.day<=today);
    return {...access,history:visible,journalLimit:journalLimit(false),nextBefore:null,lockedCount:history.length-visible.length};
  }
  return {...access,history,journalLimit:result.journalLimit,nextBefore:result.nextBefore||null,lockedCount:result.lockedCount||0};
}

export async function refreshAccess(includeJourney=false) {
  const account = active;
  const result = await api(includeJourney?'/api/me':'/api/me?access=1');
  if (!current(account)) throw new Error('Your session changed');
  account.plan = readAccess(result);
  return includeJourney ? scopedJourney(result) : account.plan;
}

export function mountPlans(element) {
  if (!current(active) || !active.plan?.billingEnabled || active.plan.access !== 'free') {
    throw new Error('Plans are unavailable');
  }
  const client = clerk;
  const { signal } = active.controller;
  signal.throwIfAborted();
  client.mountPricingTable(element, { for: 'user' });
  let mounted = true;
  function cleanup() {
    if (!mounted) return;
    mounted = false;
    signal.removeEventListener('abort', cleanup);
    client.unmountPricingTable(element);
  }
  signal.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}

export async function initAccount(callback) {
  const run = ++generation;
  unsubscribe?.();
  unsubscribe = undefined;
  active?.controller.abort();
  active = clerk = undefined;
  let instance;
  let profileCountry=false,profileNameSync=false;
  try {
    const response = await fetch(apiPath('/api/config'), {
      cache: 'no-store', credentials: apiCredentials(), redirect: 'error', signal: AbortSignal.timeout(6000)
    });
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      const config=await response.json();
      const {clerkPublishableKey}=config;
      profileCountry=config.profileCountry===true;profileNameSync=config.profileNameSync===true;
      if (clerkPublishableKey && run === generation) {
        loading ??= loadClerk(clerkPublishableKey);
        instance = await loading;
      }
    } else if (!response.ok && response.status !== 404) {
      throw new Error('Account service unavailable');
    }
  } catch {
    if (run !== generation) return;
    loading = undefined;
    callback({ ...empty(false), error: 'Accounts are unavailable. You can continue as a guest.' });
    return;
  }
  if (run !== generation) return;
  if (!instance) { callback(empty(false)); return; }
  clerk = instance;

  // Ignore routine resource updates. Invalidate requests before switching identity,
  // including a rapid sign-out and sign-in by the same person.
  let initialized = false;
  async function change({ user, session }) {
    if (run !== generation) return;
    const userId = user?.id, sessionId = session?.id;
    if (initialized && active?.sessionId === sessionId && active?.userId === userId) return;
    initialized = true;
    const previous = active;
    active = undefined;
    previous?.controller.abort();
    if (!userId || !sessionId) { callback(empty(true)); return; }
    if (previous) callback(empty(true));

    const account = {
      userId, sessionId, controller: new AbortController(),
      selfPaused() {
        if (this.controller.signal.aborted) return;
        this.paused = true;
        this.plan = readAccess({});
        callback({ ...empty(true), ...this.plan, userId, suspended: true, selfPaused: true });
      },
      pause() {
        if (this.controller.signal.aborted) return;
        this.controller.abort();
        this.plan = readAccess({});
        callback({ ...empty(true), ...this.plan, userId, suspended: true, error: 'Account access is paused.' });
      }
    };
    active = account;
    const state = { ...empty(true), userId, name: user.firstName || user.fullName || '',...(profileCountry?{profileCountry}:{}),...(profileNameSync?{profileNameSync}:{}) };
    try {
      const result = await api('/api/me');
      account.plan = readAccess(result);
      Object.assign(state, scopedJourney(result));
      state.sync = result.sync === true;
      state.entryRevisions = result.entryRevisions === true;
      state.profile = result.profile || {};
    } catch {
      Object.assign(state, readAccess({}));
      state.error = 'Could not load your account. Check your connection and reload.';
    }
    if (current(account) && !account.paused && !account.controller.signal.aborted) callback(state);
  }

  unsubscribe = clerk.addListener(change, { skipInitialEmit: true });
  await change(clerk);
}

export function signIn() {
  if (!clerk) return false;
  clerk.openSignIn();
  return true;
}

export function signUp() {
  if (!clerk) return false;
  clerk.openSignUp();
  return true;
}

export function manageAccount() {
  if (!current(active)) return false;
  clerk.openUserProfile();
  return true;
}

export async function signOut() {
  if (!current(active)) return false;
  await clerk.signOut({ sessionId: active.sessionId });
  return true;
}

const deletionErrors = {
  recent_login_required:'Sign out, sign back in and retry within five minutes. Use two-step verification if enabled.',
  billing_unresolved:'A payment or subscription needs attention. Resolve any pending checkout and wait for the paid period to end.',
  handover_required:'Arrange a handover of your staff duties before deleting your account.',
  confirmation_expired:'Confirmation expired. Start again to request a new one.',
  account_paused:'Contact support to review your account restrictions.'
};
let deleting = false;
export async function deleteAccount({notice}) {
  const account = active;
  if (deleting || !current(account)) return;
  deleting = true;
  try {
    const {challenge,retry} = await api('/api/account','POST',{action:'deleteRequest'});
    if (!current(account) || !/^[a-f0-9]{64}$/.test(challenge)) return;
    const warning = retry ? 'Your Promises data has already been removed. Finish deleting your sign-in?' :
      'Permanently delete this account, journal, requests, invitations and hosted sessions? Export anything you want to keep first. Cancel external subscriptions separately. Limited billing and audit records may remain.';
    const confirmation = window.prompt(warning+'\n\nType DELETE to continue. This cannot be undone.');
    if (!current(account) || confirmation === null) return;
    if (confirmation !== 'DELETE') return notice('Confirmation did not match. No changes made.');
    const result = await api('/api/account','POST',{action:'deleteConfirm',challenge,confirmation});
    if (!current(account)) return;
    if (result.identityPending) {
      window.alert('Your Promises data was erased. Your sign-in could not be removed yet. After reloading, select Delete account again to finish.');
      window.location.reload();
    } else if (result.deleted) {
      window.alert('Your account has been deleted.');
      await signOut().catch(()=>{});
      window.location.reload();
    } else throw new Error();
  } catch (error) {
    if (current(account)) window.alert(deletionErrors[error.code] || 'Couldn’t confirm deletion. Check your connection, sign in again and retry.');
  } finally { deleting = false; }
}
