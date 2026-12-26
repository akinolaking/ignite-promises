const test=require('node:test');
const assert=require('node:assert/strict');
const { act }=require('react-test-renderer');
const { mount }=require('./harness.cjs');
const { phoneGrant,phonePcm,phonePublisher }=require('../../mobile/phonePcm.mjs');

const code='AB1234', id='abcdef01-2345-6789-aaaa-bbbbbbbbbbbb';
const grant=phoneGrant({code,url:`wss://media.mypromises.xyz/v1/${code}/${id}.pcm`,password:`-.1234567890.${'x'.repeat(43)}`},code);
class Socket {
  static made=[];
  constructor(url,protocols,options){
    this.url=url;this.options=options;this.sent=[];this.closed=false;
    Socket.made.push(this);
  }
  send(frame){this.sent.push(frame);}
  close(){this.closed=true;}
  emit(type){this.onmessage?.({data:JSON.stringify({type})});}
}

const audio=(rate,values)=>({data:Int16Array.from(values).buffer,channels:1,sampleRate:rate});
test('phone microphone refuses wrong origins, preserves fallback PCM duration and limits unacknowledged frames',()=>{
  assert.throws(()=>phoneGrant({...grant,code,url:grant.url+'?ticket=unsafe'},code),/Invalid/);
  assert.throws(()=>phoneGrant({...grant,code,url:grant.url.replace('media.mypromises.xyz','wrong.invalid')},code),/Invalid/);
  const convert=phonePcm();
  const first=convert(audio(32000,[10,20,30]));
  const second=convert(audio(32000,[40,50,60]));
  assert.deepEqual([...new Int16Array(first),...new Int16Array(second)],[10,15,20,30,35,40,50,55,60]);
  let ready=false,heard=false,failed=false;
  const publisher=phonePublisher(grant,{Socket,onReady:()=>{ready=true;},onAudio:()=>{heard=true;},onClose:()=>{failed=true;}});
  const socket=Socket.made.at(-1);
  const frame=new ArrayBuffer(12000);
  publisher.send(frame);assert.equal(socket.sent.length,0);
  socket.emit('ready');assert.ok(ready);
  for(let i=0;i<6;i++)publisher.send(frame);
  assert.equal(socket.sent.length,3);
  socket.emit('ack');assert.equal(heard,false);assert.equal(socket.sent.length,4);
  socket.emit('onAir');assert.ok(heard);
  publisher.send(new ArrayBuffer(48002));
  assert.ok(failed);assert.ok(socket.closed);
});

