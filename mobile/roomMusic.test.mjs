import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { spawnSync } from 'node:child_process';
import WebSocket from 'ws';
import { createRelayServer } from '../services/live-relay/server.mjs';
import { createRelay } from '../server/modules/live/relay.mjs';
import { instrumental } from '../web/live/studio.mjs';
import { scoreRate } from '../modules/live/index.mjs';
import { phonePcm } from './phonePcm.mjs';
import { createMusicDeck,scoreFeed } from './roomMusic.mjs';

const code='PX2109';
const room={code,phoneRelayAvailable:true};
const secret=randomBytes(32).toString('hex');
const grants=createRelay({LIVE_RELAY_KEY:secret,LIVE_PHONE_RELAY_ENABLED:'true'});
const next=()=>new Promise(resolve=>setImmediate(resolve));
function harness(t,extra={}){
  const calls=[],events=[],sockets=[],scores=[],disposed=[];
  let callback,foreground=true,authorised=true;
  const player={playing:false,isLoaded:true,isBuffering:false,currentTime:0,
    addListener(name,fn){
      assert.equal(name,'playbackStatusUpdate');callback=fn;
      return {remove:()=>{callback=null;}};
    },
    play(){this.playing=true;callback(this);},
    pause(){this.playing=false;callback(this);}
  };
  class Socket{
    constructor(url,protocols,opts){
      this.url=url;this.headers=opts.headers;this.frames=[];sockets.push(this);
    }
    emit(type){this.onmessage?.({data:JSON.stringify({type})});}
    send(frame){this.frames.push(frame);}
    close(){this.closed=true;}
  }
  const deck=createMusicDeck({load:async wave=>{
    scores.push(wave);
    return {player,dispose(){disposed.push(wave);player.playing=false;}};
  },foreground:()=>foreground,Socket,yieldBatch:async()=>{},...extra});
  t.after(()=>deck.stop());
  const api=async (path,method,body)=>{
    calls.push(body);
    assert.equal(path,'/api/live');assert.equal(method,'POST');
    if(body.action==='openRelay')return grants.phonePublisher(code,randomUUID());
    assert.equal(body.action,'closeRelay');
    return {cleared:true};
  };
  const owner={};
  const start=changes=>deck.publish({owner,room,host:true,licensed:true,api,authorised:()=>authorised,
    onStatus:status=>events.push(status),...changes});
  return {deck,player,owner,start,calls,events,sockets,scores,disposed,
    background:()=>{foreground=false;},revoke:()=>{authorised=false;}};
}

test('a private loop uses exactly the web score, retains the native position and never asks for a relay',async t=>{
  const h=harness(t),{deck,player}=h;
  assert.equal(deck.snapshot().title,'Still waters');
  assert.equal(deck.select('spotify',60),false);
  assert.equal(deck.select('still',140),false);
  assert.equal(deck.select('rise',72),true);
  await deck.play();
  assert.equal(player.loop,true);
  assert.deepEqual(h.scores[0],await instrumental('rise',72).arrayBuffer());
  player.currentTime=7.9;
  deck.pause();
  assert.equal(deck.snapshot().playing,false);
  await deck.play();
  assert.equal(deck.snapshot().position,7.9);
  assert.equal(h.scores.length,1);
  assert.deepEqual(h.calls,[]);
  assert.equal(deck.select('rest',84),true);
  assert.equal(h.disposed.length,1);
  assert.equal(deck.snapshot().position,0);
});

test('100 ms mono frames are contiguous through the loop boundary and follow the playhead',async()=>{
  const wave=await instrumental('still',60).arrayBuffer();
  const head=15.96,pull=scoreFeed(wave),bytes=new Uint8Array(scoreRate*.2);
  const at=44+Math.round(head*scoreRate)*2;
  bytes.set(new Uint8Array(wave,at));
  bytes.set(new Uint8Array(wave,44,bytes.length-wave.byteLength+at),wave.byteLength-at);
  const frame=pull(head);
  assert.equal(frame.byteLength,9600);
  assert.deepEqual(frame,phonePcm()({data:bytes.buffer,sampleRate:scoreRate,channels:1}));
  assert.equal(pull(.01),null);
  assert.equal(pull(.061).byteLength,9600);
  assert.throws(()=>pull(8),/moved/);
  assert.throws(()=>pull(NaN),/position/);
});

test('only an eligible foreground host can publish a playing, original score',async t=>{
  const {deck,start,calls,background}=harness(t);
  assert.equal(await start(),false);
  await deck.play();
  for(const changes of [{host:false},{licensed:false},{room:{...room,ended:true}},
    {room:{...room,scheduled:true}},{room:{...room,relayActive:true}},
    {room:{...room,phoneRelayAvailable:false}},{authorised:()=>false}]){
    assert.equal(await start(changes),false);
  }
  background();assert.equal(await start(),false);
  assert.deepEqual(calls,[]);
});

test('a delayed grant starts on the audible sample, requires onAir, drops on pause and never auto-resumes',async t=>{
  const {deck,player,start,calls,scores,events,sockets}=harness(t);
  await deck.play();player.currentTime=2;
  await start();
  assert.equal(await start(),false);
  assert.equal(deck.select('rest'),false);
  const socket=sockets[0];
  assert.match(socket.headers.Authorization,/^Basic /);
  assert.equal(new URL(socket.url).search,'');
  assert.deepEqual(calls,[{action:'openRelay',code,licensed:true,mode:'phone'}]);
  player.currentTime=6.25;
  assert.equal(socket.frames.length,0);
  socket.emit('ready');socket.emit('ack');
  assert.deepEqual(socket.frames[0],scoreFeed(scores[0])(6.25));
  assert.equal(deck.snapshot().phase,'starting');
  socket.emit('onAir');assert.equal(deck.snapshot().phase,'live');
  deck.pause();await next();
  assert.deepEqual(events,['starting','live','idle']);
  assert.ok(socket.closed);
  assert.deepEqual(calls[1],{action:'closeRelay',code,stream:socket.url.split('/').pop().slice(0,-4)});
  await deck.play();
  assert.equal(sockets.length,1);assert.equal(player.currentTime,6.25);
});

