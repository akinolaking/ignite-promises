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
    if (url === '/v1/me' || url === '/v1/me?access=1') {
      assert.equal(headers.authorization, 'Bearer test-token');
      const access = { proEnabled:true, adFree: state.access === 'subscription', access: state.access };
      return Response.json(url === '/v1/me' ? {
        ...access, profile: { name: 'Sarah' }, history: [], sync: true,
      } : access);
    }
    if (url.startsWith('/v1/media?id=')) return Response.json({}, { status: 503 });
    assert.ok(url.startsWith('/v1/live'));
    if (state.fail) return Response.json({}, { status: 503 });
    if (body?.action === 'end') room.ended = true;
    return Response.json(room);
  }
  return { state, respond };
}

async function manualFeeling({tap},label) {
  await tap('Choose feelings');
  await tap(label);
  await tap('Review my feelings');
}

test('member check-ins rank words locally, accept manual choices and avoid loading speech', async t => {
  const { respond } = backend();
  const { root, tap, input, has, calls, speechLoads } = await mount(t, { signedIn:true, respond });
  await tap('Check in');await tap('Type it out');
  const draft = 'I am very worried';
  await input(draft);
  await tap('Find my feeling');
  has('Worried');
  has('Does this feel right?');
  assert.equal(root.findAllByProps({accessibilityRole:'checkbox'}).length,1);
  has('None of these fit');
  assert.equal(calls.length, 1, 'Ranking should be local');
  await tap('Worried');
  await tap('See my Promise');
  assert.equal(typeof root.findByProps({accessibilityLabel:'Make a card'}).props.onPress,'function');
  has('Worried');
  assert.equal(calls.length,1,'Reading is selected locally');
  await tap('Back');
  await tap('Check in');
  await manualFeeling({tap},'Grateful');
  await tap('Open my Promise');
  assert.equal(typeof root.findByProps({accessibilityLabel:'Make a card'}).props.onPress,'function');
  has('Grateful');
  assert.equal(calls.length,1);
  assert.ok(!JSON.stringify(calls).includes(draft));
  assert.ok(calls.slice(1).every(r => !r.body && !r.headers.authorization));
  await tap('Back');has('Open my Promise');
  await tap('Back');
  await tap('Check in');await tap('Use voice');
  has('Voice check-ins are a Pro feature.');
  await tap('Type instead');
  has('What’s on your mind?');
  assert.equal(speechLoads(), 0);
});

test('a member can save a reflection, update preferences and delete their history', async t => {
  const { tap, input, has, calls } = await mount(t, { signedIn:true, respond:memberBackend() });
  await tap('Check in');
  await manualFeeling({tap},'Worried');
  await tap('Open my Promise');
  await tap('Write a reflection');
  await input('Local reflection');
  await tap('Save to Journey');
  has('History');
  await tap('Worried');
  has('Read reflection');
  await tap('Back');
  await tap('you');await tap('Account settings');await tap('Reading and display');
  await input('Naomi');
  await tap('Save settings');
  has('Naomi');
  await tap('you');await tap('Account settings');await tap('Reading and display');
  await tap('Clear Journey');
  await tap('Back');await tap('Done');await tap('journey');
  has('Choose a feeling to start your Journey.');
  assert.deepEqual(calls.filter(c=>c.method!=='GET').map(c=>c.method),['POST','PUT','DELETE']);
  assert.equal(calls.find(c=>c.method==='POST').body.reflection,'Local reflection');
});

test('authenticated Journey saves and clearing use the active account and only confirmed fields', async t => {
  const { respond } = backend();
  const account = await mount(t, { signedIn: true, respond: req => {
    if (req.url === '/v1/entries' || req.method === 'PUT') {
      assert.equal(req.headers.authorization, 'Bearer test-token');
      return Response.json(req.body || { deleted: true });
    }
    return respond(req);
  } });
  const { tap, input, has, calls } = account;
  await tap('Check in');await tap('Type it out');
  await input('I am very worried about tomorrow');
  await tap('Find my feeling');
  await tap('Worried');
  await tap('See my Promise');
  await tap('Save to Journey');
  has('History');
  assert.equal(calls.at(-1).url, '/v1/entries');
  assert.equal(calls.at(-1).method, 'POST');
  assert.deepEqual(Object.keys(calls.at(-1).body).sort(), ['day','moodId','ref']);
  await tap('you');await tap('Account settings');await tap('Reading and display');
  await input('Hannah');
  await tap('Save settings');
  has('Hannah');
  assert.equal(calls.at(-1).url, '/v1/me');
  assert.equal(calls.at(-1).method, 'PUT');
  assert.equal(calls.at(-1).body.profile.name, 'Hannah');
  await tap('you');await tap('Account settings');await tap('Reading and display');
  await tap('Clear Journey');
  assert.equal(calls.at(-1).url, '/v1/entries');
  assert.equal(calls.at(-1).method, 'DELETE');
  await tap('Back');await tap('Done');await tap('journey');
  has('Choose a feeling to start your Journey.');
});

test('a signed-in participant can change or withdraw a theme after a personal check-in detour', async t => {
  const { respond } = backend();
  const { tap, input, has, calls } = await mount(t, { signedIn:true, respond, platform: 'android' });
  await tap('Go live');
  await input('ab 1234');
  await tap('Join session');
  has('Sunday gathering');
  assert.equal(calls.at(-1).url, '/v1/live?code=AB1234');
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
  has('Sunday gathering');
  has('Shared');
  await tap('Withdraw my theme');
  assert.deepEqual(calls.at(-1).body, { ...share, theme: null });
  await tap('Leave session');
  assert.ok(calls.filter(r=>r.url.startsWith('/v1/live')).every(r => !r.headers.authorization));
});

