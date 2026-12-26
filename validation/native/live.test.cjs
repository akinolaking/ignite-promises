const test = require('node:test');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { PGlite } = require('@electric-sql/pglite');
const { act } = require('react-test-renderer');
const { liveHandler } = require('../../server/modules/live/index.mjs');
const { mount } = require('./harness.cjs');

// Both hosts and listeners enter through the same verified member gate. The
// room's participant token stays separate from the member's Clerk session.
const version='2026-12-14.2';
function memberRead(req,adFree=false) {
  if(!['/v1/me','/v1/me?access=1','/v1/operations'].includes(req.url))return;
  assert.equal(req.method,'GET');
  assert.equal(req.headers.authorization,'Bearer test-token');
  if(req.url==='/v1/operations')return Response.json({
    version,consent:{version,training:false},ministers:[],requests:[]
  });
  return Response.json({profile:{name:'Ada',age:27,gender:'undisclosed'},history:[],
    sync:true,adFree,access:adFree?'included':'free',journalLimit:adFree?2000:140});
}

function memberEntry(app){
  assert.deepEqual(app.calls.map(req=>req.url),['/v1/me','/v1/operations']);
  assert.ok(app.calls.every(req=>req.headers.authorization==='Bearer test-token'));
}

// Adapt Neon tagged templates to PostgreSQL parameters. Keep statements lazy so
// the server's transaction([...]) executes every operation on one transaction.
function postgres(db) {
  const sql = (chunks, ...values) => {
    const query = chunks.reduce((text, chunk, i) => text + (i ? '$' + i : '') + chunk, '');
    const run = async client => (await client.query(query, values)).rows;
    return { run, then: (resolve, reject) => run(db).then(resolve, reject) };
  };
  sql.transaction = operations => db.transaction(async tx => {
    const results = [];
    for (const op of operations) results.push(await op.run(tx));
    return results;
  });
  return sql;
}

function backend(db,{userId='host',adFree=false,env={},allowErrors=false}={}) {
  const sql = postgres(db);
  const handler = liveHandler({
    connect: async () => sql,
    env,
    authenticate: async req => {
      assert.equal(req.headers.authorization, 'Bearer test-token');
      return { userId,adFree };
    },
  });
  const shares = [];
  let room;
  async function respond(req) {
    const account=memberRead(req,adFree);
    if(account)return account;
    assert.ok(req.url.startsWith('/v1/live'));
    if (req.method === 'GET' || ['share','join','report','depart'].includes(req.body?.action)) {
      assert.equal(req.headers.authorization, undefined);
    }
    let status, result;
    await handler(req, {
      setHeader() {},
      status(code) { status = code; return this; },
      json(value) { result = value; },
    });
    if (status===410 && req.body?.action==='join') return Response.json(result,{status});
    if(status!==200&&allowErrors)return Response.json(result,{status});
    assert.equal(status, 200, JSON.stringify(result));
    if (req.body?.action === 'create') room = result;
    if (req.body?.action === 'share') shares.push(result);
    return Response.json(result);
  }
  return { respond, shares, room: () => room };
}

test('a host and three signed-in participants share, change, withdraw and end a Live session', { timeout: 45000 }, async t => {
  const db = new PGlite();
  try {
    await db.exec(readFileSync(path.resolve(__dirname, '../../db/live.sql'), 'utf8'));
    const { respond, room, shares } = backend(db);
    const host = await mount(t, { signedIn: true, respond });
    await host.tap('Go live');
    await host.tap('Host a session');
    await host.input('Morning service');
    await host.tap('Psalm 147');
    await host.tap('Start session');
    host.has('End session');
    host.has('Psalm 147:3');
    host.has('Morning service');
    host.has('0 responses');
    assert.equal(room().moodId, 'sad');

    const listeners = [];
    for (let i = 0; i < 3; i++) {
      const listener = await mount(t, { signedIn:true, respond, platform: i % 2 ? 'ios' : 'android' });
      memberEntry(listener);
      listeners.push(listener);
      await listener.tap('Go live');
      await listener.input(room().code.toLowerCase());
      await listener.tap('Join session');
      listener.has('Morning service');
      listener.has('Psalm 147:3');
      await listener.tap('Hope');
      await listener.tap('Share theme');
      listener.has('Shared');
      assert.equal(shares.at(-1).total, i + 1);
      assert.deepEqual(shares.at(-1).counts, i < 2 ? {} : { hope: 3 });
    }

    const listener = listeners.at(-1);
    await listener.tap('Comfort');
    await listener.tap('Update theme');
    listener.has('3 responses');
    assert.deepEqual(shares.at(-1).counts, {});
    await listener.tap('Withdraw my theme');
    listener.has('2 responses');
    const rowCount = async () => (await db.query('SELECT count(*)::int AS n FROM promises_live_themes')).rows[0].n;
    assert.equal(await rowCount(), 2);

    await host.tap('End session');
    host.has('This session has ended');
    assert.equal(await rowCount(), 0);
    // Leave the real nine-second refresh timer running to exercise the
    // listener polling path independently of the host's POST response.
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline && listeners.some(g => !g.screen().includes('This session has ended'))) {
      await act(async () => wait(200));
    }
    for (const g of listeners) g.has('This session has ended');
  } finally {
    await db.close();
  }
});

