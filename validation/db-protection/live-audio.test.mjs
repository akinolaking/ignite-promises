import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { neon, neonConfig } from '@neondatabase/serverless';
import { scopedNeon } from '../../db/scoped-neon.mjs';
import { liveHandler } from '../../server/modules/live/index.mjs';

const { PGlite } = createRequire(new URL('../native/package.json', import.meta.url))('@electric-sql/pglite');
const dbURL = 'postgresql://promises_runtime@database.invalid/demo';
const session = { action:'create', title:'Quiet prayer', moodId:null, requestId:randomUUID() };
const sdp = direction => ['v=0', 'a=fingerprint:sha-256 test', 'a=ice-ufrag:public',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111', 'a=' + direction, ''].join('\r\n');

test('PostgreSQL authorises broadcast, atomically reserves seats and purges descriptions', async t => {
  const db = new PGlite();
  const previous = neonConfig.fetchFunction;
  t.after(async () => { neonConfig.fetchFunction = previous; await db.close(); });
  for (const f of ['schema','live','production','live-audio','live-audio']) {
    await db.exec(await readFile(new URL('../../db/' + f + '.sql', import.meta.url), 'utf8'));
  }
  const parsers = Object.fromEntries([16,20,23,25,114,1184,3802].map(id => [id,x=>x]));
  neonConfig.fetchFunction = async (_, {body}) => {
    const {queries} = JSON.parse(body);
    return Response.json(await db.transaction(async tx => {
      const results = [];
      for (const {query, params} of queries) results.push(await tx.query(query, params, {rowMode:'array',parsers}));
      return {results};
    }));
  };
  await db.exec('SET ROLE promises_runtime');
  await assert.rejects(db.query('SELECT * FROM promises_live_seats'), {code:'42501'});
  const raw=neon(dbURL);
  const handler=liveHandler({
    connect:ctx=>scopedNeon(raw,ctx,{VERCEL_ENV:'production',DATABASE_URL:dbURL}),
    authenticate:async(req,withBilling)=>({userId:req.headers.owner,adFree:withBilling&&req.headers.pro})
  });
  async function request(body, owner=null, pro=false){
    let status, data;
    await handler({url:'/api/live',method:'POST',body,headers:{'content-type':'application/json',owner,pro}},{
      setHeader(){},status(n){status=n;return this;},json(x){data=x;}
    });
    return {status,data};
  }
  const host='host-one';
  const created=await request(session,host);
  assert.equal(created.status,200);
  const code=created.data.code, stream=randomUUID();
  const start={action:'broadcast',code,stream};
  const listen=()=>({action:'listen',code,token:randomUUID()});
  assert.equal((await request(start)).status,401);
  assert.equal((await request(start,'wrong')).status,403);
  assert.equal((await request({...start,limit:12},host)).status,400);
  assert.equal((await request(listen())).data.code,'audio_offline');
  assert.equal((await request(start,host)).data.limit,5);
  assert.equal((await request({...start,stream:randomUUID()},host)).data.code,'audio_busy');
  const people=Array.from({length:6},listen);
  const attend=await Promise.all(people.map(person=>request(person)));
  assert.equal(attend.filter(x=>x.status===200).length,5);
  const rejected=attend.findIndex(x=>x.data.code==='audio_full');
  assert.ok(rejected>=0);
  const first=attend.findIndex(x=>x.status===200);
  const listener=attend[first].data.listener;
  const listenerPayload={...people[first],stream,listener};
  assert.equal((await request(people[first])).data.listener,listener);
  const poll={action:'audience',code,stream};
  assert.equal((await request(poll,'wrong')).status,403);
  const audience=(await request(poll,host)).data.listeners;
  assert.equal(audience.length,5);
  assert.deepEqual(Object.keys(audience[0]).sort(),['answer','id']);
  const send={action:'offer',code,stream,listener,sdp:sdp('sendonly')};
  assert.equal((await request({...send,sdp:sdp('recvonly')},host)).status,400);
  assert.equal((await request({...send,sdp:sdp('sendonly')+'m=video 9\r\n'},host)).status,400);
  assert.equal((await request(send,'wrong')).status,403);
  assert.equal((await request(send,host)).status,200);
  assert.equal((await request(listenerPayload)).data.offer,send.sdp);
  const answer={...listenerPayload,action:'answer',sdp:sdp('recvonly')};
  assert.equal((await request({...answer,token:randomUUID()})).status,410);
  assert.equal((await request(answer)).status,200);
  assert.equal((await request(poll,host)).data.listeners.find(p=>p.id===listener).answer,answer.sdp);
  await request({...listenerPayload,action:'connected'});
  assert.equal((await request(listenerPayload)).data.offer,null);
  assert.equal((await request(poll,host)).data.listeners.find(p=>p.id===listener).answer,null);
  await request({...listenerPayload,action:'leaveAudio'});
  assert.equal((await request(people[rejected])).status,200);
  assert.equal((await request({action:'stopAudio',code,stream},host)).status,200);
  assert.equal((await request(poll,host)).data.code,'audio_offline');
  const pro={...start,stream:randomUUID()};
  assert.equal((await request(pro,host,true)).data.limit,12);
  for (const person of people) assert.equal((await request(person)).status,200);
  await db.exec("RESET ROLE; UPDATE promises_live_audio SET seen_at = now()-interval '26 seconds'; SET ROLE promises_runtime");
  assert.equal((await request(listen())).data.code,'audio_offline');
  assert.equal((await request(start,host)).data.limit,5);
  assert.equal((await request(listen())).status,200);
  const invite={action:'delegate',code,token:randomUUID(),mayEnd:false};
  const accept={action:'acceptRole',code,token:invite.token};
  const end={action:'delegateEnd',code};
  const helper='assistant';
  assert.equal((await request(invite,helper)).status,403);
  assert.equal((await request(invite,host)).status,200);
  assert.equal((await request({...accept,token:randomUUID()},helper)).status,403);
  const accepted=await request(accept,helper);
  assert.equal(accepted.status,200);
  assert.equal(accepted.data.mayEnd,false);
  assert.equal((await request(accept,'stranger')).status,403);
  assert.equal((await request(end,helper)).status,403);
  assert.equal((await request(poll,helper)).status,403);
  assert.equal((await request({action:'removeListener',code,listener:accepted.data.listeners[0]},helper)).data.listeners.length,0);
  assert.equal((await request({action:'haltAudio',code},helper)).data.onAir,false);
  assert.equal((await request({action:'revokeRole',code},host)).status,200);
  assert.equal((await request({action:'roleInfo',code},helper)).status,403);
  const next={...invite,token:randomUUID(),mayEnd:true};
  await request(next,host);
  assert.equal((await request({...accept,token:next.token},helper)).data.mayEnd,true);
  assert.equal((await request(start,host)).status,200);
  await request(listen());
  assert.equal((await request(end,helper)).status,200);
  assert.equal((await request(start,host)).status,410);
  await db.exec('RESET ROLE');
  for(const name of ['audio','seats','delegate'])assert.deepEqual((await db.query('SELECT * FROM promises_live_'+name)).rows,[]);
});