test('refresh restores access, missing speech falls back to text, suspension clears the screen', async t => {
  const { respond, state } = backend();
  const { tap, has, calls, alerts, screen, setAppState, speechLoads } =
    await mount(t, { signedIn: true, respond });
  has('Sarah');
  await tap('You');await tap('Account settings');await tap('Plan and billing');
  has('Free plan');
  state.access = 'subscription';
  await tap('Refresh access');
  has('Active subscription');
  assert.equal(calls.at(-1).url, '/v1/me?access=1');
  await tap('Back');await tap('Done');await tap('today');
  await tap('Check in');await tap('Use voice');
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
  has('Voice check-ins are a Pro feature.');
  state.paused = true;
  await setAppState('background');
  await setAppState('active');
  has('Account access is paused');
  assert.ok(!screen().includes('Sarah'));
  state.paused = false;
  await tap('Refresh access');
  assert.equal(calls.at(-1).url, '/v1/me');
  has('Sarah');
});

test('signed host retries use the same key and close the session with credentials', async t => {
  const { respond, state } = backend();
  const { tap, input, has, calls } = await mount(t, { signedIn: true, respond });
  await tap('Go live');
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
  await tap('Go live');
  await input('ab1234');
  await tap('Join session');
  assert.equal(calls.at(-1).headers.authorization, undefined);
  await tap('Guidance');
  await tap('Share theme');
  assert.equal(calls.at(-1).headers.authorization, undefined);
  await tap('Leave session');
  await tap('Go live');
  await input('AB1234');
  await tap('Resume as host');
  has('End session');
  assert.equal(calls.at(-1).body.action, 'resume');
  assert.equal(calls.at(-1).headers.authorization, 'Bearer test-token');
  await tap('Back to Today');
});

test('first-use introductions support back and finish before opening the native sign-in prompt',async t=>{
  const app=await mount(t,{firstUse:true,configured:true,authSucceeds:true,respond:memberBackend()});
  app.has('Welcome to Promises.');
  await app.tap('Next');app.has('Track your feelings.');
  await app.tap('Back');app.has('Welcome to Promises.');
  await app.tap('Next');await app.tap('Next');app.has('God’s promises');
  await app.tap('Sign in');app.has('Welcome back');
  assert.equal(app.stored.get('promises.welcome.v1'),'done');
  await app.tap('Continue with Google');await app.changeIdentity('Ada');
  assert.doesNotMatch(app.screen(),/guest|Continue offline/i);app.has('Your personal promise');
  assert.equal(app.stored.get('promises.welcome.v1'),'done');
  assert.deepEqual(app.calls.map(c=>c.url),['/v1/me','/v1/operations']);
});

test('a live deep link waits for sign-in, requires a tap and sends only the room code',async t=>{
  const {respond}=backend();
  const app=await mount(t,{respond,firstUse:true,configured:true,authSucceeds:true,initialURL:'ignitepromises://live/AB1234'});
  app.has('Welcome back');assert.doesNotMatch(app.screen(),/guest|Join session|AB1234/i);
  await app.tap('Continue with Google');assert.equal(app.calls.length,0);
  await app.changeIdentity('Ada');app.has('Join session');
  assert.deepEqual(app.calls.map(c=>c.url),['/v1/me']);
  await app.tap('Join session');
  assert.equal(app.calls[1].url,'/v1/live?code=AB1234');
  assert.equal(app.calls[1].headers.authorization,undefined);
  app.has('Sunday gathering');
  await app.tap('Leave session');
  await app.link('ignitepromises://auth-callback?code=secret');
  app.has('How are you feeling?');app.has('Open journey');
  assert.equal(app.calls.length,2);
  await app.changeIdentity(null);app.has('Welcome back');
  await app.changeIdentity('Sam');app.has('How are you feeling?');
  assert.doesNotMatch(app.screen(),/AB1234|Join session/);
  await app.tap('Go live');assert.equal(app.field(),'');
  assert.equal(app.calls.filter(c=>c.url.startsWith('/v1/live')).length,1);
  assert.ok(!JSON.stringify([...app.stored]).includes('AB1234'));
});

test('cancelled sign-in leaves Live invitations behind the login gate, including on resume',async t=>{
  const app=await mount(t,{configured:true,authSucceeds:false,initialURL:'ignitepromises://live/AB1234',
    respond:()=>assert.fail('An unauthenticated invitation cannot start an API request')});
  await app.tap('Continue with Google');app.has('Sign-in wasn’t completed.');
  await app.setAppState('background');
  await app.link('ignitepromises://live/XY1234');
  await app.setAppState('active');
  app.has('Welcome back');assert.equal(app.authLaunches.length,1);
  assert.doesNotMatch(app.screen(),/guest|Join session|AB1234|XY1234|Today so far/i);
  assert.equal(app.root.findAllByProps({accessibilityRole:'tab'}).length,0);
  assert.deepEqual(app.calls,[]);
  assert.doesNotMatch(JSON.stringify([...app.stored]),/AB1234|XY1234/);
});

test('a free reflection counts graphemes, keeps excess edits and blocks oversized submission',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend()});
  await app.tap('Check in');await manualFeeling(app,'Tired');await app.tap('Open my Promise');
  await app.tap('Write a reflection');
  const line='🙏🏾'.repeat(140);
  await app.input(line);
  app.has('140 / 140');
  assert.equal(app.disabled('Save to Journey'),false);
  await app.input(line+'!');
  app.has('141 / 140');
  assert.equal(app.disabled('Save to Journey'),true);
  await app.input(line);await app.tap('Save to Journey');
  app.has('Your first check-in');await app.tap('History');app.has('Last 30 days');
  await app.tap('Tired');
  app.has('Read reflection');
});

function memberBackend({paid=false,accepted=true,history=[],nextBefore=null}={}) {
  const version='2026-12-14.2';
  let profile=accepted?{name:'Ella',age:32,gender:'undisclosed',translation:'KJV'}:{translation:'KJV'};
  const state={version,consent:accepted?{version,training:false}:null,requests:[],ministers:[{key:'pastoral',name:'Mary',ministry:'Grace'}]};
  const {respond}=backend();
  return req=>{
    const {url,headers,body,method}=req;
    const auth={adFree:paid,access:paid?'subscription':'free'};
    if(url==='/v1/me'||url.startsWith('/v1/me?')||url==='/v1/operations'||url==='/v1/entries') {
      assert.equal(headers.authorization,'Bearer test-token');
      if(url!=='/v1/operations')assert.ok(headers['x-time-zone']);
      if(url==='/v1/entries')return Response.json(method==='DELETE'?{deleted:true}:body);
      if(url==='/v1/me?access=1')return Response.json(auth);
      if(url==='/v1/me'&&method==='PUT'){profile={...profile,...body.profile};return Response.json(body);}
      if(url==='/v1/me')return Response.json({...auth,sync:true,profile,history,nextBefore,journalLimit:paid?2000:140});
      if(url==='/v1/operations') {
        if(method==='GET')return Response.json(state);
        if(body.action==='consent'){
          assert.equal(body.privacy,true);assert.equal(body.accepted,true);
          state.consent={version,training:body.training};return Response.json(state.consent);
        }
        const ticket={id:'test-receipt',kind:body.action,status:'open'};
        state.requests.push(ticket);return Response.json(ticket);
      }
      assert.fail('Unexpected member request '+url);
    }
    return respond(req);
  };
}

