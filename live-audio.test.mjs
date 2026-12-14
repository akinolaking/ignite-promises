import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setImmediate as flush } from 'node:timers/promises';
import { createHash, randomUUID } from 'node:crypto';
import { worshipAudio } from './web/live/audio.mjs';
import { inviteQR, toQR } from './web/live/qr.mjs';
import { liveHandler } from './server/modules/live/index.mjs';

test('projected invite is produced locally and matches a known QR matrix',()=>{
  const url='https://app.mypromises.xyz/Promises.html#live=ABC123';
  // Byte mode, M error correction, mask 2, no outer quiet zone.
  assert.equal(createHash('sha256').update(toQR(url,0)).digest('hex'),'6787f44471738bdce93fb3715b334e8643cc99e3701e0aedf737b140cc2a9a18');
  const svg=inviteQR(url);
  assert.ok(svg.includes('viewBox="0 0 41 41"'));
  assert.doesNotMatch(svg,/https?:|script/i);
});

test('unsafe audio envelopes and unnecessary fields never reach storage',async()=>{
  let calls=0;
  const abort=()=>{calls++;throw Error('Should reject before I/O');};
  const handler=liveHandler({connect:abort,authenticate:abort});
  const code='ABC123',stream=randomUUID(),listener=randomUUID(),token=randomUUID();
  const body={code,stream,listener,token,action:'answer'};
  const lines=['v=0','a=fingerprint:sha-256 example','a=ice-ufrag:public','m=audio 9 UDP/TLS/RTP/SAVPF 111','a=recvonly'];
  for(const data of [
    {action:'broadcast',code,stream,owner_id:'self'},
    {action:'listen',code,token,transcript:'private'},
    {action:'listen',code,token,listener},
    {action:'offer',code,stream,listener,sdp:lines.join('\r\n')},
    {...body,sdp:['v=0','a=recvonly'].join('\r\n')},
    {...body,sdp:[...lines,'a=sendrecv'].join('\r\n')},
    {...body,sdp:[...lines,'m=application 9 UDP/DTLS/SCTP webrtc-datachannel'].join('\r\n')},
    {...body,sdp:[...lines,'x'.repeat(16384)].join('\r\n')},
  ]){
    let status;
    await handler({url:'/api/live',method:'POST',headers:{'content-type':'application/json'},body:data},
      {setHeader(){},status(n){status=n;return this;},json(){}});
    assert.equal(status,400);
  }
  assert.equal(calls,0);
});

function setup(t, media, fetch) {
  const {window}=new JSDOM('<div id="host"><section data-live-audio="host"></section></div><div id="guest"><section data-live-audio="guest"></section></div>',{url:'https://promises.test/'});
  const peers=[];
  class Peer {
    constructor() {
      this.iceGatheringState='complete';
      this.connectionState='new';
      peers.push(this);
    }
    addTransceiver(track,options){this.track=track;this.options=options;}
    createOffer(){return {type:'offer',sdp:'a=candidate:offer'};}
    createAnswer(){return {type:'answer',sdp:'a=candidate:answer'};}
    async setLocalDescription(data){
      this.localDescription=data;
      this.signalingState=data.type==='offer'?'have-local-offer':'stable';
    }
    async setRemoteDescription(data){this.remoteDescription=data;}
    close(){this.closed=true;}
  }
  class Stream {
    constructor(tracks){this.tracks=tracks;}
    getAudioTracks(){return this.tracks;}
    getTracks(){return this.tracks;}
  }
  const keys={window,RTCPeerConnection:Peer,Audio:window.Audio,MediaStream:Stream,fetch,navigator:{mediaDevices:{getUserMedia:media}}};
  window.RTCPeerConnection=Peer;
  window.HTMLMediaElement.prototype.play=async function(){this.isPlaying=true;};
  window.HTMLMediaElement.prototype.pause=function(){this.isPlaying=false;};
  for (const [key,value] of Object.entries(keys)) {
    const saved=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(saved)Object.defineProperty(globalThis,key,saved);else delete globalThis[key];});
  }
  t.after(()=>window.close());
  const build=(id,api)=>{
    const app=window.document.getElementById(id);
    const audio=worshipAudio({app,api,button:(act,label)=>'<button data-act="'+act+'">'+label+'</button>'});
    app.firstChild.innerHTML=audio.panel(id==='host');
    return {app,a:audio.actions(()=>'ABC123',()=>id==='host')};
  };
  return {build,peers,window};
}

