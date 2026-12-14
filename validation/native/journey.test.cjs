const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./harness.cjs');

function backend() {
  const room = {
    code: 'AB1234', title: 'Sunday gathering', total: 4, counts: { hope: 3 },
    ended: false, moodId: 'worried',
  };
  const state = { access: 'free', paused: false, fail: false };
  function respond({ url, headers, body }) {
    if (state.paused && headers.authorization) {
      return Response.json({ code: 'account_paused' }, { status: 403 });
    }
    if (url === '/api/me' || url === '/api/me?access=1') {
      assert.equal(headers.authorization, 'Bearer test-token');
      const access = { adFree: state.access === 'subscription', access: state.access };
      return Response.json(url === '/api/me' ? {
        ...access, profile: { name: 'Sarah' }, history: [], sync: true,
      } : access);
    }
    if (url.startsWith('/api/media?id=')) return Response.json({}, { status: 503 });
    assert.ok(url.startsWith('/api/live'));
    if (state.fail) return Response.json({}, { status: 503 });
    if (body?.action === 'end') room.ended = true;
    return Response.json(room);
  }
  return { state, respond };
}

test('guest check-ins rank words locally, accept manual choices and avoid loading speech', async t => {
  const { respond } = backend();
  const { tap, input, has, calls, speechLoads } = await mount(t, { respond });
  await tap('Describe how I feel');
  const draft = 'I am very worried';
  await input(draft);
  await tap('Find my feeling');
  has('Worried');
  has('Overwhelmed');
  has('Uncertain');
  has('Tired');
  has('None of these fit');
  await tap('Tired');
  assert.equal(calls.length, 0, 'Ranking should be local');
  await tap('Worried');
  await tap('See my Promise');
  has('Make a card');
  assert.match(calls[0].url, /^\/api\/media\?id=worried(-2)?$/);
  await tap('Back');
  await tap('Check in');
  await tap('Grateful');
  await tap('Continue');
  has('Make a card');
  assert.match(calls[1].url, /^\/api\/media\?id=grateful(-2)?$/);
  assert.equal(calls.length, 2);
  assert.ok(!JSON.stringify(calls).includes(draft));
  assert.ok(calls.every(r => !r.body && !r.headers.authorization));
  await tap('Back');
  await tap('Use voice');
  has('Voice isn’t available');
  await tap('Type instead');
  has('What’s on your mind?');
  assert.equal(speechLoads(), 0);
});

test('a guest can save a reflection, update preferences and delete local history', async t => {
  const { respond } = backend();
  const { tap, input, has, calls } = await mount(t, { respond });
  await tap('Check in');
  await tap('Worried');
  await tap('Continue');
  await tap('Write a reflection');
  await input('Local reflection');
  await tap('Keep for this session');
  has('Your days.');
  await tap('Worried');
  has('Read reflection');
  await tap('Back');
  await tap('you');
  await input('Naomi');
  await tap('Apply for this session');
  has('Naomi');
  await tap('you');
  await tap('Clear Journey');
  await tap('journey');
  has('Save a Promise to see it here.');
  assert.ok(calls.every(call => call.url.startsWith('/api/media?id=') && !call.body));
});

test('authenticated Journey saves and clearing use the active account and only confirmed fields', async t => {
  const { respond } = backend();
  const account = await mount(t, { signedIn: true, respond: req => {
    if (req.url === '/api/entries' || req.method === 'PUT') {
      assert.equal(req.headers.authorization, 'Bearer test-token');
      return Response.json(req.body || { deleted: true });
    }
    return respond(req);
  } });
  const { tap, input, has, calls } = account;
  await tap('Describe how I feel');
  await input('I am very worried about tomorrow');
  await tap('Find my feeling');
  await tap('Worried');
  await tap('See my Promise');
  await tap('Save to Journey');
  has('Your days.');
  assert.equal(calls.at(-1).url, '/api/entries');
  assert.equal(calls.at(-1).method, 'POST');
  assert.deepEqual(Object.keys(calls.at(-1).body).sort(), ['day','moodId','ref']);
  await tap('you');
  await input('Hannah');
  await tap('Save settings');
  has('Hannah');
  assert.equal(calls.at(-1).url, '/api/me');
  assert.equal(calls.at(-1).method, 'PUT');
  assert.equal(calls.at(-1).body.profile.name, 'Hannah');
  await tap('you');
  await tap('Clear Journey');
  assert.equal(calls.at(-1).url, '/api/entries');
  assert.equal(calls.at(-1).method, 'DELETE');
  await tap('journey');
  has('Save a Promise to see it here.');
});

