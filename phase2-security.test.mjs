import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createApp } from './server/app.mjs';
import { track } from './server/modules/media/providers/spotify.mjs';
import { grant, verify } from './server/modules/live/relay.mjs';
import { studio } from './web/live/studio.mjs';
import { downloadJourney } from './modules/journey/index.mjs';
import { inviteCode, sessionInvite } from './mobile/release.mjs';
import { destination } from './web/shared/request.mjs';
import { toQR } from './modules/live/index.mjs';

const sample={artist:'Example Choir',song:'Example Song',trackId:'a'.repeat(22)};
const songLink='https://open.spotify.com/track/'+sample.trackId;
const spotifyReply=()=>Response.json({
  name:sample.song, artists:[{name:sample.artist}],external_urls:{spotify:songLink}
});

function spotifyEnvironment(t,secret){
  const previous={id:process.env.SPOTIFY_CLIENT_ID,secret:process.env.SPOTIFY_CLIENT_SECRET,market:process.env.SPOTIFY_MARKET};
  t.after(()=>{
    for(const [name,key] of [['SPOTIFY_CLIENT_ID','id'],['SPOTIFY_CLIENT_SECRET','secret'],['SPOTIFY_MARKET','market']]){
      if(previous[key]===undefined)delete process.env[name];else process.env[name]=previous[key];
    }
  });
  process.env.SPOTIFY_CLIENT_ID='synthetic-rotation-client';
  process.env.SPOTIFY_CLIENT_SECRET=secret;
  process.env.SPOTIFY_MARKET='GB';
}
function providerRequest(url,options){
  const target=new URL(url);
  assert.equal(options.redirect,'error');
  if(target.hostname==='accounts.spotify.com'){
    assert.equal(target.pathname,'/api/token');
    assert.equal(options.method,'POST');
    assert.equal(options.body,'grant_type=client_credentials');
    const basic=Buffer.from(options.headers.Authorization.slice(6),'base64').toString();
    assert.ok(basic.startsWith('synthetic-rotation-client:'));
    return {credential:basic.slice(basic.indexOf(':')+1)};
  }
  assert.equal(target.hostname,'api.spotify.com');
  assert.equal(target.pathname,'/v1/tracks/'+sample.trackId);
  assert.equal(target.search,'?market=GB');
  return {lease:options.headers.Authorization.slice(7)};
}

test('a synthetic Spotify credential change, rollback, retirement and token expiry refresh server grants',async t=>{
  const first='fixture-first',second='fixture-replacement';
  const warnings=[],grants=[],reads=[],issued=new Map(),active=new Set([first,second]);
  const invalidated=new Set();
  spotifyEnvironment(t,first);
  t.mock.method(console,'warn',line=>warnings.push(JSON.parse(line)));
  const now=Date.now();
  let age=0;
  t.mock.method(Date,'now',()=>now+age);
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const {credential,lease}=providerRequest(url,options);
    if(credential){
      grants.push(credential===first?'first':'replacement');
      if(!active.has(credential))return new Response('synthetic provider error '+credential,{status:401});
      const value='fixture-lease-'+grants.length;
      issued.set(value,credential);
      return Response.json({access_token:value,expires_in:3600});
    }
    reads.push(lease);
    if(!active.has(issued.get(lease))||invalidated.has(lease))return new Response('synthetic provider error '+lease,{status:401});
    return spotifyReply();
  });
  const lookup=async()=>assert.deepEqual(await track(sample),{song:sample.song,artist:sample.artist,spotifyUrl:songLink});
  await Promise.all(Array.from({length:5},lookup));
  assert.deepEqual(grants,['first']);
  process.env.SPOTIFY_CLIENT_SECRET=second;
  await lookup();
  assert.deepEqual(grants,['first','replacement']);
  process.env.SPOTIFY_CLIENT_SECRET=first;
  await lookup(); // rollback while the first credential is still authorised
  assert.deepEqual(grants,['first','replacement','first']);
  active.delete(first);
  await assert.rejects(track(sample),{message:'Provider unavailable',status:401});
  process.env.SPOTIFY_CLIENT_SECRET=second;
  await lookup();
  assert.deepEqual(grants,['first','replacement','first','first','replacement']);
  invalidated.add(reads.at(-1));
  await Promise.all(Array.from({length:4},lookup));
  assert.equal(grants.length,6);
  age=3601000;
  await lookup();
  assert.equal(grants.length,7);
  assert.ok(warnings.length>=2);
  for(const item of warnings)assert.deepEqual(Object.keys(item).sort(),['event','stage','status']);
  assert.doesNotMatch(JSON.stringify(warnings),/fixture-|synthetic provider error/);
});

