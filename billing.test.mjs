import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import {createApp} from './server/app.mjs';
const me=createApp({readProPolicy:async()=>true});
import { createIdentity } from './server/modules/identity/index.mjs';
import { api, initAccount, mountPlans, refreshAccess, signOut } from './web/identity/index.mjs';

function billing(t, enabled = true) {
  const old = process.env.CLERK_BILLING_ENABLED;
  process.env.CLERK_BILLING_ENABLED = String(enabled);
  t.after(() => {
    if (old === undefined) delete process.env.CLERK_BILLING_ENABLED;
    else process.env.CLERK_BILLING_ENABLED = old;
  });
}

function accountAccess(client, userId, withBilling) {
  const identity = createIdentity({
    billingEnabled: () => process.env.CLERK_BILLING_ENABLED === 'true',
    verify: async () => ({
      userId,
      user: await client.users.getUser(userId),
      subscription: () => client.billing.getUserBillingSubscription(userId),
      plans: offset => client.billing.getPlanList({ payerType: 'user', limit: 100, offset })
    })
  });
  return identity.authenticate({}, withBilling);
}

function clerkWith(user, subscription) {
  return {
    users: { getUser: async () => user },
    billing: { getUserBillingSubscription: async () => subscription }
  };
}

test('private suspension, lock, ban and deprovisioning override free and included access', async t => {
  billing(t);
  for (const restricted of [{ privateMetadata: { suspended: true } }, { banned: true }, { locked: true }, { deprovisioned: true }]) {
    const client = clerkWith({ ...restricted, publicMetadata: { adFree: true } });
    for (const includeAccess of [true, false]) {
      await assert.rejects(accountAccess(client, 'user_123', includeAccess), { status: 403, code: 'account_paused' });
    }
  }
});

test('billing defaults off and only trusted boolean grants included access', async t => {
  billing(t, false);
  const user = { unsafeMetadata: { adFree: true }, publicMetadata: { adFree: 'true' } };
  const client = clerkWith(user);
  const lookup = t.mock.method(client.billing, 'getUserBillingSubscription');
  const read = () => accountAccess(client, 'user_123', true);
  assert.deepEqual(await read(), { userId: 'user_123', adFree: false, access: 'free', billingEnabled: false });
  user.publicMetadata.adFree = true;
  assert.equal((await read()).access, 'included');
  process.env.CLERK_BILLING_ENABLED = 'true';
  assert.equal((await read()).adFree, true);
  assert.deepEqual(await accountAccess(client, 'user_123', false), { userId: 'user_123' });
  assert.equal(lookup.mock.callCount(), 0);
  user.publicMetadata.adFree = false;
  assert.equal((await read()).access, 'unavailable');
  client.billing.getUserBillingSubscription = async () => { throw new Error('private provider response'); };
  assert.deepEqual(await read(), { userId: 'user_123', adFree: false, access: 'unavailable', billingEnabled: true });
});

test('only current personal plans or features cover voice, including the remaining canceled period', async t => {
  billing(t);
  const now = Date.now();
  const plan = { slug: 'ad_free', forPayerType: 'user', isDefault: false };
  const item = { plan, status: 'active', periodStart: now - 1000, periodEnd: now + 60000 };
  async function read(overrides, status = 'active') {
    const client = clerkWith({}, { status, subscriptionItems: [{ ...item, ...overrides }] });
    return accountAccess(client, 'user_123', true);
  }
  assert.equal((await read({})).access, 'subscription');
  assert.equal((await read({ status: 'canceled' }, 'canceled')).adFree, true);
  assert.equal((await read({ plan: { ...plan, slug: 'other', features: [{ slug: 'voice_checkins' }] } })).adFree, true);
  for (const patch of [
    { status: 'past_due' }, { status: 'upcoming' }, { periodStart: now + 60000 }, { periodEnd: now },
    { status: 'canceled', periodEnd: null }, { endedAt: now }, { plan: null },
    { plan: { ...plan, forPayerType: 'org' } }, { plan: { ...plan, isDefault: true } },
    { plan: { ...plan, slug: 'ad_free_extra' } }
  ]) assert.equal((await read(patch)).adFree, false);
  assert.equal((await read({}, 'past_due')).adFree, false);
});