test('a signed-in listener starts the approved player explicitly, then releases it and their seat',async t=>{
  const room={code:'AB1234',title:'Outdoor worship',counts:{},total:0,ended:false,admissionRequired:true};
  const playback='https://media.mypromises.xyz/v1/AB1234/'+randomUUID()+'.mp3?ticket=sample';
  const listener=await mount(t,{signedIn:true,respond:async req=>{
    const account=memberRead(req);if(account)return account;
    assert.equal(req.headers.authorization,undefined);
    if(req.method==='GET')return Response.json(room);
    if(req.body.action==='depart')return Response.json({code:room.code,ok:true});
    if(req.body.action==='quality'){assert.deepEqual(Object.keys(req.body.metrics).sort(),['delay','heard','loss','reconnects','stalled','stalls']);return Response.json({code:room.code,ok:true});}
    assert.equal(req.body.action,'join');
    return Response.json({...room,admitted:true,playback});
  }});
  memberEntry(listener);
  await listener.tap('Go live');
  await listener.input(room.code);
  await listener.tap('Join session');
  assert.deepEqual(listener.liveAudio,[]);
  await listener.tap('Listen to worship audio');
  listener.has('Listening to worship audio');
  assert.deepEqual(listener.liveAudio,[{play:playback}]);
  await listener.tap('Leave session');
  assert.deepEqual(listener.liveAudio,[{play:playback},{release:playback}]);
  assert.equal(listener.calls.at(-1).body.action,'depart');
});

test('protected native gatherings keep the pass separate, display a QR and require a host decision',async t=>{
  const room={code:'AB1234',admissionRequired:true,restricted:true,total:0,counts:{},title:'Worship together',passUntil:new Date(Date.now()+600000).toISOString()};
  let pass,admitted=false;
  const visitor=randomUUID();
  const respond=async req=>{
    const account=memberRead(req);if(account)return account;
    if(req.method==='GET')return Response.json(room);
    const {action}=req.body;
    if(action==='create'){pass=req.body.pass;return Response.json(room);}
    if(action==='join'){
      assert.equal(req.headers.authorization,undefined);
      return Response.json({...room,...(admitted?{admitted,visitor}:req.body.pass===pass?{pendingApproval:true,visitor}:{needsPass:true})});
    }
    if(action==='roleInfo')return Response.json({pending:[visitor],waiting:1});
    if(action==='approveGuest'){admitted=req.body.listener===visitor;return Response.json({pending:[],waiting:0});}
    return Response.json({ok:true});
  };
  const host=await mount(t,{signedIn:true,respond,testingHost:true});
  await host.tap('Go live');await host.tap('Host a session');
  await host.input(room.title);await host.tap('Require pass');await host.tap('Start session');
  assert.match(pass,/^[a-f0-9]{12}$/);
  await host.tap('Show QR code');
  host.has('Hide QR code');
  assert.ok(!host.screen().includes(pass));
  const listener=await mount(t,{signedIn:true,respond});
  memberEntry(listener);
  await listener.tap('Go live');await listener.input(room.code);await listener.tap('Join session');
  listener.has('Private gathering');await listener.input(pass);await listener.tap('Request entry');
  listener.has('Waiting for the host');
  await host.tap('Manage gathering');await host.tap('Admit guest '+visitor.slice(0,6));
  assert.ok(admitted);
  await listener.setAppState('background');await listener.setAppState('active');
  listener.has('Choose a theme');
});