const agreement='I agree to the Terms and have read the Privacy Notice';
const fillEntry=(app,label,value)=>require('react-test-renderer').act(async()=>
  app.root.findByProps({accessibilityLabel:label}).props.onChangeText(value));

// This harness has no native credentials. A provider requiring an additional
// step is offered a separate, explicit hosted recovery action.
async function extraStep(app,signup=false) {
  if(signup)await fillEntry(app,'Your age','28');
  await fillEntry(app,'Email address','entry@example.org');
  await app.tap('Continue with email');app.has('One more step to verify your identity');
  assert.equal(app.authLaunches.length,0);
  await app.tap('Continue secure verification');
}

test('first sign-in gates access on current terms and data notices with separate opt-in',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend({accepted:false})});
  app.has('Your profile');assert.ok(app.disabled('Finish setting up'));
  await fillEntry(app,'Age','25');await app.tap(agreement);
  await app.tap('Finish setting up');
  assert.deepEqual(app.calls.find(c=>c.body?.action==='consent').body,
    {action:'consent',version:'2026-12-14.2',accepted:true,privacy:true,training:false});
  app.has('Use screen lock');await app.tap('Skip for now');
  app.has('How are you feeling?');app.has('Open journey');
  await app.tap('you');await app.tap('Account settings');await app.tap('Privacy and AI');
  await app.tap('Allow my separately');await app.tap('Save choices');
  assert.equal(app.calls.at(-1).body.training,true);
});

test('Pro persists Bible preference, offers prayer variants and saves a long reflection',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend({paid:true})});
  await app.tap('Check in');await manualFeeling(app,'Worried');await app.tap('Open my Promise');
  app.has('Guided prayer');
  const before=app.screen();
  await app.tap('Another prayer');
  assert.notEqual(app.screen(),before);
  await app.tap('More songs');
  assert.ok(app.screen().split('Promises · Instrumental').length>=5);assert.equal(app.links.length,0);
  await app.tap('NIV');
  assert.deepEqual(app.calls.at(-1).body,{profile:{translation:'NIV'}});
  await app.tap('Open NIV');
  assert.equal(app.links.at(-1),'https://www.bible.com/bible/111/PSA.46.1.NIV');
  app.has('World English Bible');
  await app.tap('Write a reflection');
  await app.input('A'.repeat(2001));assert.ok(app.disabled('Save to Journey'));
  await app.input('A'.repeat(2000));await app.tap('Save to Journey');
  assert.equal(app.calls.at(-1).body.reflection.length,2000);
  await app.tap('History');await app.tap('Recap');app.has('You checked in on 1 day');await app.tap('Done');
});

test('members can send a chosen prayer for review and direct a message to a chosen minister',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend()});
  await app.tap('Check in');await manualFeeling(app,'Grateful');await app.tap('Open my Promise');
  await app.tap('Report prayer');await app.tap('Doesn’t align');
  assert.ok(app.disabled('Send report'));
  await app.tap('Send this prayer');await app.tap('Send report');
  const report=app.calls.find(c=>c.body?.action==='report').body;
  assert.equal(report.reason,'alignment');
  assert.equal(report.consent,true);
  assert.equal(report.ref,'Psalm 107:1');
  assert.equal(report.model,'local');
  await app.tap('Give my life to Christ');await app.tap('I’m 18 or older');await app.tap('Mary');
  await app.input('Please pray with me');await app.tap('Review message');
  assert.ok(app.disabled('Send request'));
  await app.tap('Send this message');await app.tap('Send request');
  const care=app.calls.find(c=>c.body?.action==='care').body;
  assert.equal(care.minister,'pastoral');assert.equal(care.consent,true);
  assert.equal(care.message,'Please pray with me');
  assert.deepEqual(Object.keys(care).sort(),['action','adult','consent','message','minister','requestId']);
});

