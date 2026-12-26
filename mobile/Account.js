import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { isRunningInExpoGo } from 'expo';
import { ClerkProvider, useClerk, useAuth, useSession, useUser, useSignIn, useSignUp } from '@clerk/expo';
import { useHostedAuth } from '@clerk/expo/hosted-auth';
import {sessionCache} from './memberCache.mjs';
import {getNetworkStateAsync,addNetworkStateListener} from 'expo-network';
import { googleFlow } from './googleReturn.mjs';
import { useSignInWithGoogle } from '@clerk/expo/google';
import { resourceCache } from '@clerk/expo/resource-cache';
import * as authStore from 'expo-secure-store';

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
  return {...subscription(result),proEnabled:result?.proEnabled===true};
}
function subscription(result) {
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
    profileCountry: result.profileCountry===true,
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
  const licensedScripture = process.env.EXPO_PUBLIC_PROMISES_SCRIPTURE_V2==='true' && method==='GET' && data===undefined &&
    (/^\/api\/media\?edition=NKJV&access=1$/.test(path)||/^\/api\/media\?edition=NKJV&passage=[A-Z0-9]{3}\.[1-9]\d{0,2}(?:\.[1-9]\d{0,2}(?:-[1-9]\d{0,2})?)?$/.test(path));
  const room = method === 'GET' && data === undefined && /^\/api\/live\?code=[A-Z0-9]{6}$/.test(path);
  const live = path === '/api/live' && method === 'POST';
  const devotionalPublic=method==='GET'&&path==='/api/today?scope=public'&&data===undefined;
  const devotionalV2=process.env.EXPO_PUBLIC_PROMISES_TODAY_V2==='true'&&(
    method==='GET'&&data===undefined&&/^\/api\/today\?scope=votes(?:&after=[a-f0-9-]{36})?$/i.test(path)||
    path==='/api/today'&&method==='POST'&&['voteUp','voteDown','clearVote'].includes(data?.action));
  const devotional=devotionalV2||path==='/api/today'&&(method==='GET'&&data===undefined||method==='POST'&&['save','unsave','follow','unfollow'].includes(data?.action));
  const faithPublic=method==='GET'&&path==='/api/faith?scope=public'&&data===undefined;
  const faith=path==='/api/faith'&&(method==='GET'&&data===undefined||method==='POST'&&['save','unsave','follow','unfollow'].includes(data?.action));
  const anonymous = faithPublic || devotionalPublic || media || room || (live && ['share','join','depart','report','quality'].includes(data?.action));
  const notifications = (method==='GET'&&data===undefined&&/^\/api\/notifications(?:\?(?:board=1(?:&before=[a-f0-9]{64})?|before=[a-f0-9]{64}))?$/.test(path))||
    ((path==='/api/notifications'||path==='/api/notifications?board=1')&&method==='POST'&&['read','unread','readAll'].includes(data?.action));
  const journey = journeyRequest(path, method, data);
  const ministry = path === '/api/ministry' && (method === 'GET' || method === 'POST');
  const staff = ((path==='/api/reviews'||path==='/api/reviews?scope=staff')&&method==='GET'&&data===undefined)
    || (path==='/api/reviews'&&method==='POST'&&['assign','start','outcome'].includes(data?.action))
    || (path==='/api/cockpit'&&method==='POST'&&
        ((data?.action==='staffQueue'&&['technical','safeguarding'].includes(data.scope))
        || ['claimIncident','resolveIncident','claimAlert','promptHandover'].includes(data?.action)));
  const prayerShares=path==='/api/prayerShares'&&(method==='GET'&&data===undefined||method==='POST'&&['share','revoke'].includes(data?.action));
  const spiritualState=path==='/api/spiritualState'&&(method==='DELETE'||method==='GET'&&data===undefined||method==='POST'&&typeof data?.expectedRevision==='string');
  const feedback=(method==='GET'&&data===undefined&&/^\/api\/feedback\?(?:export=1(?:&offset=\d{1,5})?|offset=\d{1,5}|attachment=[a-f0-9-]{36})$/.test(path))||path==='/api/feedback'&&(method==='GET'&&data===undefined||method==='POST'&&['submit','withdraw'].includes(data?.action));
  const prayerBoard=path==='/api/prayerBoard'&&(method==='GET'&&data===undefined||method==='POST'&&['board','submit','revise','withdraw','close','answered','undo','applyWarrior','withdrawWarrior','reply','reviseReply','finish','link','report','decisionLoad','decisionSave','decisionDelete','salvationFollowup','withdrawFollowup'].includes(data?.action));
  const operations = feedback || prayerBoard || spiritualState || prayerShares || ministry || staff || ['/api/operations','/api/partners'].includes(path) && (method === 'GET' || method === 'POST');
  const status = path === '/api/account' && method === 'POST' && ['pause','resume','deleteRequest','deleteConfirm'].includes(data?.action);
  const billing = path === '/api/billing' && method === 'GET' && data === undefined;
  if (!anonymous && !chapter && !licensedScripture && !status && !operations && !devotional && !faith && !journey && !billing && !notifications &&
      !(live && ['create','resume','end','roleInfo','approveGuest','removeGuest','rotatePass','cue','lock','unlock','rooms','delegate','revokeRole','acceptRole','removeListener','haltAudio','delegateEnd','openRelay','closeRelay','renewRelay'].includes(data?.action))) throw new Error('Unknown account endpoint.');
  if (signal?.aborted || operation?.aborted) throw changed();
  const headers = { Accept: 'application/json' };
  if(staff||ministry)headers['X-Promises-Staff-Mfa']='1';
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

const signedOut = {
  ...empty, userId: null, name: '', configured: false, ready: true, error: '',
  connected: !!base, production, base,
  api: (path, method, data, operation) => request(path, method, data, null, null, operation),
  signIn: disabled, signUp: disabled, signOut: disabled, refreshAccess: disabled,
};
// This subtree is keyed by the Clerk session. Signing out or switching accounts
// unmounts the previous journal, cancels its requests and discards its drafts.
function AccountSession({ children, session, user, signOut, setup, callback }) {
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();

  const clerk=useClerk();
  const {startGoogleAuthenticationFlow}=useSignInWithGoogle();
  const active=()=>!!owner.current&&!owner.current.signal.aborted&&!owner.current.session;
  const google=clerk?.client?
    googleFlow({clerk,store:authStore,active,
      native:startGoogleAuthenticationFlow}):null;
  const { startHostedAuth } = useHostedAuth();
  const [cloud, setCloud] = useState(null);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const owner = useRef(null);
  const cache=React.useMemo(()=>production&&session?.status==='active'?
    sessionCache(authStore,user?.id,session):null,[user?.id,session?.id]);
  const verified=async result=>{
    const account=loadedAccount(result);
    const old=cache&&await cache.restore().catch(()=>null);
    return {...account,cacheState:old,cacheIssued:Date.now()};
  };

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
        if(err.paused||err.authenticated&&err.status===401)void cache?.discard().catch(()=>{});
        if (err.paused) setCloud(pauseState(err));
        else if (err.authenticated && err.status===401) setCloud(expired);
      }
      throw err;
    });
  }, [cache]);

  useEffect(() => {
    if (!session || !base) return;
    let mounted = true;
    async function load(){
      if(cache){
        const network=await getNetworkStateAsync().catch(()=>null);
        if(!mounted)return;
        if(network?.isConnected===false||network?.isInternetReachable===false){
          const data=await cache.restore().catch(()=>null);
          if(!mounted)return;
          if(data?.enabled&&cache.allowed(data)){
            setCloud({...empty,sync:true,operations:true,entryRevisions:data.entryRevisions,adFree:data.included===true,proEnabled:data.proEnabled===true,
              profile:data.profile,history:data.history,cacheIssued:data.issued,cacheState:data,fromCache:true});
            return;
          }
          throw changed();
        }
      }
      const next=await verified(await api('/api/me'));
      if(mounted)setCloud(next);
    }
    load().catch(err => {
      if(!mounted)return;
      if(err.status===403)void cache?.discard().catch(()=>{});
      if(!(err.authenticated && err.status===401)) setCloud(err.paused ? pauseState(err) : { ...empty, unverified:true, error: err.status === 403
        ? 'Account access is restricted.' : 'Reconnect to verify your account.' });
    });
    return () => { mounted = false; };
  }, [api, session?.id,cache]);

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
        const result = await api(cloud?.fromCache || cloud?.paused || cloud?.expired || cloud?.unverified ? '/api/me' : '/api/me?access=1');
        if (current.signal.aborted) return false;
        const next = plan(result);
        if (base && typeof result?.adFree !== 'boolean') throw changed();
        if (cloud?.fromCache || cloud?.paused || cloud?.expired || cloud?.unverified) {
          const fresh=await verified(result);
          if(cloud?.fromCache&&fresh.operations&&!fresh.paused){
            fresh.resumeHome=await api('/api/operations');
          }
          if(current.signal.aborted)return false;
          setCloud(fresh);
        }
        else setCloud(old => old?.paused || old?.expired ? old : { ...old, proUntil:null, ...next });
        return next.access;
      } catch (err) {
        if (!current.signal.aborted && base && !err.paused && err.status===403) {
          if(cache){
            await cache.discard().catch(()=>{});
            setCloud({...empty,unverified:true,error:'Account access is restricted.'});
            return false;
          }
          setCloud(old => old?.paused || old?.expired ? old : { ...old, access:'unavailable', adFree:false });
        }
        return false;
      }
    })().finally(() => { refreshing.current = null; });
    return refreshing.current;
  }, [api,user,cloud?.paused,cloud?.expired,cloud?.unverified,cloud?.fromCache]);

  useEffect(() => {
    if (!session || (base && !cloud)) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refreshAccess();
    });
    const timer=setInterval(()=>{if(AppState.currentState==='active')void refreshAccess();},60000);
    return () => {clearInterval(timer);subscription.remove();};
  }, [refreshAccess, session?.id, !!cloud]);

  useEffect(()=>{
    if(!cache||!cloud?.fromCache)return;
    const untilExpired=()=>{
      if(cache.allowed(cloud.cacheState))return;
      setCloud({...empty,unverified:true,error:'Reconnect to verify your account.'});
    };
    const reconnect=state=>{
      if(state?.isConnected===true&&state.isInternetReachable!==false)void refreshAccess();
    };
    const listener=addNetworkStateListener(reconnect);
    const foreground=AppState.addEventListener('change',state=>{if(state==='active')untilExpired();});
    const timer=setInterval(untilExpired,15000);
    getNetworkStateAsync().then(reconnect).catch(()=>{});
    return ()=>{clearInterval(timer);listener.remove();foreground.remove();};
  },[cloud?.fromCache,cloud?.cacheState,cache,refreshAccess]);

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
        await cache?.discard().catch(()=>{});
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
      if(pause){await cache?.discard().catch(()=>{});setCloud({...paused,selfPaused:true});}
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
    ...signedOut, ...cloud, cache, configured: true, ready, api, refreshAccess, changePause,
    auth: session ? undefined : nativeAccess({signIn, signUp, startSSOFlow:google?.launch, setup, active,

      resumeSSO:google?()=>{
        const url=callback.current;
        callback.current=null;
        return url?google.resume(url):undefined;
      }:undefined}),
    receiveGoogle:google?(url)=>{callback.current=url;}:undefined,
    email: user?.primaryEmailAddress?.emailAddress || '',
    setupAge: session && setup.current?.sessionId === session.id ? setup.current.age : undefined,
    userId: user?.id || null, name: user?.firstName || user?.fullName || '', clerkFirstName: user?.firstName || '',
    error: error || cloud?.error || '',
    signIn: () => authenticate('sign-in'), signUp: () => authenticate('sign-up'),
    signOut: () => authenticate('sign-out'),
  };
  return <React.Fragment key={cloud?.paused ? 'paused' : cloud?.expired ? 'expired' : ready ? 'ready' : 'loading'}>{children(account)}</React.Fragment>;
}