test('native Host studio manages an encoder and an admitted co-host without opening Console in a browser', {timeout:45000}, async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  for(const name of ['schema','live','production','live-audio']){
    await db.exec(readFileSync(path.resolve(__dirname,'../../db',name+'.sql'),'utf8'));
  }
  const env={LIVE_RELAY_KEY:'a'.repeat(64)};
  const hostAPI=backend(db,{adFree:true,env,allowErrors:true});
  const cohostAPI=backend(db,{userId:'helper',env,allowErrors:true});
  let releaseEncoder;
  const respondAsHost=req=>req.body?.action==='openRelay'?new Promise(resolve=>{
    releaseEncoder=()=>resolve(hostAPI.respond(req));
  }):hostAPI.respond(req);
  const host=await mount(t,{signedIn:true,respond:respondAsHost});
  const helper=await mount(t,{signedIn:true,platform:'android',respond:cohostAPI.respond});
  await host.tap('You');
  await host.tap('Account settings');await host.tap('Host studio');
  host.has('Your gatherings');
  await host.tap('Host a session');
  await host.input('Grace in the city');
  await host.tap('Start session');
  host.has('Manage gathering');
  const code=hostAPI.room().code;
  await host.tap('I have permission to broadcast this audio');
  const prepare=host.root.findAllByType('Pressable').find(node=>node.findAllByType('Text').some(label=>label.children.join('')==='Prepare external encoder'));
  let command;
  await act(async()=>{command=prepare.props.onPress();});
  await host.back();
  host.has('Manage gathering');
  await act(async()=>{releaseEncoder();await command;});
  host.has('Encoder ready');
  host.has('Stop external broadcast');
  assert.doesNotMatch(host.screen(), /-\.\d+\.[\w-]{43}/);
  await host.tap('Show encoder password');
  assert.match(host.screen(), /-\.\d+\.[\w-]{43}/);
  await host.setAppState('background');
  assert.doesNotMatch(host.screen(), /-\.\d+\.[\w-]{43}/);
  await host.setAppState('active');

  await helper.tap('Go live');
  await helper.input(code);
  await helper.tap('Join session');
  const joined=helper.calls.find(call=>call.body?.action==='join');
  assert.equal(joined.headers.authorization,undefined);
  await host.tap('Refresh guest list');
  const attendee=host.root.findAllByType('Pressable').find(node=>node.props.accessibilityRole==='checkbox'&&
    node.findAllByType('Text').some(label=>label.children.join('').startsWith('Guest ')));
  assert.ok(attendee,'Admitted listener can be selected as co-host');
  await act(async()=>attendee.props.onPress());
  await host.tap('Allow updates to the reading and caption');
  await host.tap('Create co-host code');
  const invitation=host.calls.find(call=>call.body?.action==='delegate');
  assert.ok(invitation);
  assert.equal(invitation.body.mayCue,true);
  assert.equal(invitation.body.mayEnd,false);
  assert.ok(!host.screen().includes(invitation.body.token));
  assert.ok(!helper.screen().includes('Stop audio for everyone'));

  await helper.tap('Co-host access');
  await helper.input(invitation.body.token);
  await helper.tap('Accept and enter');
  const accepted=helper.calls.find(call=>call.body?.action==='acceptRole');
  assert.equal(accepted.body.seat,joined.body.token);
  helper.has('Guide the room');
  assert.ok(!helper.screen().includes('End session for everyone'));
  await helper.input('Pray together');
  await helper.tap('Share with everyone');
  helper.has('Pray together');
  await helper.tap('Stop audio for everyone');
  assert.ok(helper.calls.some(call=>call.body?.action==='haltAudio'));

  await host.tap('Refresh guest list');
  await host.tap('Revoke co-host access');
  await helper.tap('Refresh co-host controls');
  assert.ok(!helper.screen().includes('Guide the room'));
  assert.ok(!helper.screen().includes('Stop audio for everyone'));
  await helper.back();
  helper.has('Choose a theme');
  await host.back();
  host.has('Your gatherings');
  await host.back();
  host.has('Host studio');
  assert.deepEqual(host.links,[]);
  assert.deepEqual(helper.links,[]);
});