test('first visit waits for a deliberate action across backgrounding and foregrounding',async t=>{
  const {act}=require('react-test-renderer');
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const app=await mount(t,{configured:true,firstUse:true,respond:backend().respond,reduced:false});
  const tick=ms=>act(async()=>t.mock.timers.tick(ms));
  await tick(8000);app.has('Welcome to Promises.');
  await app.tap('Next');await app.setAppState('background');await tick(10000);
  await app.setAppState('active');await tick(30000);app.has('Track your feelings.');
  assert.equal(app.stored.has('promises.welcome.v1'),false);
  assert.equal(app.calls.length,0);
});
test('Ghost Mode and sharing require confirmation and only send the selected action',async t=>{
  const fallback=memberBackend({paid:true});
  const link={owner:true,pending:false,name:'Ava',ghost:false};
  const app=await mount(t,{signedIn:true,respond:req=>{
    if(req.url!=='/v1/partners')return fallback(req);
    assert.equal(req.headers.authorization,'Bearer test-token');
    if(req.method==='GET')return Response.json({links:[link]});
    link.ghost=req.body.action==='ghost';
    return Response.json({ghost:link.ghost});
  }});
  await app.tap('you');await app.tap('Account settings');await app.tap('Prayer partner and Ghost Mode');app.has('Ava');
  await app.tap('Turn on Ghost Mode');
  assert.equal(app.alerts.at(-1).title,'Take time away?');
  assert.ok(!app.calls.some(call=>call.body?.action==='ghost'));
  await app.tap('Back');await app.tap('Done');await app.tap('today');
  await app.tap('Check in');await manualFeeling(app,'Sad');await app.tap('Open my Promise');
  await app.tap('Share with my prayer partner');await app.tap('Share “Sad”');
  assert.equal(app.alerts.at(-1).title,'Share with Ava?');
  assert.ok(!app.calls.some(call=>call.body?.action==='share'));
});
test('Free view enforces rolling history and read-only access for long Pro reflections',async t=>{
  const date=new Date();
  const day=[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
  const history=[{day,moodId:'grateful',ref:'Psalm 107:1',reflection:'A'.repeat(300)},
    {day:'2000-01-01',moodId:'worried',ref:'Psalm 46:1',reflection:'Old note'}];
  const app=await mount(t,{signedIn:true,respond:memberBackend({history})});
  await app.tap('journey');assert.doesNotMatch(app.screen(),/2000-01-01|Old note/);
  await app.tap('Grateful');await app.tap('Read reflection');
  app.has('This longer reflection is preserved');
  assert.doesNotMatch(app.screen(),/Save to Journey/);
});

test('self suspension hides personal data until the service confirms resumption',async t=>{
  const fallback=memberBackend({paid:true});
  let paused=false;
  const app=await mount(t,{signedIn:true,respond:req=>{
    if(req.url==='/v1/account'){
      assert.equal(req.headers.authorization,'Bearer test-token');
      paused=req.body.action==='pause';
      return Response.json({paused});
    }
    if(paused)return Response.json({code:'self_paused'},{status:403});
    return fallback(req);
  }});
  await app.tap('you');await app.tap('Account settings');await app.tap('Pause my account');
  app.has('Account access is paused.');app.has('Resume account');
  assert.ok(!app.screen().includes('Ella'));
  await app.tap('Resume account');
  assert.equal(paused,false);
  app.has('How are you feeling?');app.has('Open journey');
});

test('mobile confirms mixed feelings and restores edited prayer and reader across a failed save and retry',async t=>{
  let offline=true;
  const member=memberBackend({paid:true});
  const app=await mount(t,{signedIn:true,respond:req=>{
    if(req.url==='/v1/entries'&&offline){offline=false;return Response.json({}, {status:503});}
    return member(req);
  }});
  const raw='I am worried about tomorrow. Do not transmit this check-in.';
  await app.tap('Check in');await app.tap('Type it out');await app.input(raw);await app.tap('Find my feeling');
  await app.tap('None of these fit');await app.input('Homesick');
  await app.tap('Tired');await app.tap('Worried');await app.tap('See my Promise');
  app.has('Homesick · Worried · Tired');
  await app.tap('Edit prayer');await app.input('Lord, help me today. Amen.');await app.tap('Use my words');
  await app.tap('Back');app.has('Homesick · Worried · Tired');await app.tap('See my Promise');
  app.has('Lord, help me today. Amen.');
  await app.tap('NIV');
  await app.tap('Save to Journey');
  app.has('Lord, help me today. Amen.');
  await app.tap('Save to Journey');
  const saved=app.calls.at(-1).body;
  assert.deepEqual(saved.context,{moodIds:['worried','tired'],translation:'NIV',ownFeeling:'Homesick',
    prayer:'Lord, help me today. Amen.',source:'Your own words'});
  assert.ok(!JSON.stringify(app.calls).includes('transmit'));
  await app.tap('History');await app.tap('Recap');app.has('You checked in on 1 day');await app.tap('Done');await app.tap('Homesick');
  app.has('Open NIV');app.has('Lord, help me today. Amen.');
  await app.tap('Edit prayer');await app.input('Lord, thank you. Amen.');await app.tap('Use my words');
  await app.tap('Save changes');
  assert.equal(app.calls.at(-1).body.context.prayer,'Lord, thank you. Amen.');
  await app.tap('today');await app.tap('Felt worried');app.has('Lord, thank you. Amen.');
});

test('native Pro reads bundled chapters and filters earlier years locally',async t=>{
  const history=[{day:'2025-01-20',moodId:'worried',ref:'Psalm 46:1',reflection:'Guidance'},
    {day:'2024-03-01',moodId:'grateful',ref:'Psalm 107:1',reflection:'Quiet garden'}];
  const member=memberBackend({paid:true,history});
  const app=await mount(t,{signedIn:true,respond:req=>{
    if(req.url==='/v1/media?id=worried&chapter=WEB'){
      assert.equal(req.headers.authorization,'Bearer test-token');
      return Response.json({title:'Psalm 46',ref:'Psalm 46:1',text:'1 Sample reading for this test',
        version:'WEB',attribution:'World English Bible'});
    }
    return member(req);
  }});
  await app.tap('journey');
  await app.tap('Search Journey');await app.tap('2025');app.has('1 entry');assert.ok(!app.screen().includes('Psalm 107:1'));
  app.has('Worried');await app.tap('Read entry');await app.tap('Read chapter · WEB');app.has('Therefore');assert.ok(!app.calls.some(r=>r.url.includes('chapter=WEB')));
  await app.tap('Close chapter');assert.ok(!app.screen().includes('Therefore'));
  await app.tap('Back');app.has('1 entry');await app.tap('Clear filters');
  const count=app.calls.length;
  await app.input('garden');app.has('1 entry');app.has('Psalm 107:1');assert.ok(!app.screen().includes('Psalm 46:1'));
  assert.equal(app.calls.length,count);
});

test('deletion from first-use notices requires a fresh ticket, exact confirmation and a final destructive tap',async t=>{
  const fallback=memberBackend({accepted:false});
  const challenge='a'.repeat(64);
  const app=await mount(t,{signedIn:true,respond:req=>{
    if(req.url!=='/v1/account')return fallback(req);
    assert.equal(req.headers.authorization,'Bearer test-token');
    if(req.body.action==='deleteRequest')return Response.json({challenge});
    assert.deepEqual(req.body,{action:'deleteConfirm',challenge,confirmation:'DELETE'});
    return Response.json({deleted:true});
  }});
  app.has('Your profile');await app.tap('Terms');
  await app.tap('Delete account');
  assert.ok(app.disabled('Delete permanently'));
  await fillEntry(app,'Type DELETE to confirm','delete');assert.ok(app.disabled('Delete permanently'));
  await app.tap('Keep account');
  assert.ok(!app.calls.some(c=>c.body?.action==='deleteConfirm'));
  await app.tap('Delete account');
  await fillEntry(app,'Type DELETE to confirm','DELETE');
  await app.tap('Delete permanently');
  assert.ok(app.alerts.some(a=>a.title==='Delete permanently?'));
  assert.equal(app.calls.filter(c=>c.body?.action==='deleteConfirm').length,1);
  assert.ok(!app.calls.some(c=>c.body?.action==='consent'));
});

test('reviewed resources and handover require a fresh message and new consent for a different minister',async t=>{
  const fallback=memberBackend();
  const version='2026-12-14.2';
  const state={version,consent:{version,training:false},resources:[{id:'guide',title:'Prayer guide',content:'Sample resource'}],
    requests:[{id:'first-case',kind:'care',status:'accepted',recipientKey:'first',minister:'Mary'}],
    ministers:[{key:'first',name:'Mary',ministry:'Grace'},{key:'new',name:'Simon',ministry:'Hope'}]};
  const app=await mount(t,{signedIn:true,respond:req=>{
    if(req.url!=='/v1/operations')return fallback(req);
    if(req.method==='GET')return Response.json(state);
    assert.equal(req.body.id,'first-case');assert.equal(req.body.action,'reroute');
    assert.equal(req.body.minister,'new');assert.equal(req.body.message,'A different message');
    assert.equal(req.body.consent,true);assert.ok(req.body.requestId);
    state.requests=[{id:'new-case',kind:'care',status:'open',recipientKey:'new',minister:'Simon'}];
    return Response.json({id:'new-case'});
  }});
  await app.tap('you');await app.tap('Account settings');await app.tap('Help and support');
  app.has('Sample resource');
  await app.tap('Choose another minister');
  assert.doesNotMatch(app.screen(),/Mary/);
  await app.tap('I’m 18 or older');await app.tap('Simon');await app.input('A new message');await app.tap('Review message');
  assert.ok(app.disabled('Withdraw and send new request'));
  await app.tap('Send this message');await app.tap('Edit message');await app.input('A different message');await app.tap('Review message');
  assert.ok(app.disabled('Withdraw and send new request'));
  await app.tap('Send this message');await app.tap('Withdraw and send new request');
  app.has('Simon');
  assert.equal(app.calls.filter(c=>c.body?.action==='reroute').length,1);
});


test('Back follows a nested check-in once, including the manual list and the original Journey tab',async t=>{
  const app=await mount(t,{signedIn:true,respond:backend().respond,platform:'android'});
  await app.tap('journey');await app.tap('See all feelings');await app.tap('Choose feelings');await app.tap('Use my own words');
  app.has('What’s on your mind?');await app.input('I feel worried');await app.tap('Find my feeling');
  await app.tap('None of these fit');await app.tap('Worried');await app.tap('See my Promise');
  await app.back();app.has('How are you feeling?');app.has('Name it in your words');
  await app.back();app.has('None of these fit');
  await app.back();assert.equal(app.field(),'I feel worried');
  await app.back();app.has('Open my Promise');
  await app.back();app.has('History');
  assert.equal(app.alerts.at(-1).title,'Discard this check-in?');
});

test('voice-to-text fallback returns to its entry screen and retains words if Back is declined',async t=>{
  const app=await mount(t,{signedIn:true,respond:backend().respond,confirm:false,platform:'android'});
  await app.tap('Check in');await app.tap('Use voice'); await app.tap('Type instead');
  await app.back();app.has('How are you feeling today?');await app.back();
  assert.deepEqual(app.root.findAllByProps({accessibilityRole:'tab'}).map(t=>[t.props.accessibilityLabel,t.props.accessibilityState.selected]),
    [['Today',true],['Bible',false],['Journey',false],['You',false]]);
  await app.tap('Check in');await app.tap('Use voice'); await app.tap('Type instead'); await app.input('I feel thankful');
  await app.tap('Back');app.has('How are you feeling today?');await app.back();
  assert.equal(app.alerts.at(-1).title,'Discard this check-in?');
  await app.chooseAlert('Keep editing');await app.tap('Type it out');assert.equal(app.field(),'I feel thankful');await app.back();await app.back();await app.chooseAlert('Discard');app.has('Good');
  await app.tap('Check in'); await app.tap('Use voice'); await app.tap('Type instead'); await app.back();
  app.has('How are you feeling today?');
  assert.equal(app.root.findAllByProps({accessibilityRole:'tab'}).length,0);
});

test('leaving a Live link restores the prior tab and Back after a check-in does not leave the room',async t=>{
  const app=await mount(t,{signedIn:true,respond:backend().respond,platform:'android'});
  await app.tap('journey');
  await app.link('ignitepromises://live/AB1234');
  await app.tap('Join session');
  await app.tap('Check in on my own');await manualFeeling(app,'Worried');await app.back();
  assert.equal(app.alerts.at(-1).title,'Discard this check-in?');
  app.has('Sunday gathering');
  await app.tap('Check in on my own');
  await app.tap('Choose feelings');assert.equal(app.disabled('Review my feelings'),true);
  await app.tap('Back');
  app.has('Sunday gathering');
  await app.tap('Leave session');
  app.has('History');
  const selected=app.root.findAllByProps({accessibilityRole:'tab'}).find(t=>t.props.accessibilityState.selected);
  assert.equal(selected.props.accessibilityLabel,'Journey');
});

test('saving a signed-in Live check-in returns to the same admitted room',async t=>{
  const member=memberBackend();
  const room={code:'AB1234',title:'Sunday gathering',admissionRequired:true,admitted:true,visitor:'sample-listener',total:0,counts:{}};
  const app=await mount(t,{signedIn:true,platform:'android',respond:req=>{
    if(req.url.startsWith('/v1/live'))return Response.json(room);
    return member(req);
  }});
  await app.tap('journey');await app.link('ignitepromises://live/AB1234');await app.tap('Join session');
  app.has('Sunday gathering');
  const join=app.calls.find(call=>call.body?.action==='join');
  assert.ok(join?.body.token);
  await app.tap('Check in on my own');await manualFeeling(app,'Worried');await app.tap('Open my Promise');
  await app.tap('Write a reflection');await app.input('A private reflection');
  await app.tap('Save to Journey');
  app.has('Sunday gathering');app.has('Saved to Journey.');
  assert.equal(app.calls.filter(call=>call.body?.action==='join').length,1);
  assert.doesNotMatch(JSON.stringify(app.calls.filter(call=>call.url.startsWith('/v1/live'))),/A private reflection/);
  await app.tap('Leave session');
  app.has('History');app.has('Worried');
  assert.equal(app.calls.find(call=>call.body?.action==='depart')?.body.token,join.body.token);
});

test('native sign-in opens a pending Live invitation only after required consent',async t=>{
  const app=await mount(t,{configured:true,authSucceeds:true,confirm:false,respond:memberBackend({accepted:false})});
  await app.link('ignitepromises://live/AB1234');
  app.has('Welcome back');assert.doesNotMatch(app.screen(),/Join session|AB1234/);
  await app.tap('Continue with Google');
  await app.changeIdentity('Ada');app.has('Your profile');
  await fillEntry(app,'Age','25');await app.tap(agreement);await app.tap('Finish setting up');await app.tap('Skip for now');
  app.has('Ignite Live');assert.equal(app.field(),'AB1234');
  assert.ok(!app.calls.some(call=>call.url.startsWith('/v1/live')),'Returning to a code should not join a room');
  await app.back();app.has('How are you feeling?');
});

test('manually entered Live codes remain private and clear on sign-out',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend()});
  await app.tap('Go live');await app.input('AB1234');
  app.has('Resume as host');assert.equal(app.field(),'AB1234');
  await app.changeIdentity(null);app.has('Welcome back');
  assert.doesNotMatch(app.screen(),/guest|AB1234|Join session/i);
  await app.changeIdentity('Sam');app.has('How are you feeling?');
  await app.tap('Go live');assert.equal(app.field(),'');
  assert.ok(!app.calls.some(c=>c.url.startsWith('/v1/live')));
  await app.back();app.has('How are you feeling?');app.has('Open journey');
});

