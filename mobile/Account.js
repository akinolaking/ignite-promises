import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { isRunningInExpoGo } from 'expo';
import { ClerkProvider, useAuth, useSession, useUser, useSignIn, useSignUp, useSSO } from '@clerk/expo';
import { useHostedAuth } from '@clerk/expo/hosted-auth';
import { tokenCache } from '@clerk/expo/token-cache';
import { versionedRequest, mobileConfig } from './release.mjs';
import { nativeAccess } from './arrivalRoute.mjs';
import { journeyRequest } from './journeyPages.mjs';

const { key, base, production } = mobileConfig({
  channel: process.env.EXPO_PUBLIC_BUILD_CHANNEL,
  apiUrl: process.env.EXPO_PUBLIC_API_URL,
  publishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
});
const disabled = async () => false;
const empty = { profile: {}, history: [], sync: false, adFree: false, access: 'unavailable' };
const paused = { ...empty, paused: true, error: 'Account access is paused.' };
const expired = { ...empty, expired: true, error: 'Your session has ended. Sign in again to continue.' };
const pauseState=error=>({...paused,selfPaused:error?.selfPaused===true});
const changed = () => new Error('Your account changed. Please try again.');

function plan(result) {
  // An included account and a legacy grant may have no gateway deadline.
  if (result?.adFree===true && result.access!=='unavailable' && result.proUntil!=null) {
    const deadline=Date.parse(result.proUntil);
    if (!Number.isFinite(deadline) || deadline<=Date.now()) return {adFree:false,access:'free',proUntil:null};
    return {adFree:true,access:'subscription',proUntil:new Date(deadline).toISOString()};
  }
  if (result?.access === 'unavailable') return { access: 'unavailable', adFree: false };
  if (result?.adFree === true) {
    return { adFree: true, access: result.access === 'subscription' ? 'subscription' : 'included' };
  }
  return { adFree: false, access: 'free' };
}

function loadedAccount(result) {
  if (typeof result?.sync !== 'boolean') throw new Error('Invalid account response.');
  // Production requires the current profile and consent service. Never fall
  // back to local member privileges after a failed or incomplete lookup.
  if (!result.sync || (production && !Number.isInteger(result.journalLimit))) throw changed();
  return {
    sync: result.sync, ...plan(result), profile: result.profile || {},
    history: Array.isArray(result.history) ? result.history : [],
    nextBefore: result.nextBefore || null, lockedCount: result.lockedCount || 0,
    entryRevisions: result.entryRevisions === true,
    operations: result.sync && Number.isInteger(result.journalLimit),
  };
}

async function request(path, method = 'GET', data, session, signal, operation) {
  // Only the explicitly configured deployment receives requests. Public lookups
  // never carry a token, even if someone has signed in on this device.
  if (!base || !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[a-z0-9_-]+)*$/i.test(base)) {
    throw new Error('Cloud services are not configured.');
  }
  const media = method === 'GET' && data === undefined && /^\/api\/media\?id=[a-z0-9-]+$/.test(path);
  const chapter = method === 'GET' && data === undefined && /^\/api\/media\?id=[a-z0-9-]+&chapter=WEB$/.test(path);
  const room = method === 'GET' && data === undefined && /^\/api\/live\?code=[A-Z0-9]{6}$/.test(path);
  const live = path === '/api/live' && method === 'POST';
  const anonymous = media || room || (live && ['share','join','depart','report','quality'].includes(data?.action));
  const journey = journeyRequest(path, method, data);
  const ministry = path === '/api/ministry' && (method === 'GET' || method === 'POST');
  const staff = ((path==='/api/reviews'||path==='/api/reviews?scope=staff')&&method==='GET'&&data===undefined)
    || (path==='/api/reviews'&&method==='POST'&&['assign','start','outcome'].includes(data?.action))
    || (path==='/api/cockpit'&&method==='POST'&&
        ((data?.action==='staffQueue'&&['technical','safeguarding'].includes(data.scope))
        || ['claimIncident','resolveIncident','claimAlert','promptHandover'].includes(data?.action)));
  const operations = ministry || staff || ['/api/operations','/api/partners'].includes(path) && (method === 'GET' || method === 'POST');
  const status = path === '/api/account' && method === 'POST' && ['pause','resume','deleteRequest','deleteConfirm'].includes(data?.action);
  const billing = path === '/api/billing' && method === 'GET' && data === undefined;
  if (!anonymous && !chapter && !status && !operations && !journey && !billing &&
      !(live && ['create','resume','end','roleInfo','approveGuest','removeGuest','rotatePass','cue','lock','unlock','rooms','delegate','revokeRole','acceptRole','removeListener','haltAudio','delegateEnd','openRelay','closeRelay'].includes(data?.action))) throw new Error('Unknown account endpoint.');
  if (signal?.aborted || operation?.aborted) throw changed();
  const headers = { Accept: 'application/json' };
  if (journey) {
    try { headers['x-time-zone'] = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
    catch { headers['x-time-zone'] = 'UTC'; }
  }
  if (!anonymous) {
    if (!session) throw new Error('Sign in to continue.');
    const token = await session.getToken();
    if (signal?.aborted || operation?.aborted) throw changed();
    if (!token) throw Object.assign(changed(), {status:401, authenticated:true});
    headers.Authorization = 'Bearer ' + token;
  }
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel);
  operation?.addEventListener('abort', cancel);
  const timer = setTimeout(cancel, media ? 8000 : 15000);
  try {
    const response = await fetch(base + versionedRequest(path), {
      method, headers, signal: controller.signal, credentials: 'omit', redirect: 'error',
      cache: 'no-store', body: JSON.stringify(data),
    });
    if (!response.ok) {
      const detail = status || ministry || staff || response.status === 403 || response.status === 409 ? await response.json().catch(() => null) : null;
      throw Object.assign(new Error('Request failed.'), {
        ...(status || ministry || staff || (response.status===409 && journey) ? {code: detail?.code} : {}),
        status: response.status, authenticated: !anonymous,
        paused: !anonymous && ['account_paused','self_paused'].includes(detail?.code),
        selfPaused: !anonymous && detail?.code === 'self_paused',
      });
    }
    const value = await response.json();
    if (signal?.aborted || controller.signal.aborted) throw changed();
    return value;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    operation?.removeEventListener('abort', cancel);
  }
}