test('missing plans resolve only by current personal plan IDs across catalog pages', async t => {
  billing(t);
  const item = { status: 'active', periodStart: Date.now() - 1000, periodEnd: null, plan: null, planId: 'free' };
  const personal = { forPayerType: 'user', isDefault: false, slug: 'ad_free' };
  const plans = [
    { ...personal, id: 'other' },
    { ...personal, id: 'free', isDefault: true },
    { ...personal, id: 'org', forPayerType: 'org' },
    { ...personal, id: 'paid' }
  ];
  const subscription = { status: 'active', subscriptionItems: [item] };
  const client = clerkWith({}, subscription);
  const queries = [];
  client.billing.getPlanList = async params => {
    queries.push(params);
    return { data: plans.slice(params.offset, params.offset + 2), totalCount: plans.length };
  };
  const read = () => accountAccess(client, 'user_123', true);
  assert.equal((await read()).access, 'free');
  assert.deepEqual(queries, [{ payerType: 'user', limit: 100, offset: 0 }]);
  item.planId = 'paid';
  assert.equal((await read()).access, 'subscription');
  assert.equal(queries.at(-1).offset, 2);
  item.planId = 'org';
  assert.equal((await read()).adFree, false);
  item.planId = 'unknown';
  assert.equal((await read()).access, 'unavailable');
  client.billing.getPlanList = async () => { throw new Error('provider unavailable'); };
  assert.equal((await read()).access, 'unavailable');
  item.planId = null;
  assert.equal((await read()).access, 'unavailable');
  item.status = 'ended';
  assert.equal((await read()).access, 'free');
});

test('signed access refresh under Pro uses Clerk, then rejects the same session on suspension', async t => {
  billing(t);
  const origin = 'https://mypromises.xyz', domain = 'clerk.mypromises.xyz';
  for (const [key, value] of Object.entries({
    VERCEL_ENV: 'production', CLERK_PUBLISHABLE_KEY: 'pk_live_' + btoa(domain + '$'), CLERK_SECRET_KEY: 'sk_live_fixture',
    APP_ORIGIN: origin, DATABASE_URL: 'unused', CLERK_TELEMETRY_DISABLED: '1'
  })) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
  // Use an ephemeral test key and a local fixture for the Clerk session format.
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const now = Math.floor(Date.now() / 1000);
  function bearer(azp) {
    const input = [
      { alg: 'RS256', typ: 'JWT', kid: 'test', cat: 'cl_B7d4PD111AAA' },
      { sub: 'user_123', sid: 'sess_123', azp, iss: 'https://' + domain, iat: now, nbf: now, exp: now + 60 }
    ].map(part => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.');
    return 'Bearer ' + input + '.' + sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url');
  }
  const authorization = bearer(origin);
  async function request(headers = { authorization, origin }) {
    const output = {};
    await me({ url: '/api/me?access=1', method: 'GET', headers }, {
      setHeader() {},
      status(status) { output.status = status; return this; },
      json(body) { output.body = body; }
    });
    return output;
  }
  let suspended = false, embedded = true;
  const plan = {
    id: 'plan_test', object: 'commerce_plan', is_default: false, slug: 'other',
    for_payer_type: 'user', features: [{ slug: 'voice_checkins' }]
  };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname } = new URL(url);
    requests.push(pathname);
    if (pathname === '/v1/jwks') return Response.json({
      keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256', use: 'sig' }]
    });
    if (pathname === '/v1/users/user_123') return Response.json({
      object: 'user', id: 'user_123', private_metadata: { suspended }
    });
    if (pathname === '/v1/billing/plans') {
      assert.equal(new URL(url).searchParams.get('payer_type'), 'user');
      return Response.json({ data: [plan], total_count: 1 });
    }
    return Response.json({
      object: 'commerce_subscription', status: 'active',
      subscription_items: [{
        object: 'commerce_subscription_item', status: 'active',
        period_start: Date.now() - 1000, period_end: Date.now() + 60000,
        plan_id: plan.id, plan: embedded ? plan : null
      }]
    });
  });
  assert.deepEqual(await request(), { status: 200, body: { adFree: true, billingEnabled: true, access: 'subscription', proEnabled:true } });
  // Even with no Origin header, the signed party cannot refer to another site.
  const other = bearer('https://other.example');
  assert.equal((await request({ authorization: other })).status, 401);
  assert.equal((await request({ authorization: other, origin })).status, 401);
  embedded = false;
  assert.deepEqual(await request({ authorization: bearer() }), { status: 200, body: { adFree: true, billingEnabled: true, access: 'subscription', proEnabled:true } });
  suspended = true;
  assert.deepEqual(await request(), { status: 403, body: { code: 'account_paused', error: 'Account access is paused.' } });
  assert.deepEqual(requests, [
    '/v1/jwks', '/v1/users/user_123', '/v1/users/user_123/billing/subscription',
    '/v1/users/user_123', '/v1/users/user_123/billing/subscription', '/v1/billing/plans', '/v1/users/user_123'
  ]);
});