test('Live invitations preserve declined drafts and clear only unsaved work when accepted',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend(),confirm:false,platform:'android'});
  await app.tap('Check in');await manualFeeling(app,'Worried');await app.tap('Open my Promise');
  await app.tap('Write a reflection');await app.input('This reflection was saved.');
  await app.tap('Save to Journey');
  await app.tap('you');await app.tap('Account settings');await app.tap('Reading and display');const savedName=app.field();await app.input('A draft settings name');
  const invite='ignitepromises://live/AB1234';
  await app.link(invite);
  assert.match(app.alerts.at(-1).message,/discards unsaved changes/);
  await app.chooseAlert('Stay here');assert.equal(app.field(),'A draft settings name');
  await app.link(invite);await app.chooseAlert('Open');await app.back();
  app.has('How are you feeling?');
  await app.tap('You');await app.tap('Account settings');await app.tap('Reading and display');
  assert.equal(app.field(),savedName);
  await app.back();await app.tap('Done');await app.tap('journey');await app.tap('Worried');await app.tap('Read reflection');
  assert.equal(app.field(),'This reflection was saved.');
  await app.input('A draft for this reading');await app.link(invite);
  assert.match(app.alerts.at(-1).message,/discards unsaved changes/);
  await app.chooseAlert('Stay here');assert.equal(app.field(),'A draft for this reading');
  await app.link(invite);await app.chooseAlert('Open');
  await app.tap('Join session');await app.tap('Check in on my own');
  await app.tap('Choose feelings');assert.equal(app.disabled('Review my feelings'),true);
  await app.tap('Use my own words');assert.equal(app.field(),'');
});