test('an authorisation response from a retired credential never overwrites or uses the new grant',async t=>{
  spotifyEnvironment(t,'fixture-before-change');
  const reads=[];
  let finish;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const {credential,lease}=providerRequest(url,options);
    if(credential==='fixture-before-change'){
      return new Promise(resolve=>{
        finish=()=>resolve(Response.json({access_token:'fixture-retired',expires_in:3600}));
      });
    }
    if(credential==='fixture-after-change')return Response.json({access_token:'fixture-current',expires_in:3600});
    reads.push(lease);
    return spotifyReply();
  });
  const stale=track(sample);
  assert.equal(typeof finish,'function');
  process.env.SPOTIFY_CLIENT_SECRET='fixture-after-change';
  assert.equal((await track(sample)).spotifyUrl,songLink);
  finish();
  await assert.rejects(stale,{message:'Provider configuration changed'});
  assert.equal((await track(sample)).spotifyUrl,songLink);
  assert.deepEqual(reads,['fixture-current','fixture-current']);
});

test('public configuration exposes the publishable key and policy only',async t=>{
  t.mock.method(console,'info',()=>{});
  t.mock.method(console,'warn',()=>{});
  const env={VERCEL:'1',SPOTIFY_CLIENT_SECRET:'fixture-server-spotify',YVP_APP_KEY:'fixture-server-bible',
    CLERK_SECRET_KEY:'fixture-server-identity',STRIPE_SECRET_KEY:'fixture-server-payment'};
  const clerk={publicKey:()=> 'pk_test_fixture_display',billingEnabled:()=>false};
  const app=createApp({env,clerk,hasDatabase:()=>false,connect:async()=>{throw Error('No database in fixture');}});
  const cache=new Map();
  const res={setHeader(key,value){cache.set(key,value);},status(value){this.code=value;return this;},json(body){return {code:this.code,body};}};
  const result=await app({url:'/v1/config',method:'GET',headers:{}},res);
  assert.equal(result.code,200);
  assert.deepEqual(result.body,{clerkPublishableKey:'pk_test_fixture_display',generated:false});
  assert.equal(cache.get('Cache-Control'),'private, no-store');
});

test('synthetic relay tickets expire and a replaced verifier only accepts credentials scoped to its current stream',()=>{
  const oldKey='a'.repeat(64),currentKey='b'.repeat(64);
  const now=Date.UTC(2026,11,14,12);
  const code='TEST12',stream='fixture-stream';
  const earlier=grant(oldKey,'phone',code,stream,'-',now);
  assert.equal(verify(oldKey,'phone',code,stream,earlier,now+19000),'-');
  assert.equal(verify(oldKey,'phone',code,stream,earlier,now+20000),null);
  assert.equal(verify(currentKey,'phone',code,stream,earlier,now+2000),null);
  const current=grant(currentKey,'phone',code,stream,'-',now+2000);
  assert.equal(verify(currentKey,'phone',code,stream,current,now+3000),'-');
  assert.equal(verify(currentKey,'phone','TEST34',stream,current,now+3000),null);
  assert.equal(verify(currentKey,'probe',code,stream,current,now+3000),null);
  assert.doesNotMatch(current,new RegExp(currentKey));
});