const guest = {
  ...empty, userId: null, name: '', configured: false, ready: true, error: '',
  connected: !!base, production, base,
  api: (path, method, data, operation) => request(path, method, data, null, null, operation),
  signIn: disabled, signUp: disabled, signOut: disabled, refreshAccess: disabled,
};
export const offlineGuest = {
  ...guest, connected:false, base:null, offline:true,
  api:async()=>{throw new Error('Return online to use this feature.');},
};

// This subtree is keyed by the Clerk session. Signing out or switching accounts
// unmounts the previous journal, cancels its requests and discards its drafts.
function AccountSession({ children, session, user, signOut, setup }) {
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const { startSSOFlow } = useSSO();
  const { startHostedAuth } = useHostedAuth();
  const [cloud, setCloud] = useState(null);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const owner = useRef(null);

  useLayoutEffect(() => {
    const controller = new AbortController();
    owner.current = { session, signal: controller.signal };
    return () => controller.abort();
  }, [session?.id]);

  const api = useCallback((path, method, data, operation) => {
    const current = owner.current;
    if (!current || current.signal.aborted) return Promise.reject(changed());
    return request(path, method, data, current.session, current.signal, operation).catch(err => {
      if (!current.signal.aborted) {
        if (err.paused) setCloud(pauseState(err));
        else if (err.authenticated && err.status===401) setCloud(expired);
      }
      throw err;
    });
  }, []);

  useEffect(() => {
    if (!session || !base) return;
    let mounted = true;
    api('/api/me').then(result => {
      if (!mounted) return;
      setCloud(loadedAccount(result));
    }).catch(err => {
      if (mounted && !(err.authenticated && err.status===401)) setCloud(err.paused ? pauseState(err) : { ...empty, unverified:true, error: err.status === 403
        ? 'Account access is restricted.' : 'Reconnect to verify your account.' });
    });
    return () => { mounted = false; };
  }, [api, session?.id]);

  // Recheck the signed account after renewal or cancellation. Never grant a
  // plan locally or replace the person's current journal when refreshing.
  const refreshing = useRef(null);
  const refreshAccess = useCallback(() => {
    if (refreshing.current) return refreshing.current;
    const current = owner.current;
    if (!current?.session || !user) return Promise.resolve(false);
    refreshing.current = (async () => {
      try {
        if (!base) return false;
        const result = await api(cloud?.paused || cloud?.expired || cloud?.unverified ? '/api/me' : '/api/me?access=1');
        if (current.signal.aborted) return false;
        const next = plan(result);
        if (base && typeof result?.adFree !== 'boolean') throw changed();
        if (cloud?.paused || cloud?.expired || cloud?.unverified) setCloud(loadedAccount(result));
        else setCloud(old => old?.paused || old?.expired ? old : { ...old, proUntil:null, ...next });
        return next.access;
      } catch (err) {
        if (!current.signal.aborted && base && !err.paused && err.status===403) {
          setCloud(old => old?.paused || old?.expired ? old : { ...old, access:'unavailable', adFree:false });
        }
        return false;
      }
    })().finally(() => { refreshing.current = null; });
    return refreshing.current;
  }, [api,user,cloud?.paused,cloud?.expired,cloud?.unverified]);

  useEffect(() => {
    if (!session || (base && !cloud)) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refreshAccess();
    });
    return () => subscription.remove();
  }, [refreshAccess, session?.id, !!cloud]);

  // Keep drafts and settings intact. The app already hides past entries,
  // stops voice and reloads scoped history whenever adFree changes.
  useEffect(()=>{
    const until=cloud?.proUntil, end=Date.parse(until);
    if (!cloud?.adFree || !Number.isFinite(end) || !session) return;
    let timer,done=false;
    const check=()=>{
      if (done) return;
      clearTimeout(timer);
      const remaining=end-Date.now();
      if (remaining>0) { timer=setTimeout(check,Math.min(remaining,86400000));return; }
      done=true;
      setCloud(old=>old?.proUntil===until ? {...old,adFree:false,access:'free',proUntil:null} : old);
      void refreshAccess();
    };
    const wake=AppState.addEventListener('change',state=>{if(state==='active')check();});
    check();
    return ()=>{done=true;clearTimeout(timer);wake.remove();};
  },[session?.id,cloud?.adFree,cloud?.proUntil,refreshAccess]);

  async function authenticate(mode) {
    if (busy.current || !!session !== (mode === 'sign-out')) return false;
    busy.current = true;
    setError('');
    try {
      if (session) {
        await signOut({ sessionId: session.id });
        return true;
      }
      const { createdSessionId } = await startHostedAuth({ mode, redirectUrl: 'ignitepromises://auth-callback' });
      return !!createdSessionId;
    } catch {
      setError(session ? 'Could not sign out. Try again.' : 'Could not open your account. Try again.');
      return false;
    } finally {
      busy.current = false;
    }
  }

  async function changePause(pause) {
    const current=owner.current;
    if(!current?.session || (pause ? !cloud?.sync : !cloud?.selfPaused))return false;
    try {
      const result=await api('/api/account','POST',{action:pause?'pause':'resume'});
      if(current.signal.aborted || result.paused!==pause)return false;
      if(pause)setCloud({...paused,selfPaused:true});
      else {
        const restored=await api('/api/me');
        if(current.signal.aborted)return false;
        setCloud(loadedAccount(restored));
      }
      return true;
    } catch { return false; }
  }
  const ready = !session || !base || !!cloud;
  const account = {
    ...guest, ...cloud, configured: true, ready, api, refreshAccess, changePause,
    auth: session ? undefined : nativeAccess({signIn, signUp, startSSOFlow, setup,
      active: () => !!owner.current && !owner.current.signal.aborted && !owner.current.session}),
    email: user?.primaryEmailAddress?.emailAddress || '',
    setupAge: session && setup.current?.sessionId === session.id ? setup.current.age : undefined,
    userId: user?.id || null, name: user?.firstName || user?.fullName || '',
    error: error || cloud?.error || '',
    signIn: () => authenticate('sign-in'), signUp: () => authenticate('sign-up'),
    signOut: () => authenticate('sign-out'),
  };
  return <React.Fragment key={cloud?.paused ? 'paused' : cloud?.expired ? 'expired' : ready ? 'ready' : 'loading'}>{children(account)}</React.Fragment>;
}