test('prayer sheet, settings and reflection keep drafts when dismissal is declined',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend(),confirm:false,platform:'android'});
  await app.tap('Check in');await manualFeeling(app,'Worried');await app.tap('Open my Promise');
  await app.tap('Edit prayer');await app.input('Lord, guide me. Amen.');
  await app.back();assert.equal(app.field(),'Lord, guide me. Amen.');
  assert.equal(app.alerts.at(-1).title,'Discard prayer edits?');
  await app.tap('Cancel');assert.equal(app.field(),'Lord, guide me. Amen.');
  await app.tap('Use my words');await app.tap('Another prayer');
  app.has('Lord, guide me. Amen.');
  await app.tap('Write a reflection');await app.input('Today I noticed');
  await app.back();assert.equal(app.field(),'Today I noticed');
  await app.tap('Save to Journey');app.has('Saved to Journey.');
  await app.tap('you');await app.tap('Account settings');await app.tap('Reading and display');await app.input('Saved draft');
  await app.tap('Offline files');await app.back();assert.equal(app.field(),'Saved draft');
  await app.back();assert.equal(app.field(),'Saved draft');
  assert.equal(app.alerts.at(-1).title,'Leave settings?');
});

test('large text uses manual onboarding, with no automatic advance or last-step Skip',async t=>{
  const {act}=require('react-test-renderer');
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  const app=await mount(t,{configured:true,authSucceeds:true,respond:memberBackend(),firstUse:true,reduced:false,width:320,height:640,fontScale:2});
  await act(async()=>t.mock.timers.tick(7000));app.has('Welcome to Promises.');
  await app.tap('Next');await app.tap('Next');app.has('God’s promises');
  assert.ok(!app.screen().includes('Skip'));
  await app.back();app.has('Track your feelings.');
  await app.tap('Skip');await app.tap('Continue with Google');await app.changeIdentity('Ada');await app.tap('Open my journey');
  app.has('Journey');
});

test('Back minimises hosting setup without losing its name and releases a guest waiting-room seat',async t=>{
  const service=backend();
  const room={code:'AB1234',admissionRequired:true,admitted:false,position:2,total:0,counts:{},title:'Gathering'};
  const app=await mount(t,{signedIn:true,respond:req=>req.url.startsWith('/v1/live')?Response.json(room):service.respond(req)});
  await app.tap('Go live');await app.tap('Host a session');await app.input('Evening prayer');
  await app.back();app.has('Join session');await app.tap('Host a session');assert.equal(app.field(),'Evening prayer');
  await app.back();await app.input('AB1234');await app.tap('Join session');
  app.has('in the queue');await app.back();app.has('How are you feeling?');app.has('Open journey');
  assert.equal(app.calls.at(-1).body.action,'depart');
});