function HostedAccounts({ children }) {
  const setup = useRef(null), callback=useRef(null);
  const { isLoaded, isSignedIn, userId, sessionId, signOut } = useAuth();
  const { session } = useSession();
  const { user } = useUser();
  useLayoutEffect(() => {
    if (isLoaded && setup.current && setup.current.sessionId !== sessionId) setup.current = null;
  }, [isLoaded, sessionId]);
  if (!isLoaded || (isSignedIn && (session?.id !== sessionId || user?.id !== userId))) {
    return children({ ...signedOut, configured: true, ready: false });
  }
  return (
    <AccountSession key={isSignedIn ? sessionId : 'signed-out'} session={isSignedIn ? session : null}
      user={isSignedIn ? user : null} signOut={signOut} setup={setup} callback={callback}>
      {children}
    </AccountSession>
  );
}

export function Accounts({ children }) {
  // Expo Go does not own the installed app's custom authentication scheme.
  if (!key || !base || isRunningInExpoGo() ||
      (process.env.EXPO_PUBLIC_BUILD_CHANNEL==='production' && !production)) {
    return children({...signedOut,configurationError:true});
  }
  return (
    <ClerkProvider publishableKey={key} tokenCache={tokenCache} __experimental_resourceCache={resourceCache}>
      <HostedAccounts>{children}</HostedAccounts>
    </ClerkProvider>
  );
}

export default Accounts;
