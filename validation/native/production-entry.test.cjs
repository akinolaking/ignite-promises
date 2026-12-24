const test = require('node:test');
const assert = require('node:assert/strict');
const { act } = require('react-test-renderer');
const { mount } = require('./harness.cjs');
const { localDay } = require('../../mobile/historyCalendar.mjs');

const profile = { name: 'Ada', age: 27, gender: 'undisclosed' };
const account = { sync: true, adFree: false, access: 'free', journalLimit: 140, profile, history: [] };
const version = '2026-12-14.2';
const notices = { version, consent: { version, training: false }, ministers: [], requests: [] };
const me = 'GET /v1/me';
const operations = 'GET /v1/operations';
const put = 'PUT /v1/me';

// Hold real app requests at fetch. A page can only advance when its own
// response is released, so neither a timer nor a fast mock hides a race.
async function heldMember(t) {
  const waiting = [];
  const app = await mount(t, {
    signedIn: true, platform: 'android',
    respond(request) {
      assert.equal(request.headers.authorization, 'Bearer test-token');
      const response = Promise.withResolvers();
      waiting.push(response);
      return response.promise;
    },
  });
  t.after(async () => {
    for (const response of waiting) response.resolve(Response.json({}, { status: 503 }));
  });
  function calls(...expected) {
    assert.deepEqual(app.calls.map(call => call.method + ' ' + call.url), expected);
  }
  async function release(data, status = 200) {
    assert.equal(waiting.length, 1, 'Expected exactly one held request');
    await act(async () => { waiting.shift().resolve(Response.json(data, { status })); });
  }
  async function press(label) {
    const control = app.root.findAllByType('Pressable').find(node =>
      node.props.accessibilityLabel === label ||
      node.findAllByType('Text').some(text => text.children.join('') === label));
    assert.ok(control && !control.props.disabled, 'Expected an enabled ' + label);
    // The handler awaits a staged request. Flush state without awaiting the handler.
    await act(async () => { void control.props.onPress(); });
  }
  return { ...app, calls, requests: app.calls, release, press };
}

function noMemberScreen(app) {
  assert.equal(app.root.findAllByProps({ accessibilityRole: 'tab' }).length, 0);
  assert.doesNotMatch(app.screen(), /How are you feeling\?|Today so far|Open journey|UnverifiedName|PrivateNote/);
  assert.equal(app.root.findAllByProps({ accessibilityLabel: 'Edit profile' }).length, 0);
}

test('a returning member sees only the wordmark while the privacy notice check is pending', async t => {
  const app = await heldMember(t);
  await app.release(account);
  app.calls(me, operations);
  noMemberScreen(app);
  assert.equal(app.screen().trim(), 'Promises');
  assert.equal(app.root.findAllByType('Pressable').length, 0);
  await app.release({}, 503);
  app.has('Try again');
  app.has('Sign out');
  app.has('Stop partner sharing');
  app.has('Delete account');
  await app.press('Try again');
  assert.equal(app.root.findAllByType('Pressable').length, 0);
  await app.release(notices);
  app.has('How are you feeling?');
  app.calls(me, operations, operations);
});

const rejectedAccount = {
  ...account, sync: false, adFree: true, profile: { ...profile, name: 'UnverifiedName' },
  history: [{ day: localDay(), moodId: 'worried', reflection: 'PrivateNote' }],
};

for (const [cause, status, message] of [
  ['restricted access', 403, 'Account access is restricted.'],
  ['service failure', 503, 'Reconnect to verify your account.'],
  ['sync disabled', 200, 'Reconnect to verify your account.'],
]) {
  test('member entry after ' + cause + ' retries the full account before requesting notices', async t => {
    const app = await heldMember(t);
    app.calls(me);
    noMemberScreen(app);
    await app.release(rejectedAccount, status);
    app.has('We couldn’t verify this account');
    app.has(message);
    assert.doesNotMatch(app.screen(),/guest|Continue offline/i);
    app.has('Sign out');
    await app.back();
    noMemberScreen(app);
    app.calls(me);
    await app.press('Try again');
    noMemberScreen(app);
    app.calls(me, me);
    await app.release(account);
    app.calls(me, me, operations);
    noMemberScreen(app);
    await app.release(notices);
    app.has('How are you feeling?');
    app.has('Ada');
    assert.doesNotMatch(app.screen(), /UnverifiedName|PrivateNote|couldn’t verify/);
    app.calls(me, me, operations);
  });
}