test('a minister message stays editable on Back until the writer agrees to discard it',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend(),confirm:false});
  await app.tap('you');await app.tap('Account settings');await app.tap('Give my life to Christ');await app.tap('I’m 18 or older');await app.tap('Mary');
  await app.input('Please call me');await app.back();
  assert.equal(app.alerts.at(-1).title,'Discard this message?');assert.equal(app.field(),'Please call me');
  assert.equal(app.calls.filter(call=>call.body?.action==='care').length,0);
});

test('review Back returns to the same care draft and requires consent again on both platforms',async t=>{
  for(const platform of ['android','ios']){
    await t.test(platform,async platformTest=>{
      const app=await mount(platformTest,{signedIn:true,respond:memberBackend(),confirm:false,platform});
      await app.tap('you');await app.tap('Account settings');await app.tap('Give my life to Christ');await app.tap('I’m 18 or older');await app.tap('Mary');
      await app.input('Please pray with me');await app.tap('Review message');await app.tap('Send this message');
      assert.equal(app.disabled('Send request'),false);
      if(platform==='android')await app.back();else await app.tap('Back');
      assert.equal(app.alerts.length,0);
      assert.equal(app.field(),'Please pray with me');
      await app.tap('Review message');app.has('Mary');
      assert.equal(app.disabled('Send request'),true);
      assert.equal(app.calls.filter(call=>call.body?.action==='care').length,0);
    });
  }
});

test('Android sign-in and Today shortcuts stay reachable inside their own scroll area',async t=>{
  const app=await mount(t,{platform:'android',width:405,height:900,firstUse:true,configured:true,authSucceeds:true,...backend()});
  const {root,tap}=app;
  await tap('Sign in');
  const login=root.findByType('ScrollView');
  assert.equal(login.props.keyboardShouldPersistTaps,'handled');
  assert.ok(login.findByProps({accessibilityLabel:'Email address'}));
  await tap('Continue with Google');await app.changeIdentity('Ada');
  const scroll=root.findAllByType('ScrollView').find(s=>s.findAllByProps({accessibilityLabel:'Open my journey'}).length);
  assert.ok(scroll);
  for(const label of ['Read & pray','Music','Pray','Go live']){
    assert.ok(scroll.findAllByType('Pressable').some(p=>p.props.accessibilityLabel===label||
      p.findAllByType('Text').some(n=>n.props.children===label)),label);
  }
  await tap('Read & pray');app.has('Psalm 56:3');
  assert.deepEqual(app.calls.map(c=>c.url),['/v1/me']);
});

test('first visit offers native account choices and explicit verification without premature consent',async t=>{
  const app=await mount(t,{firstUse:true,configured:true,respond:backend().respond});
  await app.tap('Sign in');app.has('Welcome back');
  assert.doesNotMatch(app.screen(),/Facebook|Terms/);
  await extraStep(app);app.has('Sign-in wasn’t completed.');
  await app.tap('Create an account');app.has('You must be 16 or older');
  await fillEntry(app,'Your age','16');
  await app.tap('Continue with email');await app.tap('Continue secure verification');
  app.has('Sign-in wasn’t completed.');
  assert.deepEqual(app.authLaunches,[
    {mode:'sign-in',redirectUrl:'ignitepromises://auth-callback'},
    {mode:'sign-up',redirectUrl:'ignitepromises://auth-callback'},
  ]);
  await app.back();app.has('Welcome back');
  assert.equal(app.stored.get('promises.welcome.v1'),'done');
  assert.doesNotMatch(app.screen(),/guest|Continue offline|How are you feeling/i);
  assert.equal(app.root.findAllByProps({accessibilityRole:'tab'}).length,0);
  assert.equal(app.calls.length,0);
});

test('declining an overwrite keeps both the original saved day and the proposed replacement in reach',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend(),confirm:false});
  await app.tap('Check in');await manualFeeling(app,'Grateful');await app.tap('Open my Promise');
  await app.tap('Save to Journey');
  await app.tap('today');await app.tap('Check in');await manualFeeling(app,'Worried');await app.tap('Open my Promise');
  await app.tap('Replace today');app.has('Worried');
  assert.equal(app.alerts.at(-1).title,'Replace today’s saved Promise?');
  await app.back();app.has('Worried');
  assert.deepEqual(app.calls.filter(x=>x.method==='POST').map(x=>x.body.moodId),['grateful']);
});

test('member export and sign-out are explicit, raw check-in words stay private',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend(),confirm:false});
  await app.tap('Check in');await app.tap('Type it out');await app.input('I am sad. Hidden words');await app.tap('Find my feeling');
  await app.tap('Sad');await app.tap('See my Promise');
  await app.tap('Write a reflection');await app.input('My own note');await app.tap('Save to Journey');
  await app.tap('you');await app.tap('Account settings');await app.tap('Storage and offline use');
  const before=app.calls.length;
  await app.tap('Export Journey');assert.equal(app.alerts.at(-1).title,'Export all saved days?');
  await app.chooseAlert('Cancel');assert.equal(app.calls.length,before);assert.equal(app.shares.length,0);
  await app.back();await app.tap('Sign out');await app.chooseAlert('Stay signed in');
  await app.tap('Done');await app.tap('journey');await app.tap('Sad');await app.tap('Read reflection');
  assert.equal(app.field(),'My own note');
  assert.equal(app.calls.find(c=>c.method==='POST').body.reflection,'My own note');
  assert.ok(!JSON.stringify(app.calls).includes('Hidden words'));
  assert.ok(!JSON.stringify([...app.stored]).includes('Hidden words'));
});