test('phone encoder starts only after rights and microphone approval, then stops on pause and background',async t=>{
  const initial=global.WebSocket;global.WebSocket=Socket;
  t.after(()=>{global.WebSocket=initial;});
  Socket.made=[];
  const capture={started:0,stopped:0,allowed:false,permission(){return{granted:this.allowed,canAskAgain:true};}};
  const room={code,title:'Live from the phone',total:0,counts:{},admissionRequired:true,relayAvailable:true,phoneRelayAvailable:true,relayActive:false};
  const host=await mount(t,{signedIn:true,platform:'android',audioCapture:capture,respond:req=>{
    if(req.url==='/v1/me'||req.url==='/v1/me?access=1')return Response.json({profile:{},history:[],sync:true,adFree:true});
    const {action}=req.body;
    if(action==='rooms')return Response.json({rooms:[room]});
    if(action==='resume')return Response.json(room);
    if(action==='roleInfo')return Response.json({code,onAir:false,guests:[],pending:[]});
    if(action==='openRelay'){
      assert.equal(req.body.licensed,true);assert.equal(req.body.mode,'phone');
      return Response.json({code,url:grant.url,password:grant.password});
    }
    assert.equal(action,'closeRelay');assert.equal(req.body.stream,id);
    return Response.json({ok:true,cleared:true});
  }});
  await host.tap('You');await host.tap('Account settings');await host.tap('Host studio');await host.tap('Open Live from the phone');
  assert.ok(host.disabled('Start phone microphone'));
  await host.tap('I have permission to broadcast this audio');
  await host.tap('Start phone microphone');
  host.has('Microphone access is needed');assert.equal(Socket.made.length,0);assert.equal(capture.started,0);
  capture.allowed=true;
  await host.tap('Start phone microphone');
  const socket=Socket.made.at(-1);assert.equal(capture.started,0);
  assert.equal(new URL(socket.url).search,'');
  assert.match(socket.options.headers.Authorization,/^Basic /);
  await act(async()=>socket.emit('ready'));
  assert.equal(capture.started,1);
  await act(async()=>capture.onBuffer(audio(48000,[10,20,30])));
  assert.equal(socket.sent.length,1);
  await act(async()=>socket.emit('ack'));
  host.has('Connecting to worship audio');
  assert.ok(!host.screen().includes('Phone microphone is live'));
  await act(async()=>socket.emit('onAir'));
  host.has('Phone microphone is live');
  await host.tap('Pause microphone');
  host.has('Microphone paused');assert.ok(socket.closed);
  await act(async()=>capture.onBuffer(audio(48000,[10,20,30])));
  assert.equal(socket.sent.length,1);
  await host.tap('Resume microphone');
  const next=Socket.made.at(-1);
  await act(async()=>next.emit('ready'));
  assert.equal(capture.started,2);
  await host.setAppState('background');assert.ok(next.closed);
  await host.setAppState('active');
  assert.equal(capture.started,2);
  assert.ok(host.disabled('Start phone microphone'));
  assert.equal(host.calls.filter(call=>call.body?.action==='closeRelay').length,2);
  assert.deepEqual(host.links,[]);
});

test('testing APK uses only the isolated relay origin even with legacy studio gate off',async t=>{
  const initial=global.WebSocket;global.WebSocket=Socket;t.after(()=>{global.WebSocket=initial;});
  Socket.made=[];
  const cap={started:0,stopped:0,permission:()=>({granted:true,canAskAgain:true})};
  const room={code,title:'Isolated test room',total:0,counts:{},admissionRequired:true,relayAvailable:true,phoneRelayAvailable:true,relayActive:false};
  let opens=0;
  const host=await mount(t,{signedIn:true,platform:'android',audioCapture:cap,
    environment:{EXPO_PUBLIC_BUILD_CHANNEL:'testing',EXPO_PUBLIC_API_URL:'https://ignite-promises-testing.vercel.app',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake'},
    respond:req=>{
      if(req.url==='/v1/me'||req.url==='/v1/me?access=1')return Response.json({profile:{},history:[],sync:true,adFree:true});
      const {action}=req.body;
      if(action==='rooms')return Response.json({rooms:[room]});
      if(action==='resume')return Response.json(room);
      if(action==='roleInfo')return Response.json({code,onAir:false,guests:[],pending:[]});
      if(action==='openRelay'){opens++;return Response.json({code,url:opens===1?grant.url:grant.url.replace('media.mypromises.xyz','media-testing.mypromises.xyz'),password:grant.password});}
      assert.equal(action,'closeRelay');return Response.json({ok:true,cleared:true});
    }});
  await host.tap('You');await host.tap('Account settings');await host.tap('Host studio');await host.tap('Open Isolated test room');
  await host.tap('I have permission to broadcast this audio');await host.tap('Start phone microphone');
  assert.equal(Socket.made.length,0,'a production URL must never reach the testing socket');
  await host.tap('Start phone microphone');
  assert.equal(Socket.made.length,1);
  const socket=Socket.made.at(-1);assert.equal(new URL(socket.url).hostname,'media-testing.mypromises.xyz');
  await act(async()=>socket.emit('ready'));
  await act(async()=>cap.onBuffer(audio(48000,[100,200,300])));
  assert.equal(cap.started,1);
  await host.setAppState('background');assert.equal(socket.closed,true);
});