test('the Host studio schedules in local time, reopens an owned room and returns with Android Back',async t=>{
  const startsAt=new Date();
  startsAt.setDate(startsAt.getDate()+2);
  startsAt.setHours(19,30,0,0);
  const {format}=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit'});
  const room={code:'AB1234',admissionRequired:true,total:0,counts:{},title:'Worship together',
    startsAt:startsAt.toISOString(),scheduled:true};
  let scheduled=false;
  const respond=async req=>{
    const account=memberRead(req);if(account)return account;
    if(req.body.action==='rooms')return Response.json({rooms:scheduled?[room,{...room,code:'ZX5678',title:'Expired gathering'}]:[]});
    if(req.body.action==='create'){
      assert.equal(req.body.startsAt,startsAt.toISOString());
      scheduled=true;
      return Response.json(room);
    }
    if(req.body.action==='roleInfo')return Response.json({code:room.code,pending:[],guests:[],waiting:0});
    assert.equal(req.body.action,'resume');
    if(req.body.code==='ZX5678')return Response.json({error:'Ended'},{status:410});
    assert.equal(req.body.code,room.code);
    return Response.json(room);
  };
  const host=await mount(t,{signedIn:true,respond,platform:'android'});
  await host.tap('You');
  await host.tap('Account settings');await host.tap('Host studio');
  await host.tap('Host a session');
  await host.input(room.title);
  await host.tap('Schedule for later');
  await host.tap('Schedule session');
  host.has('Choose a valid local date');
  const fill=(label,value)=>act(async()=>host.root.findAllByType('TextInput')
    .find(node=>node.props.accessibilityLabel===label).props.onChangeText(value));
  await fill('Start date, year month day',format(startsAt));
  await fill('Local start time, hours and minutes','19:30');
  await host.tap('Schedule session');
  host.has('Scheduled for');
  await host.back();
  host.has('Open Worship together');
  await host.tap('Open Expired gathering');
  host.has('This session has ended');
  await host.back();
  await host.tap('Done');await host.tap('Today');
  await host.tap('Return to Ignite Live');
  host.has('Scheduled for');
  assert.ok(!host.screen().includes('This session has ended'));
  await host.back();
  await host.tap('You');
  await host.tap('Account settings');await host.tap('Host studio');
  await host.tap('Open Worship together');
  host.has('Manage gathering');
  await host.tap('Close host controls');
  host.has('Your gatherings');
  assert.deepEqual(host.links,[]);
});

// Exercise the release branch of the real URL parser. The harness intercepts
// all requests locally, including the simulated Clerk session transition.
const release={
  EXPO_PUBLIC_BUILD_CHANNEL:'production',
  EXPO_PUBLIC_API_URL:'https://api.mypromises.xyz',
  EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_live_'+Buffer.from('clerk.mypromises.xyz$').toString('base64')
};
function noLiveAccess(app){
  assert.doesNotMatch(app.screen(),/Continue (offline )?as guest|Join session|Join a gathering|Host a session|Sunday worship|Open journey|How are you feeling\?/i);
  assert.equal(app.root.findAllByProps({accessibilityRole:'tab'}).length,0);
  assert.ok(!app.calls.some(call=>call.url.startsWith('/v1/live')));
  assert.deepEqual(app.liveAudio,[]);
}

for(const cold of [true,false]){
  test((cold?'a launch link':'an invitation received during sign-in')+' waits for a verified member and an explicit join',async t=>{
    const invite=cold?'https://live.mypromises.xyz/j/ab1234':'ignitepromises://live/ab1234';
    const app=await mount(t,{environment:release,signedIn:false,configured:true,platform:'android',
      authSucceeds:true,initialURL:cold?invite:null,
      respond:req=>{
        const account=memberRead(req);if(account)return account;
        assert.equal(req.url,'/v1/live?code=AB1234');
        assert.equal(req.method,'GET');
        assert.equal(req.headers.authorization,undefined);
        return Response.json({code:'AB1234',title:'Sunday worship',total:0,counts:{},ended:false});
      }});
    if(!cold)await app.link(invite);
    noLiveAccess(app);
    await app.tap('Continue with Google');
    assert.equal(app.authLaunches.length,1);
    assert.deepEqual(app.authLaunches[0],{provider:'google',native:true,args:[]});
    assert.doesNotMatch(JSON.stringify(app.authLaunches),/ab1234/i);
    assert.deepEqual(app.calls,[]);
    noLiveAccess(app);
    await app.changeIdentity('Ada');
    memberEntry(app);
    app.has('Join session');
    assert.equal(app.field(),'AB1234');
    await app.tap('Join session');
    app.has('Sunday worship');
    assert.deepEqual(app.calls.map(req=>req.url),['/v1/me','/v1/operations','/v1/live?code=AB1234']);
    await app.tap('Leave session');
    app.has('How are you feeling?');
  });
}

