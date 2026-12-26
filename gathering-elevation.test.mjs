import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {createRelayServer} from './services/live-relay/server.mjs';
import {grant,verify} from './server/modules/live/relay.mjs';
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
    assert.equal(verify(key,'probe',code,stream,body.token),'-');
    assert.equal(url,'https://ignite-promises-testing.vercel.app/v1/live');
    probeCount++;
    return Response.json({active,revoked:[]});
  }});
  relay.listen(0,'127.0.0.1');await once(relay,'listening');
  t.after(()=>{relay.shutdown();relay.close();relay.closeAllConnections();});
  const origin='127.0.0.1:'+relay.address().port+'/v1/'+code+'/'+stream;
  const access=phoneGrant({code,url:'wss://media.mypromises.xyz/v1/'+code+'/'+stream+'.pcm',password:grant(key,'phone',code,stream)},code);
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
  const playback=await fetch('http://'+origin+'.mp3?ticket='+grant(key,'listen',code,stream,visitor));
  assert.equal(playback.status,200);assert.equal(playback.headers.get('content-type'),'audio/mpeg');
  const reader=playback.body.getReader();
  for(let n=0;n<4;n++){sendFrame();await wait(100);}
  const frame=Buffer.from((await reader.read()).value);
  assert.ok(frame.length>=24&&frame[0]===255&&(frame[1]&224)===224,'actual encoded MPEG bytes arrived');
  active=false;
  // Revocation is observed by the unchanged relay lease probe.
  for(let n=0;n<65&&!closed;n++){sendFrame();await wait(100);}
  assert.equal(closed,true);assert.ok(probeCount>=2);
  assert.equal((await fetch('http://'+origin+'.mp3?ticket='+grant(key,'listen',code,stream,randomUUID()))).status,404);
  await reader.cancel().catch(()=>{});
});
