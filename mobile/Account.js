import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ClerkProvider, useAuth, useSession, useUser } from '@clerk/expo';
import { useHostedAuth } from '@clerk/expo/hosted-auth';
import { tokenCache } from '@clerk/expo/token-cache';

const key = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();
const base = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
const disabled = async () => false;
const empty = { profile: {}, history: [], sync: false, adFree: false };
const changed = () => new Error('Your account changed. Please try again.');

async function request(path, method = 'GET', data, session, signal) {
  // Only the explicitly configured deployment receives requests. Public lookups
  // never carry a token, even if someone has signed in on this device.
  if (!base || !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[a-z0-9_-]+)*$/i.test(base)) {
    throw new Error('Cloud services are not configured.');
  }
  const media = method === 'GET' && data === undefined && /^\/api\/media\?id=[a-z0-9-]+$/.test(path);
  if (!media && path !== '/api/me' && path !== '/api/entries') throw new Error('Unknown account endpoint.');
  if (signal?.aborted) throw changed();
  const headers = { Accept: 'application/json' };
  if (!media) {
    if (!session) throw new Error('Sign in to continue.');
    const token = await session.getToken();
    if (!token || signal.aborted) throw changed();
    headers.Authorization = 'Bearer ' + token;
    if (data !== undefined) headers['Content-Type'] = 'application/json';
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel);
  const timer = setTimeout(cancel, media ? 8000 : 15000);
  try {
    const response = await fetch(base + path, {
      method, headers, signal: controller.signal, credentials: 'omit', redirect: 'error',
      cache: 'no-store', body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error('Request failed.');
    const value = await response.json();
    if (signal?.aborted || controller.signal.aborted) throw changed();
    return value;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

const guest = {
  ...empty, userId: null, name: '', configured: false, ready: true, error: '',
  api: (path, method, data) => request(path, method, data),
  signIn: disabled, signUp: disabled, signOut: disabled,
};

// This subtree is keyed by the Clerk session. Signing out or switching accounts
// unmounts the previous journal, cancels its requests and discards its drafts.
function AccountSession({ children, session, user, signOut }) {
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

  const api = useCallback((path, method, data) => {
    const current = owner.current;
    if (!current || current.signal.aborted) return Promise.reject(changed());
    return request(path, method, data, current.session, current.signal);
  }, []);

  useEffect(() => {
    if (!session || !base) return;
    let mounted = true;
    api('/api/me').then(result => {
      if (!mounted) return;
      if (!result || typeof result.sync !== 'boolean') throw new Error('Invalid account response.');
      setCloud({
        sync: result.sync, adFree: result.adFree === true, profile: result.profile || {},
        history: Array.isArray(result.history) ? result.history : [],
      });
    }).catch(() => {
      if (mounted) setCloud({ ...empty, error: 'Could not load your account. Changes will stay in this session.' });
    });
    return () => { mounted = false; };
  }, [api, session?.id]);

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

  const ready = !session || !base || !!cloud;
  const account = {
    ...guest, ...cloud, configured: true, ready, api,
    userId: user?.id || null, name: user?.firstName || user?.fullName || '',
    adFree: base ? cloud?.adFree === true : user?.publicMetadata?.adFree === true,
    error: error || cloud?.error || '',
    signIn: () => authenticate('sign-in'), signUp: () => authenticate('sign-up'),
    signOut: () => authenticate('sign-out'),
  };
  return <React.Fragment key={ready ? 'ready' : 'loading'}>{children(account)}</React.Fragment>;
}

function HostedAccounts({ children }) {
  const { isLoaded, isSignedIn, userId, sessionId, signOut } = useAuth();
  const { session } = useSession();
  const { user } = useUser();
  if (!isLoaded || (isSignedIn && (session?.id !== sessionId || user?.id !== userId))) {
    return children({ ...guest, configured: true, ready: false });
  }
  return (
    <AccountSession key={isSignedIn ? sessionId : 'guest'} session={isSignedIn ? session : null}
      user={isSignedIn ? user : null} signOut={signOut}>
      {children}
    </AccountSession>
  );
}

export function Accounts({ children }) {
  if (!key) return children(guest);
  return (
    <ClerkProvider publishableKey={key} tokenCache={tokenCache}>
      <HostedAccounts>{children}</HostedAccounts>
    </ClerkProvider>
  );
}

export default Accounts;