test('cancelled authentication and repeated QR links never open a gathering or send a lookup',async t=>{
  const app=await mount(t,{configured:true,signedIn:false,authSucceeds:false,
    initialURL:'ignitepromises://live/AB1234',respond:()=>assert.fail('Signed-out network request')});
  noLiveAccess(app);
  await app.tap('Continue with Google');
  assert.equal(app.authLaunches.length,1);
  await app.link('ignitepromises://live/CD1234');
  await app.back();
  noLiveAccess(app);
  assert.deepEqual(app.calls,[]);
  assert.deepEqual(app.links,[]);
});

for(const [reason,status,code] of [['failed lookup',503],['session that expired',401],['paused account',403,'account_paused']]){
  test('an invitation cannot bypass a '+reason,async t=>{
    const app=await mount(t,{signedIn:true,initialURL:'ignitepromises://live/AB1234',
      respond:req=>{
        assert.equal(req.url,'/v1/me');
        assert.equal(req.headers.authorization,'Bearer test-token');
        return Response.json({error:'Unavailable',code},{status});
      }});
    noLiveAccess(app);
    await app.link('ignitepromises://live/CD1234');
    noLiveAccess(app);
    assert.deepEqual(app.calls.map(req=>req.url),['/v1/me']);
  });
}

test('a signed-in listener must finish required notices before opening an invitation',async t=>{
  const app=await mount(t,{signedIn:true,initialURL:'ignitepromises://live/AB1234',
    respond:req=>{
      if(req.url==='/v1/operations'){
        assert.equal(req.headers.authorization,'Bearer test-token');
        if(req.method==='GET')return Response.json({version,consent:null,ministers:[],requests:[]});
        assert.equal(req.method,'POST');
        assert.deepEqual(req.body,{action:'consent',version,accepted:true,privacy:true,training:false});
        return Response.json({version,training:false});
      }
      return memberRead(req);
    }});
  noLiveAccess(app);
  app.has('Before you begin');
  await app.tap('I accept the terms');
  noLiveAccess(app);
  await app.tap('I’ve read');
  await app.tap('Continue');
  app.has('Join session');
  assert.equal(app.field(),'AB1234');
  assert.deepEqual(app.calls.map(req=>req.url),['/v1/me','/v1/operations','/v1/operations']);
});

test('a launch invitation belongs only to the first verified session and never follows an account switch',async t=>{
  const app=await mount(t,{environment:release,platform:'android',initialURL:'https://live.mypromises.xyz/j/AB1234',
    configured:true,signedIn:false,authSucceeds:true,respond:req=>{
      const account=memberRead(req);assert.ok(account);return account;
    }});
  noLiveAccess(app);
  await app.tap('Continue with Google');await app.changeIdentity('Ada');
  memberEntry(app);app.has('Join session');
  assert.equal(app.field(),'AB1234');
  await app.back();app.has('How are you feeling?');
  await app.changeIdentity(null);
  noLiveAccess(app);
  await app.tap('Continue with Google');await app.changeIdentity('Levi');
  app.has('How are you feeling?');
  assert.doesNotMatch(app.screen(),/Join session|AB1234/);
  await app.tap('Go live');
  assert.equal(app.field(),'');
  assert.deepEqual(app.calls.map(req=>req.url),['/v1/me','/v1/operations','/v1/me','/v1/operations']);
});