test('a room QR uses only its permitted public join URL, and a Journey export stops after identity changes',async()=>{
  const base='https://api.mypromises.xyz', url=sessionInvite(base,'TEST12');
  assert.equal(url,'https://live.mypromises.xyz/j/TEST12');
  assert.equal(inviteCode(url,true),'TEST12');
  assert.equal(destination({origin:'https://live.mypromises.xyz'},'TEST12').browser,'https://app.mypromises.xyz/Promises.html#live=TEST12');
  assert.ok(toQR(url,0).length>0);
  assert.equal(sessionInvite(base,'TEST123'),null);
  const page={sync:true,profile:{name:'Resolved Member'},history:[
    {day:'2026-12-13',moodId:'grateful',ref:'Psalm 107:1',reflection:'Kept on this export.',revision:'fixture-revision'}
  ]};
  const output=await downloadJourney(async path=>{
    assert.equal(path,'/api/me?export=1');
    return page;
  });
  assert.equal(output.history[0].reflection,'Kept on this export.');
  assert.equal(Object.hasOwn(output.history[0],'revision'),false);
  let accountStillOpen=true;
  await assert.rejects(downloadJourney(async()=>{
    accountStillOpen=false;
    return page;
  },()=>accountStillOpen),/Could not complete the export/);
});

test('local audio import matches the selected files, clears permissions and drops an obsolete file read',async t=>{
  const dom=new JSDOM('<main></main>'),app=dom.window.document.querySelector('main'),notes=[];
  t.after(()=>dom.window.close());
  t.mock.method(globalThis,'fetch',()=>assert.fail('Local set restoration must not send a request'));
  const desk=studio({app,button:(key,label)=>'<button>'+label+'</button>',say:note=>{notes.push(note);},active:()=>false});
  app.innerHTML=desk.markup();
  desk.mount();
  const input=app.querySelector('[data-recording]'),restoreInput=app.querySelector('[data-restore-set]');
  const recordings=['A','B'].map(name=>new File(['local audio'],name+'.wav',{type:'audio/wav',lastModified:10}));
  Object.defineProperty(input,'files',{value:recordings});
  input.onchange();
  for(const check of app.querySelectorAll('[data-permit]'))check.click();
  assert.equal(desk.prepare().files.length,2);
  let downloaded;
  t.mock.method(URL,'createObjectURL',blob=>{downloaded=blob;return 'blob:fixture-list';});
  t.mock.method(URL,'revokeObjectURL',()=>{});
  t.mock.method(dom.window.HTMLAnchorElement.prototype,'click',function(){
    assert.equal(this.download,'Promises-set.json');
  });
  desk.actions.liveSaveSet();
  assert.equal(downloaded.type,'application/json');
  assert.deepEqual(JSON.parse(await downloaded.text()),recordings.map(file=>({
    name:file.name,size:file.size,time:file.lastModified
  })));
  const descriptors=[...recordings].reverse().map(file=>({name:file.name,size:file.size,time:file.lastModified}));
  async function restore(value){
    Object.defineProperty(restoreInput,'files',{configurable:true,value:[value]});
    restoreInput.onchange({target:restoreInput});
    await new Promise(resolve=>setImmediate(resolve));
  }
  await restore(new File([JSON.stringify(descriptors)],'Promises-set.json',{type:'application/json'}));
  assert.equal(notes.at(-1),'Set restored. Review permission for each recording.');
  assert.deepEqual([...app.querySelectorAll('[data-set-list] b')].map(node=>node.textContent),['1. B.wav','2. A.wav']);
  assert.equal(desk.prepare(),undefined);
  await restore(new File([JSON.stringify([{...descriptors[0],time:11}])],'Promises-set.json',{type:'application/json'}));
  assert.equal(notes.at(-1),'Check the list and select the matching audio files first.');
  let finish;
  await restore({size:50,text:()=>new Promise(resolve=>{finish=()=>resolve(JSON.stringify(descriptors));})});
  await restore(new File([JSON.stringify([descriptors[1]])],'Promises-set.json',{type:'application/json'}));
  finish();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(app.querySelector('[data-set-list]').textContent.includes('B.wav'),false);
  assert.equal(app.querySelector('[data-set-list] b').textContent,'1. A.wav');
});
