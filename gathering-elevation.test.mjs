import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {createRelayServer} from './services/live-relay/server.mjs';
import {createRelay,grant,verify} from './server/modules/live/relay.mjs';
import {browserRelayTarget,nativeRelayTarget,relayMount} from './modules/live/index.mjs';
import {phoneGrant,phonePublisher} from './mobile/phonePcm.mjs';
import {gatheringEditions,gatheringPassage,gatheringPassageId,gatheringPassageSearch} from './modules/scripture/gathering.mjs';
import {liveHandler} from './server/modules/live/index.mjs';
import {createPcmReader,createVoiceQueue,level,mixStudioFrame,moveRecording,reopenSet,rightsExpiry,rightsValid,saveSet,studioFrameBytes,validateRecording} from './mobile/studioAudio.mjs';

test('all independently redistributable editions resolve canonical passages and retain attribution',()=>{
  assert.deepEqual(gatheringEditions.map(e=>e.id).sort(),['BSB','FBV','LSV','WEB']);
  for(const {id} of gatheringEditions){
    const key=gatheringPassageId(id,'JHN',3,16,18);
    assert.equal(key,'scripture:'+id+':JHN:3:16:18');
    const result=gatheringPassage(key);
    assert.equal(result.ref,'John 3:16–18');
    assert.equal(result.edition,id);
    assert.ok(result.verse.length>100&&result.attribution.length>15);
    assert.deepEqual(gatheringPassageSearch('John 3:16-18',id),[result]);
    assert.ok(gatheringPassageSearch('Genesis 1:1',id).length===1);
    assert.equal(gatheringPassageId(id,'JHN',3,1,30),null);
    assert.equal(gatheringPassageId(id,'JHN',3,900),null);
  }
  assert.equal(gatheringPassage('scripture:NKJV:JHN:3:16:18'),null);
  assert.equal(gatheringPassage('scripture:BSB:JHN:03:16:18'),null);
  assert.equal(gatheringPassage('scripture:BSB:BAD:3:16:18'),null);
  assert.equal(gatheringPassage('scripture:BSB:JHN:3:16:15'),null);
  assert.equal(gatheringPassageSearch('not a reference','NKJV').length,0);
});

test('server gate off rejects custom IDs before storage; gate on validates and never accepts caller text',async()=>{
  let calls=0;const reject=()=>{calls++;throw Error('unexpected call')};
  const payload={action:'create',title:'Test',requestId:randomUUID(),moodId:'scripture:BSB:JHN:3:16:18'};
  async function request(handler,body){
    let status,result;
    await handler({url:'/api/live',method:'POST',headers:{'content-type':'application/json'},body},
      {setHeader(){},status(code){status=code;return this},json(data){result=data}});
    return {status,result};
  }
  const off=liveHandler({connect:reject,authenticate:reject,env:{}});
  assert.equal((await request(off,payload)).status,400);
  assert.equal(calls,0);
  const on=liveHandler({connect:reject,authenticate:reject,env:{PROMISES_GATHERINGS_V2:'true'}});
  for(const body of [{...payload,moodId:'scripture:NKJV:JHN:3:16:18'},{...payload,moodId:'scripture:BSB:JHN:3:16:88'},
      {...payload,moodId:'scripture:BSB:JHN:3:99:100'},{...payload,verse:'fake text'}]){
    assert.equal((await request(on,body)).status,400);
  }
  assert.equal(calls,0);
});