test('web pricing uses Clerk, refreshes server access and tears down on suspension', async t => {
  const states = [], events = [], table = {};
  let notify, access = 'free', paused = false;
  const clerk = {
    user: { id: 'A' }, session: { id: 'session-A', getToken: async () => 'token-A' },
    async load() {}, addListener(fn) { notify = fn; return () => {}; },
    mountPricingTable(element, props) { assert.equal(element, table); events.push(props.for); },
    unmountPricingTable(element) { assert.equal(element, table); events.push('unmount'); },
    async signOut() { this.user = this.session = null; await notify(this); }
  };
  globalThis.window = { location: { origin: 'https://example.app' }, Clerk: clerk };
  globalThis.document = { createElement: () => ({ setAttribute() {} }), head: { appendChild(el) { el.onload(); } } };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === '/api/config') return Response.json({ clerkPublishableKey: 'pk_test_' + btoa('example.clerk.accounts.dev$') });
    assert.equal(url.origin, 'https://example.app');
    assert.equal(options.headers.Authorization, 'Bearer token-A');
    if (paused) return Response.json({ code: 'account_paused', error: 'Account access is paused.' }, { status: 403 });
    if (url.pathname === '/api/live') return Response.json({ hosted: options.method === 'POST' });
    return Response.json({ sync: true, access, billingEnabled: true, adFree: access === 'subscription', history: [{ id: 'A' }] });
  });
  assert.throws(() => mountPlans(table), /unavailable/);
  await initAccount(state => states.push(state));
  assert.equal(states.at(-1).access, 'free');
  const cleanup = mountPlans(table);
  cleanup();
  cleanup();
  assert.deepEqual(events, ['user', 'unmount']);
  assert.equal((await api('/api/live', 'POST', {})).hosted, true);
  await assert.rejects(api('/api/live'), /Unknown/);
  await assert.rejects(api('https://example.com/api/live', 'POST'), /Unknown/);
  access = 'subscription';
  assert.deepEqual(await refreshAccess(), { adFree: true, access, billingEnabled: true });
  assert.throws(() => mountPlans(table), /unavailable/);
  access = 'free';
  await refreshAccess();
  mountPlans(table);
  paused = true;
  await assert.rejects(refreshAccess(), /paused/);
  assert.equal(states.at(-1).suspended, true);
  assert.deepEqual(states.at(-1).history, []);
  assert.deepEqual(events, ['user', 'unmount', 'user', 'unmount']);
  await signOut();
  assert.equal(states.at(-1).userId, null);
});
