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

function backend(db) {
  const sql = postgres(db);
  const handler = liveHandler({
    connect: async () => sql,
    authenticate: async req => {
      assert.equal(req.headers.authorization, 'Bearer test-token');
      return { userId: 'host' };
    },
  });
  const shares = [];
  let room;
  async function respond(req) {
    if (req.url === '/v1/me' || req.url === '/v1/me?access=1') {
      return Response.json({ profile: {}, history: [], sync: true, adFree: false, access: 'free' });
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
    await host.tap('Join a live session');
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
      await guest.tap('Join a live session');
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
  await guest.tap('Join a live session');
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
  await host.tap('Join a live session');await host.tap('Host a session');
  await host.input(room.title);await host.tap('Require pass');await host.tap('Start session');
  assert.match(pass,/^[a-f0-9]{12}$/);
  await host.tap('Show QR code');
  host.has('Hide QR code');
  assert.ok(!host.screen().includes(pass));
  const guest=await mount(t,{respond});
  await guest.tap('Join a live session');await guest.input(room.code);await guest.tap('Join session');
  guest.has('Private gathering');await guest.input(pass);await guest.tap('Request entry');
  guest.has('Waiting for the host');
  await host.tap('Manage gathering');await host.tap('Admit guest '+visitor.slice(0,6));
  assert.ok(admitted);
  await guest.setAppState('background');await guest.setAppState('active');
  guest.has('Choose a theme');
});