const samples=(value,count=studioFrameBytes/2)=>{
  const buffer=new ArrayBuffer(count*2),view=new DataView(buffer);
  for(let i=0;i<count;i++)view.setInt16(2*i,value,true);
  return buffer;
};
test('mixed PCM contains no muted microphone samples; independent gains, ducking and saturation',()=>{
  const voice=samples(12000),music=samples(11000);
  const muted=mixStudioFrame({voice,music,muted:true,voiceGain:1,musicGain:1});
  assert.equal(muted.voiceLevel,0);
  assert.equal(new DataView(muted.data).getInt16(0,true),11000);
  assert.equal(muted.data.byteLength,studioFrameBytes);
  const mix=mixStudioFrame({voice,music,muted:false,voiceGain:1,musicGain:1,duck:false});
  assert.equal(new DataView(mix.data).getInt16(0,true),23000);
  const duck=mixStudioFrame({voice,music,muted:false,voiceGain:1,musicGain:1,duck:true});
  assert.ok(duck.duckGain<1);
  assert.ok(new DataView(duck.data).getInt16(0,true)<23000);
  assert.equal(new DataView(mixStudioFrame({voice:samples(30000),music:samples(30000),muted:false,duck:false}).data).getInt16(0,true),32767);
  assert.equal(level(samples(0)),0);
  const queue=createVoiceQueue();queue.append(voice);queue.clear();
  assert.equal(level(queue.take()),0,'muting discards queued samples');
  queue.append(samples(4000,24000));
  assert.equal(level(queue.take()),4000/32768);
});

test('decoded source streams in bounded 100ms frames, resamples, stops and closes',()=>{
  const data=new Uint8Array(samples(4400,44100));let position=0,closed=0;
  const reader=createPcmReader({sampleRate:44100,byteLength:data.length,
    read(n){const next=data.slice(position,position+n);position+=n;return next;},close(){closed++;}});
  const frames=[];
  let frame;while((frame=reader.next()))frames.push(frame);
  assert.equal(frames.length,10);
  assert.ok(frames.every(row=>row.byteLength===studioFrameBytes));
  assert.equal(frames[0].byteLength,9600);
  assert.equal(new DataView(frames[0]).getInt16(0,true),4400);
  reader.close();assert.equal(closed,1);assert.equal(reader.next(),null);
});

test('user-selected file set ordering, save/reopen and permission expiration',()=>{
  const a=validateRecording({name:'A.wav',uri:'file:///cache/A.wav',size:400,mimeType:'audio/wav'});
  const b=validateRecording({name:'B.mp3',uri:'file:///cache/B.mp3',size:500,mimeType:'audio/mpeg'});
  assert.throws(()=>validateRecording({name:'bad.mp3',uri:'https://remote.invalid/test',size:20}));
  assert.throws(()=>validateRecording({...b,size:300*1024*1024}));
  assert.deepEqual(moveRecording([a,b],1,-1),[b,a]);
  const saved=saveSet([b,a]);
  assert.doesNotMatch(saved,/file:|allowed|until/);
  const reopened=reopenSet(saved,[{...a,allowed:true,until:'2100-01-01 12:00'},{...b,allowed:true,until:''}]);
  assert.deepEqual(reopened,[b,a]);
  assert.throws(()=>reopenSet(saved,[a]));
  assert.throws(()=>reopenSet(JSON.stringify([{name:a.name,size:a.size},{name:a.name,size:a.size}]),[a]));
  assert.equal(rightsValid(a),false);
  assert.equal(rightsValid({...a,allowed:true}),true);
  assert.equal(rightsValid({...a,allowed:true,until:'2025-01-01 12:00'}),false);
  assert.ok(Number.isNaN(rightsExpiry('2026-02-31 12:00')));
  assert.equal(rightsValid({...a,allowed:true,until:'2099-01-01 12:00'}),true);
});

