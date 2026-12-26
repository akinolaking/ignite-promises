const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {setTimeout:wait}=require('node:timers/promises');
const {loadScreen}=require('./harness.cjs');

function raw(value,frames=48000*8){
  const array=new Uint8Array(frames*2),view=new DataView(array.buffer);
  for(let i=0;i<frames;i++)view.setInt16(i*2,value,true);
  return array;
}
function rms(buffer){
  const view=new DataView(buffer);let sum=0;
  for(let i=0;i<view.byteLength;i+=2)sum+=view.getInt16(i,true)**2;
  return Math.sqrt(sum/(view.byteLength/2));
}

test('gated studio handles multi-file set, rights, local transport, relay mix, mute and teardown through the actual controls',{timeout:15000},async t=>{
  const bytes=new Map([
    ['file:///cache/A.wav',new Uint8Array(100)],['file:///cache/B.m4a',new Uint8Array(200)],
  ]);
  const picked=[],played=[],released=[],sent=[],calls=[],modes=[],saved=[];
  let socketCount=0,currentSocket,bufferListener,permissionCalls=0,stops=0;
  const appState={currentState:'active',listeners:new Set(),addEventListener(_,fn){this.listeners.add(fn);return{remove:()=>this.listeners.delete(fn)}}};
  const previous=global.WebSocket;
  class Socket{
    constructor(){socketCount++;currentSocket=this;setTimeout(()=>this.onmessage?.({data:'{"type":"ready"}'}),0);}
    send(data){sent.push(data.slice(0));setTimeout(()=>{this.onmessage?.({data:'{"type":"ack"}'});this.onmessage?.({data:'{"type":"onAir"}'});},0);}
    close(){this.closed=true;}
  }
  global.WebSocket=Socket;t.after(()=>{global.WebSocket=previous});
  const fakeFile=class{
    constructor(...args){this.uri=args.join('');}
    get exists(){return bytes.has(this.uri);}
    get size(){return bytes.get(this.uri)?.length;}
    create(){bytes.set(this.uri,new Uint8Array(0));}
    write(data){bytes.set(this.uri,typeof data==='string'?data:new Uint8Array(data));}
    async text(){return bytes.get(this.uri);}
    delete(){bytes.delete(this.uri);}
    open(){let offset=0;const value=bytes.get(this.uri);return{readBytes:n=>{const data=value.slice(offset,offset+n);offset+=n;return data;},close(){}};}
  };
  const audio={
    setAudioModeAsync:async()=>{},
    getRecordingPermissionsAsync:async()=>({granted:false}),
    requestRecordingPermissionsAsync:async()=>{permissionCalls++;return{granted:true}},
    useAudioStream(options){
      bufferListener=options.onBuffer;
      const [capture,setCapture]=React.useState(false);
      const stream=React.useMemo(()=>({start:async()=>setCapture(true),stop:()=>{stops++;setCapture(false)}}),[]);
      return{stream,isStreaming:capture};
    },
    createAudioPlayer({uri}){
      let listener;return{play(){played.push(uri)},pause(){played.push('pause:'+uri)},remove(){released.push(uri)},
        addListener(_,fn){listener=fn;return{remove:()=>{listener=null}}}};
    }
  };
  const mocks={
    react:React,expo:{requireOptionalNativeModule:name=>name==='PromisesLiveAudio'?{decode:async uri=>{
      const target='file:///cache/'+randomUUID()+'.pcm',data=raw(uri.includes('A.wav')?2000:4000);
      bytes.set(target,data);return{uri:target,sampleRate:48000,byteLength:data.length}
    }}:null},
    'react-native':{AppState:appState,Text:'Text',Pressable:'Pressable',TextInput:'TextInput',View:'View',Linking:{openSettings:async()=>{}},
      StyleSheet:{absoluteFill:{},create:s=>s}},
    'expo-audio':audio,'expo-crypto':{randomUUID},
    'expo-file-system':{File:fakeFile,Paths:{cache:'file:///cache/'}},
    'expo-document-picker':{getDocumentAsync:async()=>({canceled:false,assets:picked.shift()})},
    'expo-sharing':{isAvailableAsync:async()=>true,shareAsync:async uri=>saved.push(bytes.get(uri))}
  };
  const {StudioV2}=loadScreen('StudioV2',mocks,()=>assert.fail('Unexpected fetch'),{EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME:'true'});
  const code='ABC123',streamID=randomUUID();
  const room={code,phoneRelayAvailable:true,relayActive:false};
  const api=async(path,method,body)=>{
    calls.push(body);
    if(body.action==='openRelay'||body.action==='renewRelay')return{code,url:'wss://media-testing.mypromises.xyz/v1/'+code+'/'+streamID+'.pcm',password:'-.1790000000.'+'a'.repeat(43)};
    if(body.action==='closeRelay')return{cleared:true};
    assert.fail('Unexpected API '+body.action);
  };
  let tree;
  const props={room,api,relayTarget:'test',licensed:true,disabled:false,stopVersion:0,onStatus:mode=>modes.push(mode),onDenied:()=>assert.fail('Unexpected denial'),onReleased:()=>{}};
  await act(async()=>{tree=create(React.createElement(StudioV2,props));});
  t.after(async()=>{await act(async()=>tree.unmount());assert.equal(appState.listeners.size,0);});
  const txt=node=>node.findAllByType('Text').map(x=>x.children.join('')).join(' ');
  const all=()=>txt(tree.root);
  const has=s=>assert.ok(all().includes(s),'Missing '+s+' in '+all());
  const button=(label)=>tree.root.findAllByType('Pressable').find(node=>node.props.accessibilityLabel===label||txt(node).trim()===label||txt(node).trim().startsWith(label));
  async function tap(label){
    const node=button(label);assert.ok(node,'Missing '+label+' in '+all());assert.ok(!node.props.disabled,'Disabled '+label);
    await act(async()=>{await node.props.onPress();await wait(20)});
  }
  async function fill(label,value){await act(async()=>tree.root.findAllByType('TextInput').find(node=>node.props.accessibilityLabel===label).props.onChangeText(value));}
  const tick=ms=>act(async()=>wait(ms));
  await tap('Worship set');
  picked.push([{name:'A.wav',uri:'file:///cache/A.wav',size:100,mimeType:'audio/wav'},{name:'B.m4a',uri:'file:///cache/B.m4a',size:200,mimeType:'audio/mp4'}]);
  await tap('Add audio files');has('1. A.wav');has('2. B.m4a');
  await tap('Private preview');assert.equal(played.at(-1),'file:///cache/A.wav');
  await tap('Stop preview');
  await tap('Move later');has('1. B.m4a');
  await tap('Save worship set list');assert.equal(saved.length,1);assert.doesNotMatch(saved[0],/file:|allowed|until/);
  bytes.set('file:///cache/set.json',saved[0]);
  picked.push([{name:'set.json',uri:'file:///cache/set.json',size:saved[0].length,mimeType:'application/json'}]);
  await tap('Open saved list');has('List restored');
  assert.ok(button('Prepare worship set').props.disabled,'rights are not granted by reopening list');
  await tap('Play on this phone only');await tap('Prepare local set');
  await tap('Play recording');has('Playing on this phone only');assert.equal(played.at(-1),'file:///cache/B.m4a');
  await tap('Next');assert.equal(played.at(-1),'file:///cache/A.wav');await tap('Pause recording');
  await tap('Stop audio');assert.equal(socketCount,0);assert.equal(calls.length,0);assert.equal(permissionCalls,0);
  await tap('Play on this phone only');
  for(const checkbox of tree.root.findAllByType('Pressable').filter(node=>node.props.accessibilityRole==='checkbox'&&txt(node).includes('I have rights'))){
    await act(async()=>checkbox.props.onPress());
  }
  await fill('Rights expiry for B.m4a','2025-01-01 12:00');assert.ok(button('Prepare worship set').props.disabled);
  await fill('Rights expiry for B.m4a','');
  await tap('Monitor with paired headphones');await tap('Prepare worship set');
  await tick(300);assert.equal(socketCount,1);assert.ok(sent.length>0);assert.ok(sent.every(frame=>rms(frame)===0),'start muted and music paused');
  await tap('Play recording');await tick(250);assert.ok(sent.some(frame=>rms(frame)>0));assert.equal(played.at(-1),'file:///cache/B.m4a');
  const musicOnly=rms(sent.at(-1));assert.ok(musicOnly>1000);
  await tap('Add muted microphone');assert.equal(permissionCalls,1);await act(async()=>bufferListener({data:raw(12000,4800).buffer,sampleRate:48000,channels:1}));
  await tick(120);assert.ok(Math.abs(rms(sent.at(-1))-musicOnly)<10,'muted microphone contributes nothing');
  await tap('Unmute microphone');await act(async()=>bufferListener({data:raw(12000,4800).buffer,sampleRate:48000,channels:1}));
  await tick(110);assert.ok(sent.slice(-3).some(frame=>rms(frame)>musicOnly+5000),'voice and music actually mixed');
  await tap('Mute microphone');await tick(120);assert.ok(rms(sent.at(-1))<musicOnly+1,'mute flushes queued voice');
  await tap('Next');has('A.wav');await tick(120);
  await tap('Pause recording');await tick(110);assert.equal(rms(sent.at(-1)),0,'paused music and muted mic output silence');
  await act(async()=>currentSocket.onmessage({data:'{"type":"renew"}'}));
  await tick(400);
  assert.equal(socketCount,2);assert.ok(calls.some(call=>call.action==='renewRelay'&&call.stream===streamID));
  assert.ok(!calls.some(call=>call.action==='closeRelay'),'planned rotation retains exact stream');
  assert.equal(rms(sent.at(-1)),0,'no buffered voice or music is replayed after rotation');
  await act(async()=>tree.update(React.createElement(StudioV2,{...props,stopVersion:1})));
  await tick(40);has('Audio was stopped');assert.ok(calls.some(call=>call.action==='closeRelay'&&call.stream===streamID));assert.ok(stops>0);
  assert.ok(modes.includes('live')&&modes.at(-1)==='idle');
  assert.ok(![...bytes.keys()].some(key=>key.endsWith('.pcm')),'decoded caches removed after stop');
});