test('guest can change or withdraw a theme after a personal check-in detour', async t => {
  const { respond } = backend();
  const { tap, input, has, calls } = await mount(t, { respond, platform: 'android' });
  await tap('Join a live session');
  await input('ab 1234');
  await tap('Join session');
  has('Sunday gathering');
  assert.equal(calls.at(-1).url, '/api/live?code=AB1234');
  assert.equal(calls.at(-1).body, undefined);
  await tap('Comfort');
  await tap('Share theme');
  const token = calls.at(-1).body.token;
  assert.equal(token.length, 36);
  const share = { action: 'share', code: 'AB1234', token };
  assert.deepEqual(calls.at(-1).body, { ...share, theme: 'comfort' });
  await tap('Guidance');
  await tap('Update theme');
  assert.deepEqual(calls.at(-1).body, { ...share, theme: 'guidance' });
  await tap('Check in on my own');
  await tap('Back');
  await tap('Return to Ignite Live');
  has('Shared');
  await tap('Withdraw my theme');
  assert.deepEqual(calls.at(-1).body, { ...share, theme: null });
  await tap('Leave session');
  assert.ok(calls.every(r => !r.headers.authorization));
});

test('refresh restores access, missing speech falls back to text, suspension clears the screen', async t => {
  const { respond, state } = backend();
  const { tap, has, calls, alerts, screen, setAppState, speechLoads } =
    await mount(t, { signedIn: true, respond });
  has('Sarah');
  await tap('Your account');
  has('Free plan');
  state.access = 'subscription';
  await tap('Refresh access');
  has('Active subscription');
  assert.equal(calls.at(-1).url, '/api/me?access=1');
  await tap('today');
  await tap('Use voice');
  await tap('Tap to speak');
  assert.equal(speechLoads(), 1);
  assert.match(alerts.at(-1).message, /type instead/);
  await tap('Type instead');
  has('What’s on your mind?');
  await tap('Use my voice');
  has('Tap to speak');
  state.access = 'free';
  await setAppState('background');
  await setAppState('active');
  has('Voice isn’t available');
  state.paused = true;
  await setAppState('background');
  await setAppState('active');
  has('Account access is paused');
  assert.ok(!screen().includes('Sarah'));
  state.paused = false;
  await tap('Refresh access');
  assert.equal(calls.at(-1).url, '/api/me');
  has('Sarah');
});

test('signed host retries use the same key and close the session with credentials', async t => {
  const { respond, state } = backend();
  const { tap, input, has, calls } = await mount(t, { signedIn: true, respond });
  await tap('Join a live session');
  await tap('Host a session');
  await input('Sunday gathering');
  state.fail = true;
  await tap('Start session');
  const requestId = calls.at(-1).body.requestId;
  assert.ok(requestId);
  has('Couldn’t reach Ignite Live');
  state.fail = false;
  await tap('Start session');
  assert.equal(calls.at(-1).body.requestId, requestId);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer test-token');
  has('End session');
  await tap('Back to Today');
  await tap('Return to Ignite Live');
  await tap('End session');
  assert.equal(calls.at(-1).body.action, 'end');
  assert.equal(calls.at(-1).headers.authorization, 'Bearer test-token');
  has('This session has ended');
  await tap('Done');
});

test('signed participant stays anonymous and must authenticate to resume hosting', async t => {
  const { respond } = backend();
  const { tap, input, has, calls } = await mount(t, { signedIn: true, respond });
  await tap('Join a live session');
  await input('ab1234');
  await tap('Join session');
  assert.equal(calls.at(-1).headers.authorization, undefined);
  await tap('Guidance');
  await tap('Share theme');
  assert.equal(calls.at(-1).headers.authorization, undefined);
  await tap('Leave session');
  await tap('Join a live session');
  await input('AB1234');
  await tap('Resume as host');
  has('End session');
  assert.equal(calls.at(-1).body.action, 'resume');
  assert.equal(calls.at(-1).headers.authorization, 'Bearer test-token');
  await tap('Back to Today');
});