test('new native mixer sends PCM through the real publisher, signed local relay and FFmpeg to an admitted MP3 listener',{timeout:15000},async t=>{
  const key=randomBytes(32).toString('hex'),code='MIX123',stream=randomUUID(),visitor=randomUUID();
  let active=true,probeCount=0;
  const relay=createRelayServer({key,environment:'test',phoneEnabled:true,phoneCapacity:1,fetcher:async(url,options)=>{
    const body=JSON.parse(options.body);
    assert.equal(body.action,'relayProbe');
    assert.equal(verify(key,'probe',code,stream,body.token,Date.now(),'test'),'-');
    assert.equal(url,'https://ignite-promises-testing.vercel.app/v1/live');
    probeCount++;
    return Response.json({active,revoked:[]});
  }});
  relay.listen(0,'127.0.0.1');await once(relay,'listening');
  t.after(()=>{relay.shutdown();relay.close();relay.closeAllConnections();});
  const origin='127.0.0.1:'+relay.address().port+'/v1/'+code+'/'+stream;
  const rejected=new WebSocket('ws://'+origin+'.pcm',{headers:{Authorization:'Basic '+Buffer.from('source:'+grant(key,'phone',code,stream)).toString('base64')}});
  rejected.on('error',()=>{});
  const [,denied]=await once(rejected,'unexpected-response');assert.equal(denied.statusCode,403);denied.resume();
  const access=phoneGrant({code,url:'wss://media-testing.mypromises.xyz/v1/'+code+'/'+stream+'.pcm',password:grant(key,'phone',code,stream,'-',Date.now(),'test')},code,'test');
  // Route the client's normal WSS constructor to the test-only loopback
  // listener. The actual frame window, signed credentials and MP3 path run.
  let ready=false,heard=false,closed=false,announcements=0;
  class LoopSocket extends WebSocket{constructor(_url,protocols,options){super('ws://'+origin+'.pcm',protocols,options);}}
  const publisher=phonePublisher(access,{Socket:LoopSocket,onReady:()=>{ready=true},onAudio:()=>{heard=true;announcements++},onClose:()=>{closed=true}});
  t.after(()=>publisher.close());
  for(let attempt=0;attempt<50&&!ready;attempt++)await wait(50);
  assert.equal(ready,true);
  const tone=(frequency)=>{const buffer=new ArrayBuffer(studioFrameBytes),v=new DataView(buffer);for(let i=0;i<studioFrameBytes/2;i++)v.setInt16(i*2,Math.round(Math.sin(i*frequency*2*Math.PI/48000)*4000),true);return buffer};
  const voice=tone(440),music=tone(230);
  const sendFrame=()=>publisher.send(mixStudioFrame({voice,music,muted:false,duck:true,musicGain:.6}).data);
  for(let n=0;n<20&&!heard;n++){sendFrame();await wait(100);}
  assert.equal(heard,true);assert.equal(announcements,1);
  // Listener tickets and host keys are temporary fixtures used only locally.
  assert.equal((await fetch('http://'+origin+'.mp3?ticket=bad')).status,403);
  const playback=await fetch('http://'+origin+'.mp3?ticket='+grant(key,'listen',code,stream,visitor,Date.now(),'test'));
  assert.equal(playback.status,200);assert.equal(playback.headers.get('content-type'),'audio/mpeg');
  const reader=playback.body.getReader();
  for(let n=0;n<4;n++){sendFrame();await wait(100);}
  const frame=Buffer.from((await reader.read()).value);
  assert.ok(frame.length>=24&&frame[0]===255&&(frame[1]&224)===224,'actual encoded MPEG bytes arrived');
  active=false;
  // Revocation is observed by the unchanged relay lease probe.
  for(let n=0;n<65&&!closed;n++){sendFrame();await wait(100);}
  assert.equal(closed,true);assert.ok(probeCount>=2);
  assert.equal((await fetch('http://'+origin+'.mp3?ticket='+grant(key,'listen',code,stream,randomUUID(),Date.now(),'test'))).status,404);
  await reader.cancel().catch(()=>{});
});