test('a cancelled opening is drained without transmitting or leaking the new stream',async t=>{
  const {deck,owner,start,sockets}=harness(t);
  await deck.play();
  const pending=Promise.withResolvers(),closed=[],id=randomUUID();
  const opening=start({api:async(_,method,body)=>{
    if(body.action==='openRelay')return pending.promise;
    closed.push(body);return {cleared:true};
  }});
  deck.stopSharing(owner);
  pending.resolve(grants.phonePublisher(code,id));
  assert.equal(await opening,false);await next();
  assert.deepEqual(closed,[{action:'closeRelay',code,stream:id}]);
  assert.equal(sockets.length,0);assert.equal(deck.snapshot().playing,true);
});

test('denied grants, malformed credentials and cancellation during a failed request never open a socket',async t=>{
  const {deck,owner,start,sockets}=harness(t);
  let lost=0;await deck.play();
  assert.equal(await start({api:async()=>{throw Object.assign(Error(),{status:403});},onDenied:()=>lost++}),false);
  assert.equal(lost,1);
  assert.equal(await start({api:async()=>({...grants.phonePublisher(code,randomUUID()),url:'wss://bad.invalid'})}),false);
  const pending=Promise.withResolvers(),started=Promise.withResolvers();
  const opening=start({api:()=>{started.resolve();return pending.promise;}});
  await started.promise;
  deck.stopSharing(owner);
  pending.reject(Error('late rejection'));
  assert.equal(await opening,false);await next();
  assert.deepEqual(sockets,[]);assert.equal(deck.snapshot().broadcasting,false);
});

test('source loss, owner revocation and backgrounding close the live connection even without a UI rerender',async t=>{
  const {deck,start,sockets,player,calls,revoke,background}=harness(t);
  await deck.play();
  await start();
  sockets[0].emit('ready');sockets[0].emit('onAir');sockets[0].onerror();
  await next();
  assert.equal(deck.snapshot().broadcasting,false);
  await start();
  sockets[1].emit('ready');sockets[1].emit('onAir');
  revoke();await wait(125);
  assert.ok(sockets[1].closed);
  await start({authorised:()=>true});
  sockets[2].emit('ready');sockets[2].emit('onAir');
  background();await wait(125);
  assert.ok(sockets[2].closed);
  assert.equal(calls.filter(c=>c.action==='closeRelay').length,3);
  assert.equal(player.playing,true);
});

test('stopping while the file is being written disposes the late player without starting it',async t=>{
  const loading=Promise.withResolvers(),started=Promise.withResolvers();
  const {deck,player}=harness(t,{load:()=>{started.resolve();return loading.promise;}});
  let disposed=0;
  const playing=deck.play();
  await started.promise;deck.stop();
  loading.resolve({player,dispose:()=>disposed++});
  await playing;
  assert.equal(disposed,1);
  assert.equal(player.playing,false);
  assert.equal(deck.snapshot().loading,false);
});

test('real local relay accepts signed PCM, encodes MP3 and delivers audible samples to a ticketed listener',
  {timeout:15000,skip:spawnSync('ffmpeg',['-version']).status!==0?'ffmpeg unavailable':false},async t=>{
  const server=createRelayServer({key:secret,environment:'production',phoneEnabled:true,fetcher:async(_,request)=>{
    const {code,stream,token}=JSON.parse(request.body);
    assert.ok(grants.probe(code,stream,token));
    return Response.json({active:true,revoked:[]});
  }});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const host='127.0.0.1:'+server.address().port;
  t.after(()=>server.shutdown());
  let stream;
  class LocalSocket extends WebSocket{
    constructor(url,protocols,options){
      const path=new URL(url).pathname;
      stream=path.split('/').pop().slice(0,-4);
      super('ws://'+host+path,protocols,options);
    }
  }
  const {deck,start,player,owner}=harness(t,{Socket:LocalSocket});
  await deck.play();
  const since=performance.now();
  Object.defineProperty(player,'currentTime',{get:()=>1+(performance.now()-since)/1000});
  assert.equal(await start(),true);
  const until=Date.now()+5000;
  while(deck.snapshot().phase==='starting'&&Date.now()<until)await wait(30);
  assert.equal(deck.snapshot().phase,'live');
  const link=new URL(grants.listener(code,stream,randomUUID()));
  const res=await fetch('http://'+host+link.pathname+link.search,{signal:AbortSignal.timeout(4000)});
  assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'audio/mpeg');
  const chunks=[];let bytes=0;
  for await(const value of res.body){chunks.push(value);bytes+=value.length;if(bytes>3200)break;}
  deck.stopSharing(owner);await next();
  const result=spawnSync('ffmpeg',['-v','error','-f','mp3','-i','pipe:0','-f','s16le','-ac','1','pipe:1'],
    {input:Buffer.concat(chunks),timeout:4000});
  assert.equal(result.status,0,result.stderr?.toString());
  assert.ok(result.stdout.length>15000);
  assert.ok(result.stdout.some(byte=>byte!==0));
});
