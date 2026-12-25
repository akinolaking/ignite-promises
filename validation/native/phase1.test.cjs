const assert = require('node:assert/strict');
const test = require('node:test');
const { act } = require('react-test-renderer');
const { mount } = require('./harness.cjs');

const version = '2026-12-14.2';

function memberProfile() {
  return Response.json({ proEnabled:true, access: 'free', sync: true, profile: {name:'Ada',age:32,gender:'undisclosed'}, history: [], journalLimit: 140 });
}

function notices(consent,workspaces=[]) {
  return Response.json({ version, consent, workspaces, resources: [], ministers: [], requests: [] });
}

test('notices recover from a load failure and require a confirmed save before opening the member app', async t => {
  let finishNotices;
  const initialNotices = new Promise(resolve => { finishNotices = resolve; });
  let reads = 0;
  let saves = 0;
  const app = await mount(t, { signedIn: true, respond: ({ url, method, body, headers }) => {
    assert.equal(headers.authorization, 'Bearer test-token');
    if (url === '/v1/me') return memberProfile();
    assert.equal(url, '/v1/operations');
    if (method === 'GET') return ++reads === 1 ? initialNotices : notices(null);
    assert.deepEqual(body, { action: 'consent', version, accepted: true, privacy: true, training: false });
    return ++saves === 1 ? Response.json({}, { status: 503 }) : Response.json({ version, training: false });
  } });

  assert.equal(app.root.findAllByType('ActivityIndicator').length, 1);
  assert.equal(app.root.findAllByProps({ accessibilityRole: 'tab' }).length, 0);
  await act(async () => finishNotices(Response.json({}, { status: 503 })));
  app.has('Your notices couldn’t load.');
  await app.tap('Try again');
  app.has('Before you begin');
  assert.ok(app.disabled('Continue'));
  await app.tap('I accept the terms');
  await app.tap('I’ve read');
  await app.tap('Continue');
  assert.equal(app.alerts.at(-1).title, 'Unable to save your choices.');
  assert.equal(app.root.findAllByProps({ accessibilityRole: 'tab' }).length, 0);
  assert.equal(app.disabled('Continue'), false);
  await app.tap('Continue');
  app.has('How are you feeling?');app.has('Open journey');
  assert.equal(saves, 2);
});

test('Host Studio handles pending, empty and denied list responses and can recover', async t => {
  let finishGatherings;
  let response = new Promise(resolve => { finishGatherings = resolve; });
  const app = await mount(t, { signedIn: true, platform: 'android', respond: ({ url, body, headers }) => {
    assert.equal(headers.authorization, 'Bearer test-token');
    if (url === '/v1/me') return memberProfile();
    if (url === '/v1/operations') return notices({ version });
    assert.equal(url, '/v1/live');
    assert.deepEqual(body, { action: 'rooms' });
    return response;
  } });

  await app.tap('you');await app.tap('Account settings');
  await app.tap('Host studio');
  app.has('Loading gatherings…');
  assert.ok(app.disabled('Loading gatherings…'));
  await act(async () => finishGatherings(Response.json({}, { status: 503 })));
  app.has('Couldn’t load your gatherings. Try again.');
  response = Response.json({ rooms: [] });
  await app.tap('Refresh gatherings');
  app.has('No recent gatherings.');
  response = Response.json({ rooms: [{ code: 'AB1234', title: 'Friday worship' }] });
  await app.tap('Refresh gatherings');
  app.has('Open Friday worship');
  response = Response.json({}, { status: 403 });
  await app.tap('Refresh gatherings');
  app.has('Couldn’t load your gatherings. Try again.');
  assert.doesNotMatch(app.screen(), /Friday worship/);
  response = Response.json({ rooms: [{ code: 'AB1234', title: 'Friday worship' }] });
  await app.tap('Refresh gatherings');
  app.has('Open Friday worship');
  assert.doesNotMatch(app.screen(), /Couldn’t load/);
  await app.back();
  app.has('Host studio');
});