test('isolated test grants require exact project, deployment and database; origin and MAC cannot cross environments',()=>{
  const key=randomBytes(32).toString('hex'),code='STG123',stream=randomUUID(),visitor=randomUUID();
  const plain={LIVE_RELAY_KEY:key,LIVE_PHONE_RELAY_ENABLED:'true'};
  const prod=createRelay(plain);
  assert.equal(new URL(prod.publisher(code,stream).url).hostname,'media.mypromises.xyz');
  const old=prod.phonePublisher(code,stream);
  assert.equal(phoneGrant(old,code).stream,stream);
  const testEnv={...plain,LIVE_RELAY_ENV:'test',VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_tmpdz7K6wMb7018FhHJ84eKOAO4b',
    VERCEL_PROJECT_PRODUCTION_URL:'ignite-promises-testing.vercel.app',NEON_PROJECT_ID:'rough-queen-87958143',CLERK_PUBLISHABLE_KEY:'pk_test_fixture',CLERK_SECRET_KEY:'sk_test_fixture'};
  for(const bad of [{...plain,LIVE_RELAY_ENV:'test'},{...testEnv,VERCEL_ENV:'preview'},{...testEnv,VERCEL_PROJECT_ID:'other'},
    {...testEnv,VERCEL_PROJECT_PRODUCTION_URL:'other.invalid'},{...testEnv,NEON_PROJECT_ID:'production'},
    {...testEnv,CLERK_PUBLISHABLE_KEY:'pk_live_fixture'},{...testEnv,CLERK_SECRET_KEY:'sk_live_fixture'},{...testEnv,LIVE_RELAY_ENV:'production'},{...testEnv,LIVE_RELAY_ENV:undefined},
    {...plain,LIVE_RELAY_ENV:'https://arbitrary.invalid'}]){
    assert.equal(createRelay(bad),null);
  }
  const isolated=createRelay(testEnv),phone=isolated.phonePublisher(code,stream);
  assert.equal(new URL(phone.url).hostname,'media-testing.mypromises.xyz');
  assert.equal(phoneGrant(phone,code,'test').stream,stream);
  assert.throws(()=>phoneGrant(phone,code),/Invalid/);assert.throws(()=>phoneGrant(old,code,'test'),/Invalid/);
  assert.equal(verify(key,'phone',code,stream,old.password,Date.now(),'test'),null);
  assert.equal(verify(key,'phone',code,stream,phone.password),null);
  assert.equal(verify(key,'phone',code,stream,phone.password,Date.now(),'test'),'-');
  for(const [target,service] of [['production',prod],['test',isolated]]){
    const other=target==='production'?'test':'production',publish=service.publisher(code,stream).url,play=service.listener(code,stream,visitor);
    assert.equal(relayMount(publish,code,'publish',target),stream);
    assert.equal(relayMount(play,code,'listen',target),stream);
    assert.equal(relayMount(publish,code,'publish',other),null);
    assert.equal(relayMount(play,code,'listen',other),null);
    assert.equal(relayMount(play+'&redirect=evil',code,'listen',target),null);
    assert.equal(relayMount(publish+'\n',code,'publish',target),null);
    assert.equal(relayMount(publish.replace('/v1/'+code+'/','/v1/WRONG1/'),code,'publish',target),null);
  }
  assert.equal(browserRelayTarget('ignite-promises-testing.vercel.app'),'test');
  assert.equal(browserRelayTarget('ignite-promises-testing.vercel.app.evil.invalid'),'production');
  assert.equal(nativeRelayTarget('https://ignite-promises-testing.vercel.app','testing'),'test');
  assert.equal(nativeRelayTarget('https://ignite-promises-testing.vercel.app','production'),null);
  assert.equal(nativeRelayTarget('https://api.mypromises.xyz','testing'),null);
  assert.equal(nativeRelayTarget('https://api.mypromises.xyz','production'),'production');
  assert.equal(nativeRelayTarget('https://other.invalid','production'),null);
});

test('the deployment CSP has exactly one environment-specific media origin and retains the global non-media security headers',async()=>{
  const {readFile}=await import('node:fs/promises');
  const conf=JSON.parse(await readFile(new URL('./vercel.json',import.meta.url),'utf8'));
  const rules=conf.headers.filter(row=>row.headers.some(h=>h.key==='Content-Security-Policy'));
  assert.equal(rules.length,2);
  const accepts=(rule,hostname)=>(rule.has||[]).every(x=>x.type==='host'&&new RegExp(x.value).test(hostname))&&
    (rule.missing||[]).every(x=>x.type==='host'&&!new RegExp(x.value).test(hostname));
  for(const [host,allowed,denied] of [['ignite-promises-testing.vercel.app','https://media-testing.mypromises.xyz','https://media.mypromises.xyz'],
    ['mypromises.xyz','https://media.mypromises.xyz','https://media-testing.mypromises.xyz'],
    ['ignite-promises-testing.vercel.app.invalid','https://media.mypromises.xyz','https://media-testing.mypromises.xyz']]){
    const matched=rules.filter(rule=>accepts(rule,host));assert.equal(matched.length,1);
    const policy=matched[0].headers.find(h=>h.key==='Content-Security-Policy').value;
    assert.ok(policy.includes(allowed)&&!policy.includes(denied));
  }
  const global=conf.headers.find(rule=>rule.source==='/(.*)'&&!rule.has&&!rule.missing);
  assert.ok(global.headers.some(h=>h.key==='X-Content-Type-Options'));
  assert.ok(global.headers.some(h=>h.key==='Permissions-Policy'));
});