test('a newer valid invitation replaces the startup code without reopening the old one after login',async t=>{
  const app=await mount(t,{configured:true,signedIn:false,authSucceeds:true,
    initialURL:'ignitepromises://live/AB1234',
    respond:req=>{
      const account=memberRead(req);assert.ok(account);return account;
    }});
  await app.link('ignitepromises://live/EF9012');
  await app.link('ignitepromises://auth-callback?code=CD5678');
  noLiveAccess(app);
  await app.tap('Continue with Google');await app.changeIdentity('Ada');
  memberEntry(app);app.has('Join session');
  assert.equal(app.field(),'EF9012');
  assert.deepEqual(app.alerts,[]);
});

test('gated native gathering shares an arbitrary licensed edition only after private admission; host and co-host roles remain enforced',{timeout:45000},async t=>{
  const db=new PGlite();t.after(()=>db.close());
  for(const name of ['schema','live','production','live-audio'])await db.exec(readFileSync(path.resolve(__dirname,'../../db',name+'.sql'),'utf8'));
  const env={PROMISES_GATHERINGS_V2:'true'};
  const config={EXPO_PUBLIC_BUILD_CHANNEL:'testing',EXPO_PUBLIC_API_URL:'https://ignite-promises-testing.vercel.app',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_GATHERINGS_V2:'true'};
  const hostAPI=backend(db,{adFree:true,env,allowErrors:true});
  const helperAPI=backend(db,{userId:'helper',env,allowErrors:true});
  const capture={permission:async()=>({granted:true}),started:0,stopped:0};
  const host=await mount(t,{signedIn:true,respond:hostAPI.respond,environment:config,audioCapture:capture});
  await host.tap('Go live');await host.tap('Host a session');
  const fill=(app,label,value)=>act(async()=>app.root.findAllByType('TextInput').find(node=>node.props.accessibilityLabel===label).props.onChangeText(value));
  await fill(host,'Session name','Private Scripture gathering');
  await host.tap('Require pass and approval');
  await host.tap('Find a Bible passage');
  await fill(host,'Search Bible passage or reference','John 3:16-18');
  await host.tap('Search Scripture');
  await host.tap('Choose John 3:16–18');
  host.has('Berean Standard Bible');
  await host.tap('Start session');
  const room=hostAPI.room();
  assert.equal(room.moodId,'scripture:BSB:JHN:3:16:18');
  assert.equal(room.passage.edition,'BSB');
  host.has('John 3:16–18');
  await host.tap('Present Scripture and QR code');
  assert.ok(host.root.findAllByProps({accessibilityLabel:'Scan this code to join'}).length>0);
  assert.ok(host.root.findAllByProps({presentationStyle:'fullScreen'}).length>0);
  await host.tap('Close presentation');
  const pass=host.calls.find(call=>call.body?.action==='create').body.pass;
  await host.tap('Manage gathering');
  host.has('Audio studio');
  await host.tap('Check microphone privately');
  assert.equal(capture.started,1);
  assert.ok(!host.calls.some(call=>call.body?.action==='openRelay'));
  await act(async()=>capture.onBuffer({data:new Int16Array(4800).fill(1000).buffer,sampleRate:48000,channels:1}));
  const voice=host.root.findAllByProps({accessibilityRole:'progressbar'}).find(node=>node.props.accessibilityLabel==='Voice audio level');
  assert.ok(voice.props.accessibilityValue.now>0);
  await host.tap('Stop private check');
  assert.ok(capture.stopped>=1);

  const guest=await mount(t,{signedIn:true,respond:helperAPI.respond,environment:config,platform:'android'});
  await guest.tap('Go live');await guest.input(room.code);await guest.tap('Join session');
  assert.ok(!guest.screen().includes('John 3:16–18'),'unadmitted guest cannot see passage');
  await guest.input(pass);await guest.tap('Request entry');
  await host.tap('Refresh guest list');
  const admit=host.root.findAllByType('Pressable').find(node=>node.findAllByType('Text').some(label=>label.children.join('').startsWith('Admit guest')));
  assert.ok(admit);await act(async()=>admit.props.onPress());
  await guest.setAppState('background');await guest.setAppState('active');
  guest.has('John 3:16–18');guest.has('Berean Standard Bible');

  // Authorize this guest as co-host. A different edition is retrieved on the
  // server and then broadcast to guests, not supplied as untrusted text.
  await host.tap('Refresh guest list');
  const attendee=host.root.findAllByType('Pressable').find(node=>node.props.accessibilityRole==='checkbox'&&node.findAllByType('Text').some(label=>label.children.join('').startsWith('Guest ')));
  assert.ok(attendee);await act(async()=>attendee.props.onPress());
  await host.tap('Allow updates to the reading and caption');await host.tap('Create co-host code');
  const invitation=host.calls.find(call=>call.body?.action==='delegate').body.token;
  await guest.tap('Co-host access');await fill(guest,'Co-host invitation code',invitation);await guest.tap('Accept and enter');
  await guest.tap('Present Scripture and QR code');
  assert.ok(guest.root.findAllByProps({accessibilityLabel:'Scan this code to join'}).length>0);
  await guest.tap('Close presentation');
  await guest.tap('Find a Bible passage');
  await guest.tap('LSV · Literal');
  await fill(guest,'Search Bible passage or reference','Genesis 1:1');await guest.tap('Search Scripture');await guest.tap('Choose Genesis 1:1');
  await guest.tap('Share with everyone');
  guest.has('Genesis 1:1');guest.has('Literal Standard Version');
  const cue=guest.calls.filter(call=>call.body?.action==='cue').at(-1);
  assert.equal(cue.body.moodId,'scripture:LSV:GEN:1:1:1');assert.ok(!('verse'in cue.body));
  await host.tap('Refresh guest list');await host.tap('Revoke co-host access');
  await guest.tap('Refresh co-host controls');assert.ok(!guest.screen().includes('Guide the room'));
  await host.tap('End session');host.has('This session has ended');
});