test('simulated one-way WebRTC flow, guest privacy, mute, release and page cleanup',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let offer, answer, listener, stream;
  const guestCalls=[],hostCalls=[];
  const track={kind:'audio',enabled:true,stop(){this.stopped=true;}};
  const {build,peers,window}=setup(t,async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]}), async(url,options)=>{
    const payload=JSON.parse(options.body);
    guestCalls.push({url,options,payload});
    if(payload.action==='listen') {
      if(!stream)return Response.json({code:'audio_offline'},{status:409});
      listener??=randomUUID();
      return Response.json({listener,stream,offer,rtc:{iceServers:[]}});
    }
    if(payload.action==='answer') answer=payload.sdp;
    if(payload.action==='leaveAudio')listener=null;
    return Response.json({ok:true});
  });
  const host=build('host',async(path,method,payload)=>{
    hostCalls.push({path,method,payload});
    if(payload.action==='broadcast') {
      stream=payload.stream;
      return {stream,limit:5,rtc:{iceServers:[]}};
    }
    if(payload.action==='audience') return {listeners:listener?[{id:listener,answer}]:[]};
    if(payload.action==='offer')offer=payload.sdp;
    return {ok:true};
  });
  const guest=build('guest',()=>{throw Error('must not use authenticated API');});
  await guest.a.liveListen();
  assert.match(guest.app.textContent,/hasn’t started/);
  await host.a.liveMic();
  await guest.a.liveListen();
  for (let i=0;i<5;i++){t.mock.timers.tick(1300);await flush();}
  assert.equal(peers.length,2);
  assert.equal(peers[0].options.direction,'sendonly');
  assert.equal(peers[1].remoteDescription.type,'offer');
  assert.equal(peers[0].remoteDescription.type,'answer');
  await host.a.liveAudioToggle();
  assert.equal(track.enabled,false);
  assert.match(host.app.textContent,/Muted/);
  peers[1].ontrack({track});
  peers[1].connectionState='connected';
  peers[1].onconnectionstatechange();
  assert.equal(guest.app.querySelector('audio').isPlaying,true);
  assert.ok(guestCalls.every(({url,options})=>url==='/api/live'&&options.credentials==='omit'&&!options.headers.Authorization));
  assert.ok(hostCalls.every(({path,method,payload})=>path==='/api/live'&&method==='POST'&&!payload.token));
  guest.a.liveAudioStop();
  assert.equal(listener,null);
  assert.equal(peers[1].closed,true);
  window.dispatchEvent(new window.Event('pagehide'));
  assert.equal(track.stopped,true);
  assert.equal(peers[0].closed,true);
  assert.equal(hostCalls.at(-1).payload.action,'stopAudio');
});

test('leaving while microphone consent is pending releases the late stream',async t=>{
  const pending=Promise.withResolvers();
  let stopped=false,calls=0;
  const {build}=setup(t,()=>pending.promise,()=>{});
  const host=build('host',()=>{calls++;});
  const task=host.a.liveMic();
  host.a.liveAudioStop();
  const tracks=[{stop:()=>{stopped=true;}}];
  pending.resolve({getTracks:()=>tracks,getAudioTracks:()=>tracks});
  await task;
  assert.equal(stopped,true);
  assert.equal(calls,0);
});

