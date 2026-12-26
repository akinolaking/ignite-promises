import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { request } from 'node:http';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { WebSocket } from 'ws';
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
    assert.equal(verify(key,'probe',code,stream,payload.token,Date.now(),'test'),'-');
    assert.ok(!options.body.includes(key));
    probes++;
    return Response.json({active,revoked:[revoked]});
  }});
  relay.listen(0,'127.0.0.1');
  await once(relay,'listening');
  t.after(()=>{relay.close();relay.closeAllConnections();});
  const mount='http://127.0.0.1:'+relay.address().port+'/v1/'+code+'/'+stream+'.mp3';
  const url=(id=randomUUID())=>mount+'?ticket='+grant(key,'listen',code,stream,id,Date.now(),'test');
  assert.equal((await fetch(url())).status,404);
  assert.equal((await fetch(mount,{method:'PUT'})).status,401);
  assert.equal((await fetch(mount+'?ticket=bad')).status,403);
  const credential=grant(key,'publish',code,stream,'-',Date.now(),'test');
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

async function phoneFixture(t,overrides={}){
  const key=randomBytes(32).toString('hex'),code='PHONE1';
  const state={active:true};
  const relay=createRelayServer({key,environment:'test',phoneEnabled:true,phoneCapacity:1,
    fetcher:async(_,options)=>{
      const {action,stream,token}=JSON.parse(options.body);
      assert.equal(action,'relayProbe');
      assert.equal(verify(key,'probe',code,stream,token,Date.now(),'test'),'-');
      return Response.json({active:state.active,revoked:[]});
    },...overrides});
  relay.listen(0,'127.0.0.1');
  await once(relay,'listening');
  const origin='127.0.0.1:'+relay.address().port+'/v1/'+code+'/';
  const sockets=[];
  t.after(()=>{
    for(const socket of sockets)socket.terminate();
    relay.close();relay.closeAllConnections();
  });
  return {
    state,
    shutdown:relay.shutdown,
    phone:(stream,kind='phone',suffix='')=>{
      const password=grant(key,kind,code,stream,'-',Date.now(),'test');
      const headers={Authorization:'Basic '+Buffer.from('source:'+password).toString('base64')};
      const socket=new WebSocket('ws://'+origin+stream+'.pcm'+suffix,{headers});
      socket.on('error',()=>{});
      sockets.push(socket);
      return socket;
    },
    listen:stream=>'http://'+origin+stream+'.mp3?ticket='+grant(key,'listen',code,stream,randomUUID(),Date.now(),'test')
  };
}

async function phoneMessage(socket,expected){
  while(true){
    const [body,binary]=await once(socket,'message');
    assert.equal(binary,false);
    const message=JSON.parse(body);
    if(message.type!=='onAir'||expected==='onAir'){
      assert.deepEqual(message,{type:expected});
      return;
    }
  }
}

async function sendFrame(socket,frame){
  const message=phoneMessage(socket,'ack');
  socket.send(frame);
  await message;
}

async function refused(socket,expected){
  const [,response]=await once(socket,'unexpected-response');
  assert.equal(response.statusCode,expected);
  response.resume();
}

test('phone PCM reaches existing MP3 listeners through the real encoder and obeys admission, capacity and stop',
  {timeout:15000},async t=>{
  const fixture=await phoneFixture(t),stream=randomUUID();
  await refused(fixture.phone(stream,'publish'),403);
  await refused(fixture.phone(stream,'phone','?ticket=disabled'),404);
  const host=fixture.phone(stream);
  await phoneMessage(host,'ready');
  let announcements=0;
  host.on('message',body=>{if(JSON.parse(body).type==='onAir')announcements++;});
  await refused(fixture.phone(stream),409);
  await refused(fixture.phone(randomUUID()),503);
  const pcm=Buffer.alloc(9600);
  for(let sample=0;sample<4800;sample++)pcm.writeInt16LE(Math.round(Math.sin(sample/48000*440*Math.PI*2)*4500),2*sample);
  let playback;
  for(let packet=0;packet<12;packet++){
    await sendFrame(host,pcm);
    await wait(65);
    const candidate=await fetch(fixture.listen(stream));
    if(candidate.ok){playback=candidate;break;}
    assert.equal(candidate.status,404);
  }
  assert.ok(playback,'real encoder started an MP3 stream');
  assert.equal(playback.headers.get('content-type'),'audio/mpeg');
  const reader=playback.body.getReader();
  for(let packet=0;packet<3;packet++)await sendFrame(host,pcm);
  const {value}=await reader.read();
  const data=Buffer.from(value);
  assert.ok(data.length>=24&&data[0]===255&&(data[1]&224)===224,'the listener received an MPEG frame');
  assert.equal(announcements,1,'an active stream announces onAir only after encoding begins');
  const closed=once(host,'close');
  fixture.state.active=false;
  await closed;
  assert.equal((await fetch(fixture.listen(stream))).status,404);
  await reader.cancel().catch(()=>{});
});

test('phone relay fails closed when disabled, polling denies access, PCM is malformed or encoder backpressure exceeds its limit',
  {timeout:15000},async t=>{
  const disabled=await phoneFixture(t,{phoneEnabled:false});
  await refused(disabled.phone(randomUUID()),404);
  const fixture=await phoneFixture(t,{encodePhone:()=>{
    const child=new EventEmitter();
    child.stdin=new Writable({write(){}});
    child.stdout=new PassThrough();
    child.kill=()=>{queueMicrotask(()=>child.emit('close'));return true;};
    queueMicrotask(()=>child.emit('spawn'));
    return child;
  }});
  fixture.state.active=false;
  await once(fixture.phone(randomUUID()),'close');
  fixture.state.active=true;
  for(const bad of ['not PCM',Buffer.alloc(3),Buffer.alloc(48002)]){
    const client=fixture.phone(randomUUID());
    await phoneMessage(client,'ready');
    const closed=once(client,'close');
    client.send(bad);
    await closed;
  }
  const client=fixture.phone(randomUUID());
  await phoneMessage(client,'ready');
  const frame=Buffer.alloc(48000);
  await sendFrame(client,frame);
  await sendFrame(client,frame);
  await wait(500);
  const closed=once(client,'close');
  client.send(frame);
  await closed;
  const fresh=fixture.phone(randomUUID());
  await phoneMessage(fresh,'ready');
  const shutdown=once(fresh,'close');
  fixture.shutdown();
  await shutdown;
});
