import test from 'node:test';
import assert from 'node:assert/strict';
import {googleFlow,googleReturnUrl,waitForGoogle,isGoogleReturn} from './googleReturn.mjs';
import {sessionCache} from './memberCache.mjs';
import {privateQueue,selectedAudio} from './privateQueue.mjs';
import {searchSongs,findSong,allSongs} from './spotifyQueue.mjs';
import {chooseReading,preparePrayer} from '../modules/recommendations/index.mjs';

const url=googleReturnUrl+'?rotating_token_nonce=test';
const memory=()=>{
  const data=new Map();
  return {data,setItemAsync:async(k,v)=>data.set(k,v),getItemAsync:async k=>data.get(k),deleteItemAsync:async k=>data.delete(k)};
};
function oauth(){
  let removed=0,listener;
  const signIn={id:'attempt',create:async o=>{assert.equal(o.redirectUrl,googleReturnUrl);},
    firstFactorVerification:{externalVerificationRedirectURL:'https://clerk.example/'},
    reload:async o=>{assert.deepEqual(o,{rotatingTokenNonce:'test'});signIn.status='complete';signIn.createdSessionId='new';}};
  const signUp={createdSessionId:'old',create:async o=>{assert.equal(o.transfer,true);signUp.status='complete';signUp.createdSessionId='transfer';}};
  const deps={store:memory(),clerk:{client:{signIn,signUp}},active:()=>true,now:()=>200,
    linking:{addEventListener:(name,cb)=>{listener=cb;return {remove:()=>removed++};}},
    browser:{openAuthSessionAsync:async()=>({type:'success',url})}};
  return {deps,signIn,signUp,removed:()=>removed,fire:u=>listener({url:u})};
}
test('Google intent arriving after foreground wins over Android dismissal, with listener cleanup',async()=>{
  const o=oauth();
  const p=waitForGoogle(o.deps.linking,async()=>({type:'dismiss'}),500);
  o.fire('ignitepromises://elsewhere?rotating_token_nonce=test');
  setTimeout(()=>o.fire(url),10);
  assert.equal(await p,url);
  await assert.rejects(waitForGoogle(o.deps.linking,async()=>({type:'cancel'}),2),{code:'cancelled'});
  assert.equal(o.removed(),2);
  for(const value of [url+'&rotating_token_nonce=other',url+'#x',url.replace('auth-callback','auth-callback.example'),googleReturnUrl])assert.equal(isGoogleReturn(value),false);
});
test('only the current verified Clerk attempt can win after app restart',async()=>{
  const {deps}=oauth();
  for(const [id,at,works] of [['stale',20,false],['attempt',-610000,false],['attempt',30,true]]){
    await deps.store.setItemAsync('promises.google.pending.v1',JSON.stringify({id,at}));
    const flow=googleFlow(deps);
    if(works)assert.equal((await flow.resume(url)).createdSessionId,'new');
    else await assert.rejects(flow.resume(url),{code:'cancelled'});
    assert.equal(await flow.resume(url),undefined);
  }
});
test('Google uses only native sign-in for success, cancellation, missing services and verification',async()=>{
  const {deps}=oauth();
  let attempts=0,redirects=0;
  deps.browser.openAuthSessionAsync=async()=>{redirects++;throw Error('Unexpected browser launch');};
  deps.native=async()=>{attempts++;return {createdSessionId:'native'};};
  await deps.store.setItemAsync('promises.google.pending.v1',JSON.stringify({id:'attempt',at:10}));
  assert.equal((await googleFlow(deps).launch()).createdSessionId,'native');
  assert.equal(deps.store.data.size,0);
  assert.equal(attempts,1);
  deps.native=async()=>({createdSessionId:null});
  await assert.rejects(googleFlow(deps).launch(),{code:'cancelled'});
  deps.native=async()=>{throw Error('no Play services');};
  await assert.rejects(googleFlow(deps).launch(),/no Play services/);
  deps.native=async()=>({signUp:{status:'missing_requirements'}});
  await assert.rejects(googleFlow(deps).launch(),{code:'additional_step'});
  deps.native=undefined;
  await assert.rejects(googleFlow(deps).launch(),{code:'additional_step'});
  assert.equal(redirects,0);
  assert.equal(deps.store.data.size,0);
});
test('Google discards a result if the active account changed during the native prompt',async()=>{
  const {deps}=oauth();
  let active=true;
  deps.active=()=>active;
  deps.native=async()=>{active=false;return {createdSessionId:'stale'};};
  await assert.rejects(googleFlow(deps).launch(),{code:'cancelled'});
});
test('a matching pre-upgrade callback can still transfer an existing Google sign-up',async()=>{
  const {deps,signIn}=oauth();
  signIn.firstFactorVerification.status='transferable';
  signIn.reload=async()=>{};
  await deps.store.setItemAsync('promises.google.pending.v1',JSON.stringify({id:'attempt',at:10}));
  assert.equal((await googleFlow(deps).resume(url)).createdSessionId,'transfer');
  assert.equal(deps.store.data.size,0);
});
test('member snapshots restore a bounded history, reject other users and sessions, expire, and erase across racing saves',async()=>{
  const store=memory(),session={id:'sess_1',status:'active',expireAt:1e9};
  let now=100;
  const open=(u='member',s=session)=>sessionCache(store,u,s,()=>now);
  const c=open(),draft={data:{reflection:'🙏'.repeat(650)}};
  const item={profile:{name:'Avery'},version:'v1',issued:now,enabled:true,draft,rows:Array(12).fill({day:'today'})};
  await c.save(item);
  assert.equal((await open().restore()).history.length,7);
  assert.deepEqual((await c.restore()).draft,draft);
  assert.equal(await open('another').restore(),undefined);
  assert.equal(await open('member',{...session,id:'sess_2'}).restore(),undefined);
  assert.ok(c.allowed(await c.restore()));
  assert.ok(!open('member',{...session,status:'ended'}).allowed(await c.restore()));
  now+=86400000;
  assert.ok(!c.allowed(await c.restore()));
  await c.save({...item,enabled:false});
  assert.equal((await c.restore()).draft,null);
  assert.deepEqual((await c.restore()).history,[]);
  await Promise.all([c.save(item),c.discard(),c.save(item)]);
  assert.equal(await open().restore(),undefined);
  assert.equal(store.data.size,0);
});
test('device topic inference ranks approved passages and keeps prayer stable unless another is requested',()=>{
  const draft='I am thinking about my assessment and assignment';
  const choice=chooseReading('worried',[],undefined,undefined,{draft});
  assert.equal(choice.key,'worried-2');
  const a=preparePrayer(choice,draft);
  assert.equal(preparePrayer(choice,draft).prayer,a.prayer);
  assert.notEqual(preparePrayer(choice,draft,{previous:a.prayer}).prayer,a.prayer);
  assert.equal(chooseReading('worried',[],false,undefined,{draft}).key,'worried');
  assert.equal(chooseReading('worried',[],undefined,'Psalm 46:1',{draft}).key,'worried');
});
test('every searchable song has a distinct direct Spotify destination',()=>{
  assert.ok(allSongs.length>32);
  assert.equal(new Set(allSongs.map(item=>item.link)).size,allSongs.length);
  for(const item of allSongs){
    assert.match(item.link,/^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}$/);
    assert.equal(findSong(item.key).link,item.link);
  }
  assert.equal(searchSongs('way sinach')[0].title,'Way Maker');
});
test('private playback skips remote documents, long tracks and duplicates, stops at fifteen minutes and releases the player',()=>{
  const files=selectedAudio({assets:['https://example.com/a','content://provider/one','file:///two','file:///two','file:///three'].map(uri=>({uri,name:'file.mp3',mimeType:'audio/mpeg'}))});
  assert.equal(files.length,3);
  let callback,view,plays=0,disposed=0;
  const q=privateQueue(files,()=>({play(){plays++;},pause(){},remove(){disposed++;},addListener:(_,cb)=>{callback=cb;return {remove(){}};}}),s=>{view=s;});
  callback({duration:420,isLoaded:true});
  assert.equal(plays,1);
  callback({didJustFinish:true});
  callback({duration:480.01,isLoaded:true});
  assert.equal(plays,1);
  callback({duration:480,isLoaded:true});
  assert.equal(plays,2);
  assert.equal(view.remaining,0);
  q.toggle();assert.ok(!view.playing);
  callback({didJustFinish:true});
  assert.equal(view.message,'Listening finished');
  q.close();assert.equal(disposed,3);
});

test('native voice verification streams off the JS thread and still checks cancellation, length and checksum',async()=>{
  const {verifyModel,voicePack}=await import('./modelPack.mjs');
  const abort=new AbortController();
  const noJS=()=>assert.fail('unexpected main thread verification');
  const file={size:voicePack.modelBytes,exists:true,digest:async algorithm=>{
    assert.equal(algorithm,'SHA-256');
    return voicePack.modelSha256;
  }};
  await verifyModel(file,voicePack,noJS,abort.signal);
  await assert.rejects(verifyModel({...file,digest:async()=>''},voicePack,noJS,abort.signal),/integrity/);
  await assert.rejects(verifyModel({...file,size:1},voicePack,noJS,abort.signal),/integrity/);
  file.digest=async()=>{abort.abort();return voicePack.modelSha256;};
  await assert.rejects(verifyModel(file,voicePack,noJS,abort.signal),/paused/);
});