test('phone renewal signal invokes gated handler without treating rotation as connection failure',()=>{
  const stream=randomUUID(),code='ABC123',events=[];let socket;
  class Socket{constructor(){socket=this;}send(){}close(){events.push('closed');}emit(type){this.onmessage?.({data:JSON.stringify({type})});}}
  const grant=phoneGrant({code,url:'wss://media-testing.mypromises.xyz/v1/'+code+'/'+stream+'.pcm',password:'-.1790000000.'+'a'.repeat(43)},code,'test');
  const publisher=phonePublisher(grant,{Socket,onReady:()=>events.push('ready'),onAudio:()=>events.push('air'),onClose:()=>events.push('failed'),onRenew:()=>events.push('renew')});
  socket.emit('ready');publisher.send(new ArrayBuffer(9600));socket.emit('ack');socket.emit('onAir');socket.emit('renew');
  assert.deepEqual(events,['ready','air','closed','renew']);
});

test('production distributed renewal requires exact production API, production DB/runtime role, live Clerk and deliberate flags',()=>{
  const env={LIVE_RELAY_KEY:'a'.repeat(64),LIVE_PHONE_RELAY_ENABLED:'true',LIVE_RELAY_ENV:'production',
    VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_6qKsWAFTiH3G1nUNEvK6qFQudtTk',APP_ORIGIN:'https://app.mypromises.xyz',
    NEON_PROJECT_ID:'wild-poetry-04002777',DATABASE_URL:'postgresql://promises_runtime:fixture@ep-green-recipe-bj64oxqj-pooler.c-2.eu-west-2.aws.neon.tech/neondb',
    CLERK_PUBLISHABLE_KEY:'pk_live_fixture',CLERK_SECRET_KEY:'sk_live_fixture',PROMISES_VERCEL_RELAY_RESUME:'true'};
  assert.equal(createRelay(env).renewPhone,false);
  const enabled={...env,PROMISES_VERCEL_RELAY_PRODUCTION:'true'};
  assert.equal(createRelay(enabled).renewPhone,true);
  const marker={...enabled,VERCEL_PROJECT_ID:undefined,PROMISES_PRODUCTION_PROJECT_BINDING:enabled.VERCEL_PROJECT_ID};
  assert.equal(createRelay(marker).renewPhone,true);
  assert.equal(createRelay({...marker,VERCEL_PROJECT_ID:'other'}),null);
  assert.equal(createRelay({...marker,PROMISES_PRODUCTION_PROJECT_BINDING:undefined}),null);
  assert.equal(createRelay({...marker,DATABASE_URL:'postgresql://promises_runtime:fixture@ep-wrong.neon.tech/neondb'}),null);
  for(const changes of [{VERCEL_PROJECT_ID:'other'},{VERCEL_ENV:'preview'},{NEON_PROJECT_ID:'rough-queen-87958143'},
    {NEON_PROJECT_ID:''},{DATABASE_URL:'postgresql://admin:fixture@fixture.neon.tech/app'},
    {APP_ORIGIN:'https://ignite-promises-testing.vercel.app'},{CLERK_SECRET_KEY:'sk_test_fixture'},
    {CLERK_PUBLISHABLE_KEY:'pk_test_fixture'},{LIVE_RELAY_ENV:undefined}]){
    assert.equal(createRelay({...enabled,...changes}),null);
  }
});
