const assert=require('node:assert/strict');
const test=require('node:test');
const {createHash}=require('node:crypto');
const {mountMember}=require('./member-session.cjs');
let manifestFor,pin,manifest;
const {prayerPackRelease,releaseLocation,installPack,verifyModel,connectionAllowed,readManifest}=require('../../mobile/modelPack.mjs');

const hash=()=>createHash('sha256');
const count=200_000_000;
const zero=new Uint8Array(256*1024);
function blankDigest(){
  const h=hash();
  for(let i=0;i<count;i+=zero.length)h.update(zero.subarray(0,count-i));
  return h.digest('hex');
}

const expected=blankDigest();
test.before(async()=>{
  ({manifestFor}=await import('../../training/prayer/manifest.mjs'));
  ({pin,manifest}=manifestFor('2.1.0',count,expected,expected));
});
const wifi={isConnected:true,type:'WIFI'};
const cellular={isConnected:true,type:'CELLULAR'};

function fixture(missing=8){
  let openHandles=0,bytesRead=0;
  function file(size,uri){
    return {
      size,uri,exists:!!size,
      create(){this.exists=true;},
      delete(){this.exists=false;this.size=0;},
      move(to){assert.equal(openHandles,0);to.exists=true;to.size=this.size;this.delete();},
      open(mode){
        openHandles++;
        let pos=mode==='wa'?this.size:0;
        return {
          close:()=>{openHandles--;},
          readBytes:async n=>{
            assert.equal(mode,'r');assert.ok(n<=zero.length);
            const length=Math.min(n,this.size-pos);
            pos+=length;bytesRead+=length;
            return zero.subarray(0,length);
          },
          writeBytes:async bytes=>{
            assert.equal(mode,'wa');assert.ok(bytes.every(b=>b===0));
            pos+=bytes.length;this.size=pos;
          }
        };
      }
    };
  }
  const installed=file(0,'saved.gguf'),partial=file(count-missing,'saved.part');
  const calls=[];
  const deps={
    files:()=>({partial,installed}),available:()=>1e9,network:async()=>wifi,createHash:hash,
    request:async(url,options)=>{
      assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
      assert.equal(options.headers.Authorization,undefined);
      assert.equal(options.signal.aborted,false);
      calls.push({url,options});
      const range=options.headers.Range;
      if(!range){
        assert.equal(url,pin.url);
        const response=new Response(manifest,{headers:{'content-length':String(manifest.length)}});
        return Object.defineProperty(response,'url',{value:url,configurable:true});
      }
      assert.equal(url,JSON.parse(manifest).url);
      const [first,last]=range.slice(6).split('-').map(Number);
      const bytes=last-first+1;
      const body=new ReadableStream({start(controller){
        controller.enqueue(new Uint8Array(Math.floor(bytes/2)));
        controller.enqueue(new Uint8Array(Math.ceil(bytes/2)));
        controller.close();
      }});
      const response=new Response(body,{status:206,headers:{
        'content-length':String(bytes),'content-range':'bytes '+first+'-'+last+'/'+count
      }});
      return Object.defineProperty(response,'url',{value:url,configurable:true});
    }
  };
  return {calls,deps,installed,partial,closed:()=>openHandles===0,bytesRead:()=>bytesRead};
}

test('offline files for signed-in members offer no prayer download and make no additional network requests without a release',async t=>{
  assert.equal(prayerPackRelease,null);
  const app=await mountMember(t);
  const calls=app.calls.length;
  await app.tap('you');await app.tap('Account settings');await app.tap('Storage and offline use');await app.tap('Offline files');
  app.has('Guided prayers');
  app.has('Prayer and Scripture suggestions work offline.');
  app.has('English voice files download over Wi-Fi (32 MB).');
  assert.doesNotMatch(app.screen(),/model|Whisper|app version|Download prayer files|this build/i);
  assert.equal(app.speechLoads(),0);
  assert.equal(app.calls.length,calls);
  await app.tap('Back');app.has('Storage and offline use');
  const work=fixture();
  await assert.rejects(installPack(null,work.deps,{signal:new AbortController().signal}),/unavailable/);
  assert.equal(work.calls.length,0);
});

test('app consumes only the exact release produced by the packaging tool',()=>{
  assert.equal(readManifest(manifest,pin,hash).bytes,count);
  for(const bad of [{url:'https://elsewhere.invalid/'},{version:'../test'},{modelBytes:1},{bytes:4097},{sha256:'foo'}]){
    assert.throws(()=>releaseLocation({...pin,...bad}),/unavailable/);
  }
  const changed=Buffer.from(manifest);
  changed[2]^=1;
  assert.throws(()=>readManifest(changed,pin,hash),/manifest/);
  for(const override of [{url:'https://elsewhere.invalid/'},{architecture:'unreviewed'},{bytes:count+1},{script:'no'}]){
    const data=Buffer.from(JSON.stringify({...JSON.parse(manifest),...override}));
    const altered={...pin,sha256:hash().update(data).digest('hex'),bytes:data.length};
    assert.throws(()=>readManifest(data,altered,hash),/manifest/);
  }
});

