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
    if (req.url === '/v1/me' || req.url === '/v1/me?access=1') {
      return Response.json({ profile: {}, history: [], sync: true, adFree, access: adFree?'included':'free' });
    }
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

test('a host and three participants share, change, withdraw and end a Live session', { timeout: 45000 }, async t => {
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

    const guests = [];
    for (let i = 0; i < 3; i++) {
      const guest = await mount(t, { respond, platform: i % 2 ? 'ios' : 'android' });
      guests.push(guest);
      await guest.tap('Go live');
      await guest.input(room().code.toLowerCase());
      await guest.tap('Join session');
      guest.has('Morning service');
      guest.has('Psalm 147:3');
      await guest.tap('Hope');
      await guest.tap('Share theme');
      guest.has('Shared');
      assert.equal(shares.at(-1).total, i + 1);
      assert.deepEqual(shares.at(-1).counts, i < 2 ? {} : { hope: 3 });
    }

    const guest = guests.at(-1);
    await guest.tap('Comfort');
    await guest.tap('Update theme');
    guest.has('3 responses');
    assert.deepEqual(shares.at(-1).counts, {});
    await guest.tap('Withdraw my theme');
    guest.has('2 responses');
    const rowCount = async () => (await db.query('SELECT count(*)::int AS n FROM promises_live_themes')).rows[0].n;
    assert.equal(await rowCount(), 2);

    await host.tap('End session');
    host.has('This session has ended');
    assert.equal(await rowCount(), 0);
    // Leave the real nine-second refresh timer running to exercise the
    // guest polling path independently of the host's POST response.
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline && guests.some(g => !g.screen().includes('This session has ended'))) {
      await act(async () => wait(200));
    }
    for (const g of guests) g.has('This session has ended');
  } finally {
    await db.close();
  }
});

test('a relay guest starts the approved player explicitly, then releases it and their seat',async t=>{
  const room={code:'AB1234',title:'Outdoor worship',counts:{},total:0,ended:false,admissionRequired:true};
  const playback='https://media.mypromises.xyz/v1/AB1234/'+randomUUID()+'.mp3?ticket=sample';
  const guest=await mount(t,{respond:async req=>{
    if(req.url==='/v1/me')return Response.json({});
    assert.equal(req.headers.authorization,undefined);
    if(req.method==='GET')return Response.json(room);
    if(req.body.action==='depart')return Response.json({code:room.code,ok:true});
    if(req.body.action==='quality'){assert.deepEqual(Object.keys(req.body.metrics).sort(),['delay','heard','loss','reconnects','stalled','stalls']);return Response.json({code:room.code,ok:true});}
    assert.equal(req.body.action,'join');
    return Response.json({...room,admitted:true,playback});
  }});
  await guest.tap('Go live');
  await guest.input(room.code);
  await guest.tap('Join session');
  assert.deepEqual(guest.liveAudio,[]);
  await guest.tap('Listen to worship audio');
  guest.has('Listening to worship audio');
  assert.deepEqual(guest.liveAudio,[{play:playback}]);
  await guest.tap('Leave session');
  assert.deepEqual(guest.liveAudio,[{play:playback},{release:playback}]);
  assert.equal(guest.calls.at(-1).body.action,'depart');
});

test('protected native gatherings keep the pass separate, display a QR and require a host decision',async t=>{
  const room={code:'AB1234',admissionRequired:true,restricted:true,total:0,counts:{},title:'Worship together',passUntil:new Date(Date.now()+600000).toISOString()};
  let pass,admitted=false;
  const visitor=randomUUID();
  const respond=async req=>{
    if(req.url==='/v1/me')return Response.json({profile:{},sync:true,history:[]});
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
  const guest=await mount(t,{respond});
  await guest.tap('Go live');await guest.input(room.code);await guest.tap('Join session');
  guest.has('Private gathering');await guest.input(pass);await guest.tap('Request entry');
  guest.has('Waiting for the host');
  await host.tap('Manage gathering');await host.tap('Admit guest '+visitor.slice(0,6));
  assert.ok(admitted);
  await guest.setAppState('background');await guest.setAppState('active');
  guest.has('Choose a theme');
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
  assert.equal(joined.headers.Authorization,undefined);
  await host.tap('Refresh guest list');
  const guest=host.root.findAllByType('Pressable').find(node=>node.props.accessibilityRole==='checkbox'&&
    node.findAllByType('Text').some(label=>label.children.join('').startsWith('Guest ')));
  assert.ok(guest,'Admitted guest can be selected as co-host');
  await act(async()=>guest.props.onPress());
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
    if(req.url==='/v1/me')return Response.json({profile:{},sync:true,history:[]});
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