test('a minister refreshes an uncertain acceptance instead of submitting the mutation twice', async t => {
  const id = '12345678-1234-4000-8000-123456789012';
  const message = 'Private request used only in this test.';
  let accepted = false;
  let mutations = 0;
  const app = await mount(t, { signedIn: true, platform: 'android', respond: ({ url, method, body, headers }) => {
    assert.equal(headers.authorization, 'Bearer test-token');
    if (url === '/v1/me') return memberProfile();
    if (url === '/v1/operations') return notices({ version },['ministry']);
    assert.equal(url, '/v1/ministry');
    if (method === 'GET') return Response.json({ cases: [{ id, status: accepted ? 'accepted' : 'open', message }] });
    assert.deepEqual(body, { action: 'accept', id });
    mutations++;
    accepted = true;
    return Response.json({}, { status: 503 });
  } });

  await app.tap('you');await app.tap('Account settings');
  await app.tap('Minister inbox');
  await app.tap('Request 12345678');
  assert.ok(!app.screen().includes(message));
  await app.tap('Accept request');
  app.has('Couldn’t confirm this change.');
  assert.ok(!app.screen().includes(message));
  assert.doesNotMatch(app.screen(), /Accept request/);
  await app.tap('Check for requests');
  await app.tap('Request 12345678');
  app.has(message);
  assert.equal(mutations, 1);
});

test('host controls disappear when authority is revoked and return after a successful refresh', async t => {
  const room = { code: 'AB1234', title: 'Friday worship', total: 0, counts: {}, ended: false };
  let allowed = true;
  const app = await mount(t, { signedIn: true, platform: 'android', respond: ({ url, body, headers }) => {
    assert.equal(headers.authorization, 'Bearer test-token');
    if (url === '/v1/me') return memberProfile();
    if (url === '/v1/operations') return notices({ version });
    assert.equal(url, '/v1/live');
    if (body.action === 'rooms') return Response.json({ rooms: [] });
    if (body.action === 'create') return Response.json(room);
    assert.equal(body.action, 'roleInfo');
    return allowed ? Response.json({ guests: [], listeners: [], pending: [], waiting: 0 }) :
      Response.json({}, { status: 403 });
  } });

  await app.tap('you');await app.tap('Account settings');
  await app.tap('Host studio');
  await app.tap('Host a session');
  await app.input(room.title);
  await app.tap('Start session');
  app.has('Share with everyone');
  allowed = false;
  await app.tap('Refresh guest list');
  app.has('Access changed.');
  assert.doesNotMatch(app.screen(), /Share with everyone|Invite a co-host/);
  allowed = true;
  await app.tap('Refresh guest list');
  app.has('Share with everyone');
  assert.doesNotMatch(app.screen(), /Access changed/);
});

test('billing errors can be retried without exposing a subscription or checkout action', async t => {
  let plan = Response.json({}, { status: 503 });
  const app = await mount(t, { signedIn: true, platform: 'android', respond: ({ url, method, headers }) => {
    assert.equal(headers.authorization, 'Bearer test-token');
    assert.equal(method, 'GET');
    if (url === '/v1/me') return memberProfile();
    if (url === '/v1/operations') return notices({ version });
    assert.equal(url, '/v1/billing/checkout');
    return plan;
  } });

  await app.tap('you');await app.tap('Account settings');
  await app.tap('Plan and billing');
  await app.tap('Plan details');
  app.has('Couldn’t verify your plan. Please try again.');
  assert.doesNotMatch(app.screen(), /Manage with Google Play/);
  plan = Response.json({ plan: 'free' });
  await app.tap('Check plan again');
  app.has('Free plan');
  assert.doesNotMatch(app.screen(), /Couldn’t verify|Manage with Google Play/);
  assert.deepEqual(app.links, []);
});