test('testing native guest interruption re-fetches same admitted room with fresh signed ticket, then stops on background, revoke and end',async t=>{
  const {signer}=await import('../../services/live-relay-vercel/protocol.mjs');
  const visitor=randomUUID(), stream=randomUUID(), signing=signer('a'.repeat(64),'test');
  const room={code:'AB1234',title:'Testing gathering',counts:{},total:0,ended:false,admissionRequired:true};
  let ticketClock=Date.now(), mode='open', playback;
  function fresh(){
    ticketClock+=1000;
    const ticket=signing.issue('listen',room.code,stream,visitor,ticketClock);
    assert.equal(signing.verify('listen',room.code,stream,ticket,ticketClock),visitor);
    return 'https://media-testing.mypromises.xyz/v1/'+room.code+'/'+stream+'.mp3?ticket='+ticket;
  }
  playback=fresh();
  t.mock.timers.enable({apis:['setTimeout']});
  const guest=await mount(t,{signedIn:true,environment:{EXPO_PUBLIC_API_URL:'https://ignite-promises-testing.vercel.app',EXPO_PUBLIC_BUILD_CHANNEL:'testing',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME:'true'},respond:async req=>{
    const account=memberRead(req);if(account)return account;
    if(req.method==='GET')return Response.json(room);
    if(req.body.action==='depart'||req.body.action==='quality')return Response.json({ok:true,code:room.code});
    assert.equal(req.body.action,'join');assert.equal(req.body.code,room.code);
    assert.equal(req.headers.authorization,undefined);
    if(mode==='revoked')return Response.json({error:'revoked'},{status:403});
    if(mode==='ended')return Response.json({...room,ended:true});
    return Response.json({...room,admitted:true,playback,relayResume:true});
  }});
  const join=async()=>{await guest.tap('Go live');await guest.input(room.code);await guest.tap('Join session');await guest.tap('Listen to worship audio');};
  const refresh=async()=>act(async()=>{t.mock.timers.tick(9000);});
  const played=()=>guest.liveAudio.filter(event=>event.play).map(event=>event.play);
  const first=playback;await join();
  await guest.interruptAudio();
  guest.has('Reconnecting when the gathering supplies a fresh audio ticket');
  assert.deepEqual(guest.liveAudio,[{play:first},{release:first}]);
  await refresh();assert.deepEqual(played(),[first]);
  playback=fresh();const second=playback;
  await refresh();assert.deepEqual(played(),[first,second]);
  const renewals=guest.calls.filter(req=>req.body?.action==='join');assert.ok(renewals.length>=3);
  assert.equal(new Set(renewals.map(req=>req.body.token)).size,1);
  await guest.interruptAudio();
  await guest.setAppState('background');playback=fresh();
  await refresh();await guest.setAppState('active');
  assert.deepEqual(played(),[first,second]);
  await guest.tap('Listen to worship audio');
  const third=playback;assert.deepEqual(played(),[first,second,third]);
  await guest.interruptAudio();mode='revoked';playback=fresh();await refresh();
  guest.has('You no longer have access to this session.');
  assert.deepEqual(played(),[first,second,third]);
  mode='open';await guest.input(room.code);await guest.tap('Join session');await guest.tap('Listen to worship audio');
  const fourth=playback;await guest.interruptAudio();mode='ended';playback=fresh();await refresh();
  guest.has('This session has ended');
  assert.deepEqual(played(),[first,second,third,fourth]);
});