test('licensed worship set requires consent, keeps one stream and releases every local file URL',async t=>{
  const {build,window}=setup(t,()=>{throw Error('no microphone');},()=>{});
  let stopped=false,monitor=false,closed=false;
  const calls=[],revoked=[];
  class Context {
    createMediaStreamDestination(){
      return {stream:{getTracks:()=>[{stop(){stopped=true;}}]}};
    }
    createMediaElementSource(){return {connect(){}};}
    createGain(){return {connect(){monitor=true;},disconnect(){monitor=false;}};}
    async resume(){}
    async close(){closed=true;}
  }
  const before=Object.getOwnPropertyDescriptor(globalThis,'AudioContext');
  Object.defineProperty(globalThis,'AudioContext',{value:Context,configurable:true});
  t.after(()=>before?Object.defineProperty(globalThis,'AudioContext',before):delete globalThis.AudioContext);
  t.mock.method(URL,'createObjectURL',file=>'blob:'+file.name);
  t.mock.method(URL,'revokeObjectURL',url=>revoked.push(url));
  const host=build('host',async(_path,_method,data)=>{
    calls.push(data);
    if(data.action==='broadcast')return {stream:data.stream,limit:5,rtc:{iceServers:[]}};
    return {listeners:[]};
  });
  const files=['Faith.mp3','<img>.mp3'].map(name=>new window.File(['recording'],name,{type:'audio/mpeg'}));
  Object.defineProperty(host.app.querySelector('[data-recording]'),'files',{value:files});
  await host.a.liveFile();
  assert.match(host.app.textContent,/Confirm you have permission/);
  assert.deepEqual(calls,[]);
  host.app.querySelector('[data-rights]').checked=true;
  host.app.querySelector('[data-monitor]').checked=true;
  await host.a.liveFile();
  assert.equal(monitor,true);
  assert.match(host.app.textContent,/1 of 2 · Faith/);
  await host.a.liveNext();
  assert.match(host.app.textContent,/2 of 2 · <img>/);
  assert.equal(host.app.querySelector('img'),null);
  host.a.liveAudioStop();
  assert.deepEqual(calls.map(c=>c.action),['broadcast','audience','stopAudio']);
  assert.ok(calls.every(c=>c.stream===calls[0].stream));
  assert.ok(!JSON.stringify(calls).includes('mp3'));
  assert.deepEqual(revoked,['blob:Faith.mp3','blob:<img>.mp3']);
  assert.ok(stopped&&closed&&!monitor);
});

test('an original instrumental renders a local PCM loop without remote assets',async()=>{
  const {instrumental}=await import('./web/live/studio.mjs');
  const file=instrumental('rest',60);
  const wave=Buffer.from(await file.arrayBuffer());
  assert.equal(wave.toString('ascii',0,4),'RIFF');
  assert.equal(wave.toString('ascii',8,12),'WAVE');
  assert.equal(wave.readUInt32LE(24),22050);
  assert.equal(wave.readUInt32LE(40),16*22050*2);
  assert.ok(wave.subarray(44).some(byte=>byte!==0));
  assert.throws(()=>instrumental('unapproved',60));
  assert.throws(()=>instrumental('rest',0));
});

test('the worship studio supports reordering, track-specific permission, expiry and local-only preparation',async t=>{
  const {studio}=await import('./web/live/studio.mjs');
  const dom=new JSDOM('<main></main>'),app=dom.window.document.querySelector('main');
  t.after(()=>dom.window.close());
  const desk=studio({app,button:(k,v)=>'<button>'+v+'</button>',say:()=>{},active:()=>false});
  app.innerHTML=desk.markup();desk.mount();
  const input=app.querySelector('[data-recording]');
  Object.defineProperty(input,'files',{value:['A','B'].map(k=>new dom.window.File([k],k+'.mp3',{type:'audio/mpeg'}))});
  input.dispatchEvent(new dom.window.Event('change'));
  assert.equal(desk.prepare(),undefined);
  desk.actions.liveMoveDown('0');
  assert.match(app.querySelector('[data-set-list] b').textContent,/B.mp3/);
  const permit=app.querySelectorAll('[data-permit]');
  permit[0].click();assert.equal(desk.prepare(),undefined);
  permit[1].click();
  const date=app.querySelector('[data-until]');
  date.value='2020-10-10T10:00';date.dispatchEvent(new dom.window.Event('change'));
  assert.equal(desk.prepare(),undefined);
  date.value='';date.dispatchEvent(new dom.window.Event('change'));
  app.querySelector('[data-local-only]').checked=true;
  const set=desk.prepare();
  assert.equal(set.local,true);assert.equal(set.monitor,true);
  assert.deepEqual(set.files.map(f=>f.name),['B.mp3','A.mp3']);
  desk.actions.liveRemoveTrack('0');assert.equal(desk.prepare().files.length,1);
  desk.reset();
});