test('pausing an in-flight range preserves the prefix, resuming checks every byte and closes all file handles',async()=>{
  const work=fixture(), controller=new AbortController();
  await assert.rejects(installPack(pin,work.deps,{signal:controller.signal,
    progress:phase=>{if(phase==='downloading')controller.abort();}}),/paused/);
  assert.equal(work.partial.size,count-4);
  assert.ok(work.closed());assert.equal(work.installed.exists,false);
  const options={signal:new AbortController().signal};
  assert.equal(await installPack(pin,work.deps,options),'saved.gguf');
  assert.equal(work.calls.at(-1).options.headers.Range,'bytes=199999996-199999999');
  assert.equal(work.bytesRead(),count);assert.equal(work.installed.size,count);
  assert.ok(work.closed());assert.equal(work.partial.exists,false);
  const requests=work.calls.length;
  await installPack(pin,work.deps,options);
  assert.equal(work.bytesRead(),count*2);
  assert.equal(work.calls.length,requests);
});

test('cellular defaults to off, low disk and malformed ranges cannot corrupt a partial file',async()=>{
  const work=fixture(), options={signal:new AbortController().signal};
  assert.ok(!connectionAllowed(cellular,true));assert.ok(connectionAllowed(cellular,false));
  assert.ok(!connectionAllowed({type:'WIFI',isConnected:false},true));
  await assert.rejects(installPack(pin,{...work.deps,available:()=>1},options),/space/);
  await assert.rejects(installPack(pin,{...work.deps,network:async()=>cellular},options),/wifi/);
  assert.equal(work.calls.length,0);
  for(const override of [{status:200},{redirected:true},{url:'https://other.invalid'},{headers:new Headers()}]){
    await assert.rejects(installPack(pin,{...work.deps,request:async(url,opt)=>{
      const response=await work.deps.request(url,opt);
      if(url===pin.url)return response;
      for(const [key,value] of Object.entries(override))Object.defineProperty(response,key,{value});
      return response;
    }},options),/source/);
    assert.equal(work.partial.size,count-8);assert.ok(work.closed());assert.ok(!work.installed.exists);
  }
});

test('same-size corrupt model fails SHA-256 and verification can be interrupted',async()=>{
  const work=fixture(0);
  const controller=new AbortController();
  await assert.rejects(verifyModel(work.partial,pin,hash,controller.signal,()=>controller.abort()),/paused/);
  assert.ok(work.closed());assert.ok(work.bytesRead()<=zero.length);
  const wrong='f'.repeat(64);
  const fixturePin=manifestFor(pin.version,count,wrong,wrong);
  const deps={...work.deps,request:async url=>{
    const r=new Response(fixturePin.manifest,{headers:{'content-length':String(fixturePin.manifest.length)}});
    return Object.defineProperty(r,'url',{value:url,configurable:true});
  }};
  await assert.rejects(installPack(fixturePin.pin,deps,{signal:new AbortController().signal}),/integrity/);
  assert.ok(!work.partial.exists);assert.ok(!work.installed.exists);assert.ok(work.closed());
});

test('voice check-in hides native diagnostics and explains how to recover without audio',async()=>{
  const {loadScreen}=require('./harness.cjs');
  const nativeError=Error('NativeModule /private/file.bin authorization=internal');
  const check=async permissions=>{
    const hints=[],errors=[];
    const {listen}=loadScreen('speech',{
      'react-native':{},'expo-audio':{requestRecordingPermissionsAsync:permissions},
      'expo-file-system':{},'@noble/hashes/sha256':{},'whisper.rn/index':{installJsi:async()=>{}},
    });
    await listen({signal:new AbortController().signal,onError:e=>errors.push(e.message),onProgress:t=>hints.push(t),
      onReady:()=>assert.fail('Voice should not start'),onText:()=>assert.fail('No recording should be made')});
    assert.equal(errors.length,1);
    assert.doesNotMatch([...hints,...errors].join(' '),/NativeModule|internal|file\.bin|build|model|Whisper/i);
    return errors[0];
  };
  assert.equal(await check(async()=>{throw nativeError;}),'Voice is unavailable. Please type instead.');
  assert.equal(await check(async()=>({granted:false})),'Allow microphone access in Settings or type your check-in.');
});