test('production approved native guest interruption re-fetches same admitted room with fresh signed ticket, then stops on background, revoke and end',async t=>{
  const {signer}=await import('../../services/live-relay-vercel/protocol.mjs');
  const visitor=randomUUID(), stream=randomUUID(), signing=signer('b'.repeat(64),'production');
  const room={code:'AB1234',title:'Testing gathering',counts:{},total:0,ended:false,admissionRequired:true};
  let ticketClock=Date.now(), mode='open', playback;
  function fresh(){
    ticketClock+=1000;
    const ticket=signing.issue('listen',room.code,stream,visitor,ticketClock);
    assert.equal(signing.verify('listen',room.code,stream,ticket,ticketClock),visitor);
    return 'https://media.mypromises.xyz/v1/'+room.code+'/'+stream+'.mp3?ticket='+ticket;
  }
  playback=fresh();
  t.mock.timers.enable({apis:['setTimeout']});
  const guest=await mount(t,{signedIn:true,environment:{EXPO_PUBLIC_API_URL:'https://api.mypromises.xyz',EXPO_PUBLIC_BUILD_CHANNEL:'production',EXPO_PUBLIC_PROMISES_VERCEL_RELAY_PRODUCTION:'true',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_live_'+Buffer.from('clerk.mypromises.xyz$').toString('base64'),EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME:'true'},respond:async req=>{
    const account=memberRead(req);if(account)return account;
    if(req.method==='GET')return Response.json(room);
    if(req.body.action==='depart'||req.body.action==='quality')return Response.json({ok:true,code:room.code});
    assert.equal(req.body.action,'join');assert.equal(req.body.code,room.code);
    assert.equal(req.headers.authorization,undefined);
    if(mode==='revoked')return Response.json({error:'revoked'},{status:403});
    if(mode==='ended')return Response.json({...room,ended:true});
    return Response.json({...room,admitted:true,playback,relayResume:true});
  }});
  const join=async()=>{await guest.tap('Go live');await guest.input(room.code);await guest.tap('Join session');await guest.tap('Listen to worship audio');};
  const refresh=async()=>act(async()=>{t.mock.timers.tick(9000);});
  const played=()=>guest.liveAudio.filter(event=>event.play).map(event=>event.play);
  const first=playback;await join();
  await guest.interruptAudio();
  guest.has('Reconnecting when the gathering supplies a fresh audio ticket');
  assert.deepEqual(guest.liveAudio,[{play:first},{release:first}]);
  await refresh();assert.deepEqual(played(),[first]);
  playback=fresh();const second=playback;
  await refresh();assert.deepEqual(played(),[first,second]);
  const renewals=guest.calls.filter(req=>req.body?.action==='join');assert.ok(renewals.length>=3);
  assert.equal(new Set(renewals.map(req=>req.body.token)).size,1);
  await guest.interruptAudio();
  await guest.setAppState('background');playback=fresh();
  await refresh();await guest.setAppState('active');
  assert.deepEqual(played(),[first,second]);
  await guest.tap('Listen to worship audio');
  const third=playback;assert.deepEqual(played(),[first,second,third]);
  await guest.interruptAudio();mode='revoked';playback=fresh();await refresh();
  guest.has('You no longer have access to this session.');
  assert.deepEqual(played(),[first,second,third]);
  mode='open';await guest.input(room.code);await guest.tap('Join session');await guest.tap('Listen to worship audio');
  const fourth=playback;await guest.interruptAudio();mode='ended';playback=fresh();await refresh();
  guest.has('This session has ended');
  assert.deepEqual(played(),[first,second,third,fourth]);
});