test('reading display settings are device-only, resettable and distinct from personalisation',async t=>{
  const {act}=require('react-test-renderer');
  const app=await mount(t,{signedIn:true,respond:memberBackend()});
  await app.tap('you');await app.tap('Account settings');await app.tap('Reading and display');
  async function toggle(label,value){
    const input=app.root.findAllByType('Switch').find(item=>item.props.accessibilityLabel===label);
    await act(async()=>input.props.onValueChange(value));
  }
  for(const k of ['Larger reading text','Stronger contrast','Reduce motion','Personalise feeling suggestions'])await toggle(k,true);
  await app.tap('Save settings');app.has('How are you feeling?');app.has('Open journey');
  assert.equal(app.calls.at(-1).body.profile.personalise,true);
  assert.doesNotMatch(JSON.stringify(app.calls.at(-1).body), /large|contrast|still|training/);
  assert.deepEqual(JSON.parse(app.stored.get('promises.display.v1')),{large:true,contrast:true,still:true});
  await app.tap('you');await app.tap('Account settings');await app.tap('Reading and display');await app.tap('Reset reading options');await app.tap('Save settings');
  assert.deepEqual(JSON.parse(app.stored.get('promises.display.v1')),{large:false,contrast:false,still:false});
});

test('a conflicting device save preserves a member draft, rejects stale overwrite and offers recovery',async t=>{
  const member=memberBackend();
  const app=await mount(t,{signedIn:true,respond:async req=>{
    if(req.url==='/v1/me')return Response.json({...await member(req).json(),entryRevisions:true});
    if(req.url==='/v1/entries'){
      assert.equal(req.body.expectedRevision,'new');
      return Response.json({code:'entry_changed'},{status:409});
    }
    return member(req);
  }});
  await app.tap('Check in');await manualFeeling(app,'Worried');await app.tap('Open my Promise');
  await app.tap('Write a reflection');await app.input('I want to keep this');await app.tap('Save to Journey');
  assert.equal(app.field(),'I want to keep this');app.has('Another device changed this day');
  await app.tap('Refresh saved Journey');app.has('History');
});

test('a member can stop partner sharing without consenting again',async t=>{
  const fallback=memberBackend({accepted:false});
  const app=await mount(t,{signedIn:true,confirm:false,respond:req=>{
    if(req.url!=='/v1/partners')return fallback(req);
    assert.deepEqual(req.body,{action:'quiet'});
    return Response.json({quiet:true});
  }});
  await app.tap('Terms');await app.tap('Stop partner sharing');
  await app.chooseAlert('Cancel');
  assert.ok(!app.calls.some(c=>c.body?.action==='quiet'));
  await app.tap('Stop partner sharing');await app.chooseAlert('Stop sharing');
  app.has('Partner sharing stopped');
  assert.ok(!app.calls.some(c=>c.body?.action==='consent'));
});

test('a younger member can leave the care journey without opening a contact form',async t=>{
  const app=await mount(t,{signedIn:true,respond:memberBackend()});
  await app.tap('you');await app.tap('Account settings');await app.tap('Help and support');await app.tap('Ask for prayer');
  await app.tap('I’m younger or unsure');
  app.has('trusted adult');
  assert.doesNotMatch(app.screen(),/Mary|Send request|Message for your minister/);
  await app.tap('Done');
  assert.ok(!app.calls.some(c=>c.body?.action==='care'));
});

test('registration requires authentication before profile setup or any private writing',async t=>{
  const app=await mount(t,{configured:true,authSucceeds:true,confirm:false,respond:memberBackend({accepted:false})});
  app.has('Welcome back');
  assert.doesNotMatch(app.screen(),/guest|Continue offline|Check in/i);
  await app.tap('Create an account');
  assert.equal(app.root.findAllByProps({accessibilityRole:'checkbox'}).length,0);
  await extraStep(app,true);
  assert.deepEqual(app.authLaunches,[{mode:'sign-up',redirectUrl:'ignitepromises://auth-callback'}]);
  await app.changeIdentity('Ada');app.has('What should we call you?');
  assert.equal(app.calls.filter(x=>x.method==='POST').length,0);
  assert.equal(app.root.findByProps({accessibilityLabel:'First name'}).props.value,'Ada');
  await fillEntry(app,'Age','28');await app.tap(agreement);await app.tap('Finish setting up');
  await app.tap('Skip for now');
  assert.equal(app.calls.filter(c=>c.method==='PUT').length,1);
  assert.deepEqual(app.calls.find(c=>c.method==='PUT').body.profile,{name:'Ada',age:28,gender:'undisclosed'});
  app.has('How are you feeling?');await app.tap('journey');app.has('Choose a feeling to start your Journey.');
});

test('first visit registers through Clerk, previews both notices and reads back the new profile',async t=>{
  const app=await mount(t,{firstUse:true,configured:true,authSucceeds:true,respond:memberBackend({accepted:false})});
  await app.tap('Skip');await app.tap('Create an account');await extraStep(app,true);
  assert.equal(app.calls.length,0);
  assert.deepEqual(app.authLaunches,[{mode:'sign-up',redirectUrl:'ignitepromises://auth-callback'}]);
  await app.changeIdentity('Ada');app.has('Your profile');
  assert.equal(app.stored.get('promises.welcome.v1'),'done');
  const checked=()=>app.root.findByProps({accessibilityLabel:agreement}).props.accessibilityState.checked;
  assert.equal(checked(),false);
  await app.tap('the Privacy Notice.');app.has('Privacy and data use');await app.tap('Close notice');
  assert.equal(checked(),false);
  await app.tap('Terms');app.has('Terms and conditions');await app.tap('Close notice');
  assert.equal(checked(),false);
  await fillEntry(app,'First name','Jordan');await fillEntry(app,'Age','28');
  await app.tap('Prefer not to say');await app.tap(agreement);await app.tap(agreement);
  assert.ok(app.disabled('Finish setting up'));assert.equal(checked(),false);
  assert.equal(app.calls.filter(req=>req.method!=='GET').length,0);
  await app.tap(agreement);await app.tap('Finish setting up');
  assert.deepEqual(app.calls.find(c=>c.body?.action==='consent').body,
    {action:'consent',version:'2026-12-14.2',accepted:true,privacy:true,training:false});
  assert.deepEqual(app.calls.find(r=>r.method==='PUT').body.profile,{name:'Jordan',age:28,gender:'undisclosed'});
  assert.deepEqual(app.calls.slice(-2).map(r=>[r.url,r.method]),[['/v1/me','PUT'],['/v1/me','GET']]);
  await app.tap('Skip for now');app.has('Jordan');
});
