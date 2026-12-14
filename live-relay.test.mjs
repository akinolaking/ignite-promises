import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createRelayServer } from './services/live-relay/server.mjs';
import { grant, verify } from './server/modules/live/relay.mjs';

test('relay tickets are purpose, visitor, mount and time bound',()=>{
  const key=randomBytes(32).toString('hex'),stream=randomUUID(),visitor=randomUUID();
  const code='ABC123',now=Date.now();
  const ticket=grant(key,'listen',code,stream,visitor,now);
  assert.equal(verify(key,'listen',code,stream,ticket,now),visitor);
  assert.equal(verify(key,'listen',code,stream,ticket,now+45000),null);
  assert.equal(verify(key,'listen',code,stream,ticket.replace(visitor,randomUUID())),null);
  assert.equal(verify(key,'listen','ABC124',stream,ticket),null);
  assert.equal(verify(key,'listen',code,randomUUID(),ticket),null);
  assert.equal(verify(key,'publish',code,stream,ticket),null);
  assert.equal(verify(key,'probe',code,stream,grant(key,'publish',code,stream)),null);
  assert.throws(()=>createRelayServer({environment:'test',key:'short'}));
});

test('HTTP relay fans out bytes only to authorised listeners and terminates when the API closes a room',
  {timeout:15000}, async t=>{
  const key=randomBytes(32).toString('hex'),stream=randomUUID(),code='ABC123';
  let active=true,probes=0;
  const revoked=randomUUID();
  const relay=createRelayServer({key,environment:'test',capacity:2,fetcher:async(url,options)=>{
    const payload=JSON.parse(options.body);
    assert.equal(url,'https://ignite-promises-testing.vercel.app/v1/live');
    assert.equal(payload.action,'relayProbe');
    assert.equal(verify(key,'probe',code,stream,payload.token),'-');
    assert.ok(!options.body.includes(key));
    probes++;
    return Response.json({active,revoked:[revoked]});
  }});
  relay.listen(0,'127.0.0.1');
  await once(relay,'listening');
  t.after(()=>{relay.close();relay.closeAllConnections();});
  const mount='http://127.0.0.1:'+relay.address().port+'/v1/'+code+'/'+stream+'.mp3';
  const url=(id=randomUUID())=>mount+'?ticket='+grant(key,'listen',code,stream,id);
  assert.equal((await fetch(url())).status,404);
  assert.equal((await fetch(mount,{method:'PUT'})).status,401);
  assert.equal((await fetch(mount+'?ticket=bad')).status,403);
  const credential=grant(key,'publish',code,stream);
  const publisher=request(mount,{method:'PUT',headers:{
    'Content-Type':'audio/mpeg','Authorization':'Basic '+Buffer.from('source:'+credential).toString('base64')
  }});
  publisher.on('error',()=>{});
  t.after(()=>publisher.destroy());
  const ready=once(publisher,'response');
  const frame=Buffer.from([255,251,144,0,0,0,0,0]);
  publisher.write(frame);
  const [response]=await ready;
  assert.equal(response.statusCode,200);
  await wait(20);
  assert.equal((await fetch(url(revoked))).status,403);
  const first=url();
  const a=await fetch(first),b=await fetch(url());
  assert.equal(a.status,200);
  assert.equal(b.headers.get('content-type'),'audio/mpeg');
  assert.equal((await fetch(first)).status,409);
  assert.equal((await fetch(url())).status,503);
  const readers=[a,b].map(res=>res.body.getReader());
  publisher.write(frame);
  for(const reader of readers)assert.deepEqual(Buffer.from((await reader.read()).value),frame);
  active=false;
  await Promise.all(readers.map(reader=>reader.read().then(r=>assert.ok(r.done),err=>assert.match(err.message,/terminated/))));
  assert.equal(probes,2);
  assert.equal((await fetch(first)).status,404);
});
