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


for(const withArtwork of [false,true])test('compact host, ordinary listener and co-host keep distinct real room permissions and advanced controls'+(withArtwork?' with artwork':''),{timeout:45000},async t=>{
  const cover=(app,testID)=>app.root.findAllByType('Image').find(node=>node.props.testID===testID)?.props.source?.uri;
  const expectCover=(app,testID,id)=>assert.equal(cover(app,testID),withArtwork?'asset://'+id+'.png':undefined);
  const db=new PGlite();t.after(()=>db.close());
  for(const name of ['schema','live','production','live-audio'])await db.exec(readFileSync(path.resolve(__dirname,'../../db',name+'.sql'),'utf8'));
  const env={PROMISES_GATHERINGS_V2:'true',LIVE_RELAY_KEY:'a'.repeat(64),LIVE_PHONE_RELAY_ENABLED:'true'};
  const config={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
    EXPO_PUBLIC_PROMISES_GATHERINGS_V2:'true',EXPO_PUBLIC_PROMISES_LIVE_ROOM_V3:'true',EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true',EXPO_PUBLIC_PROMISES_ARTWORK_V5:withArtwork?'true':'false'};
  const hostAPI=backend(db,{adFree:true,env,allowErrors:true});
  const helperAPI=backend(db,{userId:'helper',env,allowErrors:true});
  const capture={permission:async()=>({granted:true}),started:0,stopped:0};
  const host=await mount(t,{signedIn:true,respond:hostAPI.respond,environment:config,audioCapture:capture,width:320,height:540,fontScale:1.6,platform:'android'});
  const absent=(app,value)=>assert.ok(!app.screen().includes(value),value+' should not be exposed');
  const fill=(app,label,value)=>act(async()=>app.root.findAllByType('TextInput').find(node=>node.props.accessibilityLabel===label).props.onChangeText(value));
  await host.tap('Go live');await host.tap('Host a session');
  host.has('Start a gathering');host.has('Who can join?');
  absent(host,'Host display name · optional');
  await fill(host,'Session name','Evening prayer');await host.tap('Private');
  await host.tap('Go live');
  const room=hostAPI.room(),pass=host.calls.find(call=>call.body?.action==='create').body.pass;
  assert.ok(pass);host.has('Evening prayer');host.has('You · Host');host.has('Mic off');
  expectCover(host,'gathering-cover','gathering-sunset');
  assert.equal(capture.started,0);assert.ok(!host.calls.some(call=>call.body?.action==='openRelay'));
  absent(host,pass);absent(host,'Prepare external encoder');absent(host,'Check microphone privately');
  await host.tap('Audio');await host.tap('Audio settings');await host.tap('Check microphone privately');
  assert.equal(capture.started,1);assert.ok(!host.calls.some(call=>call.body?.action==='openRelay'));
  await host.tap('People');assert.equal(capture.stopped,0);await host.tap('Close people');
  await host.tap('Hide audio');assert.equal(capture.stopped,0);
  await host.tap('Audio');await host.tap('Stop private check');assert.ok(capture.stopped>=1);
  await host.tap('Hide audio settings');
  await host.tap('Music · Still waters');
  host.has('Play Still waters');await host.tap('Play Still waters');assert.ok(host.deckEvents.includes('play'));
  await host.tap('Pause music');host.has('Share music');
  await host.tap('Hide music selection');
  await host.tap('I have permission to broadcast this audio');
  await host.tap('Invite');host.has('Private gathering');absent(host,'Prepare external encoder');
  await host.tap('Show private pass');host.has(pass);
  await host.tap('Hide pass');absent(host,pass);
  await host.tap('Show private pass');host.has(pass);await host.tap('Close invite');absent(host,pass);
  await host.tap('More controls');host.has('Prepare external encoder');absent(host,'Invite a co-host');
  await host.tap('Prepare external encoder');host.has('Encoder ready');
  await host.tap('Show encoder password');assert.match(host.screen(),/-\.\d+\.[\w-]{43}/);
  await host.tap('Close more controls');assert.doesNotMatch(host.screen(),/-\.\d+\.[\w-]{43}/);

  const guest=await mount(t,{signedIn:true,respond:helperAPI.respond,environment:config,platform:'android'});
  await guest.tap('Go live');await guest.input(room.code);await guest.tap('Join session');
  guest.has('Private gathering');guest.has('12-character pass');
  assert.equal(cover(guest,'gathering-cover'),undefined);assert.equal(cover(guest,'gathering-waiting-cover'),undefined);
  absent(guest,'More controls');absent(guest,'Prepare external encoder');
  await guest.input(pass);await guest.tap('Request entry');
  guest.has('Waiting for the host');
  expectCover(guest,'gathering-waiting-cover','room-lobby');
  await host.tap('People');await host.tap('Refresh guest list');
  const admit=host.root.findAllByType('Pressable').find(node=>node.findAllByType('Text').some(label=>label.children.join('').startsWith('Admit guest')));
  assert.ok(admit);await act(async()=>admit.props.onPress());
  await guest.setAppState('background');await guest.setAppState('active');
  guest.has('Listener · mic off');guest.has('Evening prayer');
  expectCover(guest,'gathering-cover','gathering-sunset');assert.equal(cover(host,'gathering-cover'),cover(guest,'gathering-cover'));
  absent(guest,'Enable microphone');absent(guest,'Prepare external encoder');absent(guest,'End session for everyone');
  await guest.tap('Room options');guest.has('Choose a theme to share');
  await guest.tap('Hope');await guest.tap('Share theme');
  assert.equal(guest.calls.filter(req=>req.body?.action==='share').at(-1).body.theme,'hope');
  await guest.tap('Close room options');

  await host.tap('Refresh guest list');
  const attendee=host.root.findAllByType('Pressable').find(node=>node.props.accessibilityRole==='checkbox'&&
    node.findAllByType('Text').some(label=>label.children.join('').startsWith('Guest ')));
  assert.ok(attendee);await act(async()=>attendee.props.onPress());
  await host.tap('Allow updates to the reading and caption');await host.tap('Create co-host code');
  const invitation=host.calls.find(call=>call.body?.action==='delegate').body.token;
  assert.ok(invitation);absent(host,invitation);
  await guest.tap('Room options');await guest.tap('Co-host access');
  await fill(guest,'Co-host invitation code',invitation);await guest.tap('Accept and enter');
  guest.has('Co-host active');guest.has('Share Scripture');
  expectCover(guest,'gathering-cover','gathering-sunset');
  absent(guest,'End session for everyone');absent(guest,'Enable microphone');absent(guest,'Prepare external encoder');
  await guest.tap('Share Scripture');await fill(guest,'Public caption or prayer','Pray together');
  await guest.tap('Share with everyone');guest.has('Pray together');
  assert.ok(guest.calls.some(call=>call.body?.action==='cue'&&call.body.caption==='Pray together'));
  await guest.tap('Close scripture');
  await guest.tap('People');guest.has('Stop audio for everyone');
  await guest.tap('Stop audio for everyone');assert.ok(guest.calls.some(call=>call.body?.action==='haltAudio'));
  await host.tap('Refresh guest list');await host.tap('Revoke co-host access');
  await guest.tap('Refresh guest list');absent(guest,'Co-host active');absent(guest,'Stop audio for everyone');
  await host.tap('Close people');await host.tap('End session');host.has('This session has ended');
  expectCover(host,'gathering-ended-cover','room-ended');
  assert.deepEqual(host.links,[]);assert.deepEqual(guest.links,[]);
});

test('compact member keeps one admitted audio player through Scripture and room options, then releases on leave',async t=>{
 const {signer}=await import('../../services/live-relay-vercel/protocol.mjs');
 const visitor=randomUUID(),stream=randomUUID(),signing=signer('a'.repeat(64),'test');
 const room={code:'AB1234',title:'Prayers together',moodId:'sad',counts:{},total:0,ended:false,admissionRequired:true};
 const ticket=signing.issue('listen',room.code,stream,visitor,Date.now());
 const playback='https://media-testing.mypromises.xyz/v1/'+room.code+'/'+stream+'.mp3?ticket='+ticket;
 const config={EXPO_PUBLIC_API_URL:'https://ignite-promises-testing.vercel.app',EXPO_PUBLIC_BUILD_CHANNEL:'testing',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_LIVE_ROOM_V3:'true',EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true',EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME:'true'};
 const guest=await mount(t,{signedIn:true,environment:config,respond:async req=>{
   const account=memberRead(req);if(account)return account;
   if(req.method==='GET')return Response.json(room);
   if(['depart','quality','report'].includes(req.body.action))return Response.json({ok:true,code:room.code});
   assert.equal(req.body.action,'join');assert.equal(req.body.code,room.code);assert.equal(req.headers.authorization,undefined);
   return Response.json({...room,admitted:true,playback,relayResume:true});
 }});
 await guest.tap('Go live');await guest.input(room.code);await guest.tap('Join session');
 assert.deepEqual(guest.liveAudio,[]);
 await guest.tap('Listen to worship audio');assert.deepEqual(guest.liveAudio,[{play:playback}]);
 await guest.tap('Scripture');guest.has('Psalm 147');
 await guest.tap('Return to the room');assert.deepEqual(guest.liveAudio,[{play:playback}]);
 await guest.tap('Audio output');guest.has('Your phone’s audio output');await guest.tap('Close audio output');
 await guest.tap('Room options');guest.has('Choose a theme to share');await guest.tap('Close room options');
 guest.has('Report');await guest.tap('Report session');await guest.chooseAlert('Audio problem');
 assert.equal(guest.calls.filter(x=>x.body?.action==='report').length,0);
 await guest.chooseAlert('Cancel');assert.equal(guest.calls.filter(x=>x.body?.action==='report').length,0);
 await guest.tap('Report session');await guest.chooseAlert('Audio problem');await guest.chooseAlert('Send report');
 const reports=guest.calls.filter(x=>x.body?.action==='report');assert.equal(reports.length,1);assert.equal(reports[0].body.reason,'sound');
 assert.deepEqual(guest.liveAudio,[{play:playback}]);
 assert.deepEqual(guest.liveAudio,[{play:playback}]);
 await guest.tap('Leave session');
 assert.deepEqual(guest.liveAudio,[{play:playback},{release:playback}]);assert.ok(guest.calls.some(x=>x.body?.action==='depart'));
});

test('compact setup retains scheduling and optional host name without showing advanced fields by default',async t=>{
 const start=new Date(Date.now()+2*86400000);start.setHours(18,30,0,0);
 const date=[start.getFullYear(),String(start.getMonth()+1).padStart(2,'0'),String(start.getDate()).padStart(2,'0')].join('-');
 const config={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',EXPO_PUBLIC_PROMISES_LIVE_ROOM_V3:'true',EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true'};
 const room={code:'AB1234',title:'Sunday worship',scheduled:true,startsAt:start.toISOString(),hostLabel:'Ada',admissionRequired:true,total:0,counts:{}};
 let created;
 const host=await mount(t,{signedIn:true,environment:config,respond:async req=>{
   const account=memberRead(req);if(account)return account;
   if(req.body?.action==='create'){created=req.body;return Response.json(room);}
   if(req.body?.action==='roleInfo')return Response.json({code:room.code,pending:[],guests:[],waiting:0});
   assert.equal(req.body?.action,'resume');return Response.json(room);
 }});
 const fill=(label,value)=>act(async()=>host.root.findAllByType('TextInput').find(node=>node.props.accessibilityLabel===label).props.onChangeText(value));
 await host.tap('Go live');await host.tap('Host a session');
 assert.equal(host.root.findAllByType('TextInput').filter(x=>x.props.accessibilityLabel==='Host display name').length,0);
 await fill('Session name',room.title);await host.tap('More setup options');await host.tap('Add host display name');await fill('Host display name','Ada');
 await host.tap('Schedule for later');await fill('Start date, year month day',date);await fill('Local start time, hours and minutes','18:30');
 await host.tap('Done');await host.tap('Schedule session');
 assert.equal(created.hostLabel,'Ada');assert.equal(created.startsAt,start.toISOString());assert.ok(!created.pass);
 host.has('Scheduled gathering');host.has('Scheduled for');
});