test('a failed lookup stays closed across network recovery, foregrounding and Live invitations', async t => {
  const app = await heldMember(t);
  await app.release(rejectedAccount, 503);
  noMemberScreen(app);
  await app.setOnline(false);
  await app.setOnline(true);
  await app.setAppState('background');
  await app.setAppState('active');
  await app.link('ignitepromises://live/AB1234');
  app.has('We couldn’t verify this account');
  noMemberScreen(app);
  assert.doesNotMatch(app.screen(), /guest|Continue offline|Join session|AB1234/i);
  app.calls(me, me);
  await app.release(rejectedAccount, 503);
  noMemberScreen(app);
  app.calls(me, me);
  assert.deepEqual(app.authLaunches, []);
  assert.deepEqual(app.links, []);
});

test('a late retry cannot restore a signed-out account or reveal its history', async t => {
  const app = await heldMember(t);
  await app.release(rejectedAccount, 503);
  await app.press('Try again');
  await app.press('Try again');
  app.calls(me, me);
  noMemberScreen(app);
  await app.changeIdentity(null);
  app.has('Welcome back');
  await app.release({ ...rejectedAccount, sync: true });
  app.has('Welcome back');
  noMemberScreen(app);
  assert.doesNotMatch(app.screen(), /guest|Continue offline|Felt worried/i);
  app.calls(me, me);
});

for (const stale of [false, true]) {
  test('Android Back stays in the Today avatar editor through PUT and ' +
    (stale ? 'stale' : 'verified') + ' readback', async t => {
    const app = await heldMember(t);
    await app.release(account);
    await app.release(notices);
    app.has('How are you feeling?');
    const field = () => app.root.findByProps({ accessibilityLabel: 'First name' }).props;
    await app.tap('Edit profile');
    assert.equal(field().value, profile.name);
    const changed = { ...profile, name: 'Jordan' };
    await act(async () => { field().onChangeText(changed.name); });
    await app.press('Save changes');
    async function checkPending() {
      assert.equal(app.disabled('Back'), true);
      assert.equal(app.disabled('Saving…'), true);
      await app.back();
      assert.equal(field().value, changed.name);
      assert.equal(field().editable, false);
      app.has('Saving…');
      assert.doesNotMatch(app.screen(), /My journey|How are you feeling\?/);
    }
    await checkPending();
    app.calls(me, operations, put);
    assert.deepEqual(app.requests.at(-1).body, { profile: changed });
    await app.release({ profile: changed });
    await checkPending();
    app.calls(me, operations, put, me);
    await app.release({ ...account, profile: stale ? profile : changed });
    if (stale) {
      app.has('We couldn’t verify your changes.');
      assert.equal(field().value, changed.name);
      assert.equal(field().editable, true);
      assert.equal(app.disabled('Save changes'), false);
    } else {
      app.has('My journey');
      app.has(changed.name);
      assert.equal(app.root.findAllByType('TextInput').length, 0);
    }
    await app.back();
    app.has('How are you feeling?');
    app.has(stale ? profile.name : changed.name);
    assert.ok(!app.screen().includes(stale ? changed.name : profile.name));
    app.calls(me, operations, put, me);
  });
}

test('invalid production configuration blocks all access and sends no requests',async t=>{
  const app=await mount(t,{signedIn:true,environment:{EXPO_PUBLIC_BUILD_CHANNEL:'production',
    EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake'}});
  app.has('Sign-in is unavailable');
  assert.doesNotMatch(app.screen(), /How are you feeling/);
  app.has('Update Promises to sign in.');
  await app.link('ignitepromises://live/AB1234');
  noMemberScreen(app);
  assert.doesNotMatch(app.screen(),/guest|Continue offline|Join session/i);
  assert.equal(app.calls.length,0);
});