test('partner recovery hides stale sharing actions and preserves the option to stop sharing', async t => {
  let partner = Response.json({}, { status: 503 });
  const app = await mount(t, { signedIn: true, testingHost: true, respond: ({ url, method, headers }) => {
    assert.equal(headers.authorization, 'Bearer test-token');
    assert.equal(method, 'GET');
    if (url === '/v1/me') return memberProfile();
    if (url === '/v1/operations') return notices({ version });
    assert.equal(url, '/v1/partners');
    return partner;
  } });

  await app.tap('you');await app.tap('Account settings');
  await app.tap('Prayer partners');
  app.has('Couldn’t confirm your partnership.');
  partner = Response.json({ consentRequired: true, links: [{ id: 'partner', name: 'Synthetic partner', owner: true }] });
  await app.tap('Refresh partners');
  app.has('Review the current terms before sharing.');
  app.has('End partnership');
  assert.doesNotMatch(app.screen(), /I have an invitation|Create private link/);
  partner = Response.json({ links: [] });
  await app.tap('Refresh partners');
  app.has('I have an invitation');
  assert.doesNotMatch(app.screen(), /Synthetic partner|Review the current terms/);
});

test('first profile survives notice review and a lost readback, confirms consent once, then reaches device setup and the named dashboard',async t=>{
  const profile={name:'Ava',age:16,gender:'female'};
  const writes=[];
  let readCount=0;
  const app=await mount(t,{signedIn:true,respond:({url,method,body})=>{
    if(url==='/v1/operations'){
      if(method==='GET')return notices({version:'previous',training:true});
      assert.equal(method,'POST');
      assert.deepEqual(body,{action:'consent',version,accepted:true,privacy:true,training:true});
      writes.push('consent');
      return Response.json({version,training:true});
    }
    if(url==='/v1/me?access=1')return Response.json({access:'free',sync:true,history:[],profile:{},journalLimit:140});
    assert.equal(url,'/v1/me');
    if(method==='PUT'){
      assert.deepEqual(body,{profile});
      writes.push('profile');
      return Response.json({profile});
    }
    assert.equal(method,'GET');
    if(++readCount===2)return Response.json({},{status:503});
    return Response.json({access:'free',sync:true,profile:readCount===1?{}:profile,history:[],journalLimit:140});
  }});
  const field=label=>app.root.findByProps({accessibilityLabel:label});
  const edit=(label,value)=>act(async()=>field(label).props.onChangeText(value));
  app.has('What should we call you?');
  assert.ok(app.disabled('Finish setting up'));
  await edit('First name','Ava');
  await edit('Age','16');
  await app.tap('Female');
  await app.tap('Terms');
  assert.equal(app.root.findAllByType('Modal').length,1);
  await app.setAppState('inactive');
  assert.equal(app.root.findAllByType('Modal').length,0);
  await app.setAppState('active');
  await app.tap('Close notice');
  await app.tap('the Privacy Notice.');
  await app.tap('Close notice');
  assert.equal(field('First name').props.value,'Ava');
  assert.equal(field('Age').props.value,'16');
  assert.equal(field('Female').props.accessibilityState.checked,true);
  assert.deepEqual(writes,[]);
  assert.ok(app.disabled('Finish setting up'));
  await app.tap('I agree to the Terms and have read the Privacy Notice');
  await app.tap('Finish setting up');
  app.has('We couldn’t confirm your account details.');
  assert.equal(app.root.findAllByProps({accessibilityRole:'tab'}).length,0);
  assert.equal(field('First name').props.value,'Ava');
  await app.tap('Finish setting up');
  assert.deepEqual(writes,['consent','profile','profile']);
  app.has('Keep Promises private');
  await app.tap('Skip for now');
  app.has(', Ava');
  app.has('How are you feeling?');
  await app.tap('you');await app.tap('Edit profile');
  assert.equal(field('First name').props.value,'Ava');
  assert.equal(field('Age').props.value,'16');
  assert.equal(field('Female').props.accessibilityState.checked,true);
});