function HostedAccounts({ children }) {
  const setup = useRef(null);
  const { isLoaded, isSignedIn, userId, sessionId, signOut } = useAuth();
  const { session } = useSession();
  const { user } = useUser();
  useLayoutEffect(() => {
    if (isLoaded && setup.current && setup.current.sessionId !== sessionId) setup.current = null;
  }, [isLoaded, sessionId]);
  if (!isLoaded || (isSignedIn && (session?.id !== sessionId || user?.id !== userId))) {
    return children({ ...guest, configured: true, ready: false });
  }
  return (
    <AccountSession key={isSignedIn ? sessionId : 'guest'} session={isSignedIn ? session : null}
      user={isSignedIn ? user : null} signOut={signOut} setup={setup}>
      {children}
    </AccountSession>
  );
}

export function Accounts({ children }) {
  // Expo Go does not own the installed app's custom authentication scheme.
  if (process.env.EXPO_PUBLIC_BUILD_CHANNEL==='production' && (!production || !key || isRunningInExpoGo())) {
    return children({...offlineGuest,configurationError:true});
  }
  if (!key || isRunningInExpoGo()) return children(guest);
  return (
    <ClerkProvider publishableKey={key} tokenCache={tokenCache}>
      <HostedAccounts>{children}</HostedAccounts>
    </ClerkProvider>
  );
}

export default Accounts;
