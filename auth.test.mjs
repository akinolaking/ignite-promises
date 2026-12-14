import test from 'node:test';
import assert from 'node:assert/strict';
import { initAccount, api, signIn, signUp, signOut, manageAccount } from './web/identity/index.mjs';

test('static or unconfigured sites stay in guest mode', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ clerkPublishableKey: null }));
  const states = [];
  await initAccount(state => states.push(state));
  assert.deepEqual(states, [{
    userId: null, configured: false, name: '', history: [], profile: {}, adFree: false, sync: false
  }]);
  assert.equal(signIn(), false);
  assert.equal(signUp(), false);
  assert.equal(manageAccount(), false);
  await assert.rejects(api('/api/me'), /Sign in/);
});

test('Clerk browser flow isolates sessions and ignores delayed results after a switch', async t => {
  const key = 'pk_test_' + btoa('example.clerk.accounts.dev$');
  const scripts = [], states = [], modals = [];
  let notify;
  const clerk = {
    async load(options) { assert.equal(options.ui.ClerkUI, 'UI'); },
    addListener(fn) { notify = fn; return () => { notify = undefined; }; },
    openSignIn() { modals.push('in'); },
    openSignUp() { modals.push('up'); },
    openUserProfile() { modals.push('profile'); },
    signOut({ sessionId }) { assert.equal(sessionId, this.session.id); return switchTo(null); }
  };
  function switchTo(id) {
    clerk.user = id ? { id, firstName: id } : null;
    clerk.session = id ? { id: 'session-' + id, getToken: async () => 'token-' + id } : null;
    return notify(clerk);
  }
  globalThis.window = { location: { origin: 'https://example.app' }, Clerk: clerk, __internal_ClerkUICtor: 'UI' };
  globalThis.document = {
    createElement: () => ({ setAttribute(k, v) { this[k] = v; } }),
    head: { appendChild(el) { scripts.push(el); el.onload(); } }
  };
  t.after(() => { delete globalThis.window; delete globalThis.document; });

  const stale = Promise.withResolvers();
  const started = Promise.withResolvers();
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === '/api/config') return Response.json({ clerkPublishableKey: key });
    requests.push({ url, options });
    if (options.headers.Authorization === 'Bearer token-A') {
      started.resolve();
      return stale.promise; // Simulate a provider ignoring cancellation.
    }
    if (options.method === 'DELETE') return Response.json({ error: 'hidden' }, { status: 500 });
    if (options.method === 'PUT') return Response.json(JSON.parse(options.body));
    return Response.json({ adFree: true, sync: true, profile: { name: 'B' }, history: [{ id: 'B' }] });
  });

  await initAccount(state => states.push(state));
  assert.equal(scripts[0].src, 'https://example.clerk.accounts.dev/npm/@clerk/ui@1/dist/ui.browser.js');
  assert.equal(scripts[1]['data-clerk-publishable-key'], key);
  assert.equal(states[0].configured, true);
  assert.ok(signIn() && signUp());
  const first = switchTo('A');
  await started.promise;
  await switchTo('B');
  assert.equal(requests[0].options.signal.aborted, true);
  stale.resolve(Response.json({ history: [{ id: 'A' }] }));
  await first;
  assert.ok(states.every(s => !s.history.some(h => h.id === 'A')));
  assert.equal(states.at(-1).userId, 'B');
  assert.equal(states.at(-1).adFree, true);
  assert.ok(manageAccount());
  assert.deepEqual(modals, ['in', 'up', 'profile']);
  const payload = { profile: { goal: 4 } };
  assert.deepEqual(await api('/api/me', 'PUT', payload), payload);
  assert.equal(requests.at(-1).options.headers.Authorization, 'Bearer token-B');
  assert.equal(requests.at(-1).url.href, 'https://example.app/api/me');
  await assert.rejects(api('https://other.example/api/me'), /Unknown/);
  await assert.rejects(api('/api/entries', 'DELETE'), /Could not sync/);
  await signOut();
  assert.deepEqual(states.at(-1).history, []);
  assert.equal(states.at(-1).adFree, false);
  assert.equal(states.at(-1).userId, null);
});

test('only protected previews use same-origin authentication for API requests', async () => {
  const { apiCredentials } = await import('./web/shared/request.mjs');
  assert.equal(apiCredentials('ignite-promises-123abc-akinolakings-projects.vercel.app'), 'same-origin');
  assert.equal(apiCredentials('ignite-promises.vercel.app'), 'omit');
  assert.equal(apiCredentials('ignite-promises-123abc-akinolakings-projects.vercel.app.example.com'), 'omit');
  assert.equal(apiCredentials('localhost'), 'omit');
});
