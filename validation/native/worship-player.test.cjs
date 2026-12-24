const test=require('node:test');
const assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');
const {mountMember}=require('./member-session.cjs');
const release={
  EXPO_PUBLIC_BUILD_CHANNEL:'production',
  EXPO_PUBLIC_API_URL:'https://api.mypromises.xyz',
  EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_live_'+Buffer.from('clerk.mypromises.xyz$').toString('base64')
};
const {registerHooks}=require('node:module');
const {pathToFileURL}=require('node:url');

// Run the real deck transitions without rendering or playing audio. Only
// roomMusic's score import is replaced, within this isolated test process.
const deckURL=pathToFileURL(require.resolve('../../mobile/roomMusic.mjs')).href;
const liveURL=pathToFileURL(require.resolve('../../modules/live/index.mjs')).href;
const stub='export {knownArrangement,scoreRate} from '+JSON.stringify(liveURL)+
  ';export function* renderScore(){yield;return new ArrayBuffer(64)}';
const scoreHook=registerHooks({
  resolve(specifier,context,next){
    if(context.parentURL===deckURL&&specifier==='../modules/live/index.mjs')
      return {url:'data:text/javascript,'+encodeURIComponent(stub),shortCircuit:true};
    return next(specifier,context);
  }
});
test.after(()=>scoreHook.deregister());
const {chapterText}=require('../../server/modules/media/providers/chapters.mjs');

const chapter=chapterText({chapter:'PSA.46',ref:'Psalm 46:1'});
const room={code:'AB1234',title:'Evening gathering',total:0,counts:{},phoneRelayAvailable:true};
const license='I have permission to broadcast this audio';
const broadcast='Share music with the gathering';

// Exercise the app, its actual account wrapper, player, deck and
// console. The in-memory Expo boundaries and this backend handle external I/O.
function backend({paid=true,accepted=true}={}) {
  const version='2026-12-14.2';
  const home={version,consent:accepted?{version,training:false}:null,ministers:[],requests:[]};
  return ({url,method,body,headers})=>{
    assert.equal(headers.authorization,'Bearer test-token');
    if(url==='/v1/me'||url==='/v1/me?access=1'){
      return Response.json({adFree:paid,access:paid?'subscription':'free',profile:{name:'Ada',age:32,gender:'undisclosed'},history:[],sync:true,journalLimit:paid?2000:140});
    }
    if(url==='/v1/operations'){
      if(method==='GET')return Response.json(home);
      assert.equal(body.action,'consent');
      assert.equal(body.accepted&&body.privacy,true);
      home.consent={version,training:false};
      return Response.json(home.consent);
    }
    if(url==='/v1/media?id=worried&chapter=WEB'){
      assert.equal(method,'GET');assert.equal(body,undefined);
      return Response.json(chapter);
    }
    assert.equal(url,'/v1/live');
    assert.equal(method,'POST');
    if(body.action==='rooms')return Response.json({rooms:[]});
    if(body.action==='create'){
      assert.deepEqual(Object.keys(body).sort(),['action','moodId','requestId','title']);
      assert.equal(body.title,room.title);assert.equal(body.moodId,null);
      return Response.json(room);
    }
    assert.equal(body.code,room.code);
    if(body.action==='roleInfo')return Response.json({code:room.code,guests:[],pending:[],waiting:0});
    if(body.action==='openRelay')return Response.json({error:'Denied'},{status:403});
    assert.fail('Unexpected live action '+body.action);
  };
}

const capture=()=>({started:0,stopped:0,requests:0,permission(){this.requests++;return {granted:false};}});
const liveActions=app=>app.calls.filter(row=>row.url==='/v1/live').map(row=>row.body.action);
async function listen(app,title) {
  await app.tap('Music');app.has('Promises music');
  await app.tap('Choose '+title);
}
async function play(app,title) {
  const before=app.deckEvents.length;
  await app.tap('Play '+title);
  // The stub yields once to preserve the asynchronous loading state.
  const deadline=Date.now()+6000;
  await act(async()=>{
    while(!app.deckEvents.includes('play',before)&&Date.now()<deadline){
      await new Promise(resolve=>setTimeout(resolve,20));
    }
  });
  app.has('Now playing');app.has('On repeat');
  assert.deepEqual(app.deckEvents.slice(before),['write','play']);
}

test('Listen keeps queue, source, instrumental preview and prayer on the correct back stack',async t=>{
  const app=await mountMember(t,{environment:release,platform:'android'});
  await app.tap('Music');await app.back();app.has('How are you feeling?');
  await listen(app,'Way Maker');app.has('Sinach');
  await app.tap('Music queue');await app.tap('Back');app.has('Go Live');app.has('Way Maker');
  await app.tap('Go Live');app.has('This Spotify track stays on your phone');
  await app.tap('Promises music');app.has('Use Still waters');
  await app.back();app.has('What will people hear?');
  await app.tap('Keep listening privately');app.has('Way Maker');
  await app.tap('Pray');app.has('Psalm 46:1');
  await app.tap('Back');app.has('Way Maker');app.has('Go Live');
  await app.tap('Minimise');app.has('How are you feeling?');
  await app.tap('Open Way Maker by Sinach');
  assert.deepEqual(app.links,[]);
  await app.tap('Play Way Maker in Spotify');
  assert.deepEqual(app.links,['https://open.spotify.com/track/4jJ0CynHMdzrgK5IOVMX08']);
  assert.deepEqual(app.calls.map(r=>r.url),['/v1/me','/v1/operations']);
  assert.deepEqual(app.shares,[]);assert.deepEqual(app.deckEvents,[]);
});

test('a member going offline keeps local listening and Scripture but cannot use Spotify or host',async t=>{
  const app=await mountMember(t,{environment:release,platform:'android'});
  await app.setOnline(false);
  await listen(app,'Still');app.has('Choose offline music');
  await app.tap('Go Live');await app.tap('Microphone');
  assert.match(app.alerts.at(-1).title,/offline/i);
  await app.tap('Keep listening privately');
  await app.tap('Choose offline music');await app.tap('Choose Rest');
  await play(app,'Rest');await app.tap('Go live with music');
  assert.equal(app.alerts.length,2);assert.match(app.alerts.at(-1).title,/offline/i);
  await app.tap('Read Psalm 46');app.has('God is our refuge');
  assert.ok(app.disabled('Continue in Bible.com'));
  await app.tap('Pray with this verse');await app.tap('Finish prayer');
  await app.back();app.has('Rest');app.has('Now playing');
  await app.tap('Pause music');app.has('Paused');
  await app.tap('Next track');app.has('Still');app.has('Choose offline music');
  assert.deepEqual(app.deckEvents.slice(-2),['release','delete']);
  await app.setOnline(true);app.has('Open in Spotify');
  assert.deepEqual(app.calls.map(r=>r.url),['/v1/me','/v1/operations']);
  assert.deepEqual(app.authLaunches,[]);assert.deepEqual(app.links,[]);
});

test('an offline launch and cancelled sign-in keep listening and hosting locked after reconnecting',async t=>{
  const app=await mount(t,{environment:release,configured:true,authLoaded:false,online:false,respond:backend()});
  const locked=()=>{
    assert.doesNotMatch(app.screen(),/Promises music|How are you feeling|Go Live|Open in Spotify|Music queue/i);
    assert.deepEqual(app.calls,[]);assert.deepEqual(app.links,[]);assert.deepEqual(app.deckEvents,[]);
  };
  locked();
  await app.setOnline(true);locked();
  await app.changeIdentity(null);locked();
  await app.tap('Continue with Google');app.has('Sign-in wasn’t completed');locked();
  assert.equal(app.authLaunches.length,1);
});

test('signed-in listening passes the active instrumental into a gathering without starting a microphone or relay',async t=>{
  const audioCapture=capture();
  const app=await mount(t,{environment:release,signedIn:true,platform:'android',respond:backend(),audioCapture});
  await listen(app,'Lift');await play(app,'Lift');
  await app.tap('Go live with music');
  app.has('Your instrumental stays private');
  assert.ok(app.disabled('Start session'));assert.deepEqual(liveActions(app),[]);
  await app.input(room.title);await app.tap('Start session');
  app.has('Playing privately on repeat');app.has('Pause your music to use the microphone');
  assert.deepEqual(liveActions(app),['create','roleInfo']);
  assert.ok(app.disabled(broadcast));
  await app.tap('Show QR code');app.has('Hide QR code');
  await app.tap('Share invite');
  assert.equal(app.shares.length,1);
  assert.ok(app.shares[0].message.includes('https://live.mypromises.xyz/j/'+room.code));
  assert.doesNotMatch(app.shares[0].message,/Lift|test-token|Ella|Spotify/);
  await app.tap(license);
  assert.equal(app.disabled(broadcast),false);
  assert.ok(app.disabled('Start phone microphone'));
  assert.deepEqual(liveActions(app),['create','roleInfo']);
  await app.tap(broadcast);
  assert.deepEqual(app.calls.at(-1).body,{action:'openRelay',code:room.code,licensed:true,mode:'phone'});
  app.has('Access changed');
  assert.doesNotMatch(app.screen(),/Share music with the gathering|Start phone microphone/);
  await app.tap('Back to music');app.has('Lift');app.has('Now playing');
  assert.equal(audioCapture.requests,0);assert.equal(audioCapture.started,0);
  assert.deepEqual(app.deckEvents,['write','play']);
  assert.deepEqual(app.links,[]);
});

test('a free host gets no instrumental share control despite an available phone relay',async t=>{
  const audioCapture=capture();
  const app=await mount(t,{environment:release,signedIn:true,respond:backend({paid:false}),audioCapture});
  await listen(app,'Still');await app.tap('Go Live');
  await app.tap('Promises music');await app.tap('Use Still waters');
  await app.input(room.title);await app.tap('Start session');
  app.has('A Pro account is required to share music');
  assert.ok(!app.screen().includes(broadcast));
  assert.deepEqual(liveActions(app),['create','roleInfo']);
  assert.equal(audioCapture.requests,0);assert.equal(audioCapture.started,0);
  await app.tap('Back to music');app.has('Still waters');app.has('Paused');
});

test('a new member must sign in and accept the terms before choosing an encoder, without automatically creating a session',async t=>{
  const app=await mount(t,{environment:release,configured:true,authSucceeds:true,confirm:false,respond:backend({accepted:false})});
  await app.tap('Continue with Google');
  assert.equal(app.authLaunches.length,1);assert.deepEqual(app.calls,[]);
  await app.changeIdentity('Ada');app.has('Before you begin');
  assert.doesNotMatch(app.screen(),/Promises music|Go Live|Connect an encoder/i);
  await app.tap('I accept the terms');await app.tap('I’ve read');await app.tap('Continue');
  await listen(app,'Still');await app.tap('Go Live');await app.tap('Connect an encoder');
  app.has('Connect your encoder after creating the room');
  assert.deepEqual(liveActions(app),[]);
  await app.back();app.has('Your gatherings');await app.back();app.has('Go Live');
  assert.deepEqual(liveActions(app),['rooms']);assert.deepEqual(app.links,[]);
});

test('a signed-in chapter opens only on request, keeps playback, and clears the deck and history on account switch',async t=>{
  const app=await mount(t,{environment:release,signedIn:true,respond:backend()});
  await listen(app,'Still waters');await play(app,'Still waters');
  await app.tap('Read Psalm 46');app.has('God is our refuge');
  assert.ok(!app.calls.some(row=>row.url.includes('chapter=')));
  await app.tap('Read chapter · WEB');app.has('There is a river');
  assert.equal(app.calls.filter(row=>row.url.includes('chapter=')).length,1);
  await app.tap('Open Still waters by Promises');app.has('Now playing');
  await app.tap('Minimise');await app.tap('Journey');await app.tap('History');await app.tap('Music');
  app.has('Still waters');
  await app.changeIdentity('Sam');
  assert.deepEqual(app.deckEvents.slice(-2),['release','delete']);
  await app.tap('Journey');await app.tap('History');await app.tap('Music');
  assert.doesNotMatch(app.screen(),/Still waters/);
  assert.deepEqual(app.shares,[]);assert.deepEqual(app.links,[]);
});

test('choosing a different history item retires the audible score and selects the correct one in the console',async t=>{
  const app=await mount(t,{environment:release,signedIn:true,respond:backend(),audioCapture:capture()});
  await listen(app,'Lift');await play(app,'Lift');await app.tap('Minimise');
  await listen(app,'Rest');await play(app,'Rest');await app.tap('Minimise');
  await app.tap('Journey');await app.tap('History');await app.tap('Music');await app.tap('Listen to Lift by Promises');
  app.has('Lift');app.has('Paused');
  assert.deepEqual(app.deckEvents.slice(-3),['pause','release','delete']);
  await app.tap('Go live with music');await app.input(room.title);await app.tap('Start session');
  app.has('Play Lift');assert.ok(app.disabled(broadcast));
  assert.deepEqual(liveActions(app),['create','roleInfo']);
  await app.tap('Back to music');app.has('Lift');app.has('Paused');
});

test('signing out during host setup clears the active instrumental before a different member signs in',async t=>{
  const app=await mount(t,{environment:release,signedIn:true,authSucceeds:true,respond:backend(),audioCapture:capture()});
  await listen(app,'Lift');await play(app,'Lift');await app.tap('Go live with music');
  app.has('Your instrumental stays private');
  await app.changeIdentity(null);
  assert.deepEqual(app.deckEvents.slice(-3),['pause','release','delete']);
  assert.doesNotMatch(app.screen(),/Lift|Your instrumental stays private|Start session/);
  await app.tap('Continue with Google');assert.equal(app.authLaunches.length,1);
  await app.changeIdentity('Sam');app.has('How are you feeling?');
  assert.doesNotMatch(app.screen(),/Lift|Your instrumental stays private|Start session/);
  await app.tap('Journey');await app.tap('History');await app.tap('Music');
  assert.doesNotMatch(app.screen(),/Lift/);
  assert.equal(app.deckEvents.filter(e=>e==='play').length,1);
  assert.deepEqual(liveActions(app),[]);assert.deepEqual(app.shares,[]);
});

test('returning from host setup never displays a Promises instrumental as a Spotify recording',async t=>{
  const app=await mount(t,{environment:release,signedIn:true,respond:backend()});
  await listen(app,'Way Maker');await app.tap('Go Live');
  await app.tap('Promises music');await app.tap('Use Still waters');
  await app.tap('Back to gatherings');app.has('Your gatherings');await app.back();
  app.has('Still waters');app.has('Go live with music');app.has('Paused');
  assert.doesNotMatch(app.screen(),/Promises · Spotify/);
  assert.deepEqual(liveActions(app),['rooms']);assert.deepEqual(app.links,[]);assert.deepEqual(app.deckEvents,[]);
});

test('a free member builds a capped list and opens each verified Spotify link explicitly, even after returning',async t=>{
  const {localMedia,readings}=require('../../modules/recommendations/index.mjs');
  let lookups=0;
  const base=backend({paid:false});
  const app=await mount(t,{environment:release,signedIn:true,platform:'android',respond:req=>{
    if(!req.url.startsWith('/v1/media?'))return base(req);
    const {url,method,body,headers}=req;
    assert.equal(method,'GET');assert.equal(body,undefined);assert.equal(headers.authorization,undefined);
    const key=/^\/v1\/media\?id=([a-z0-9-]+)$/.exec(url)?.[1];
    const row=readings.find(entry=>entry.key===key);
    assert.ok(row);
    return Response.json({...localMedia(row),sources:{music:'spotify'},durationMs:450000,
      spotifyUrl:'https://open.spotify.com/track/'+String(++lookups).padStart(22,'0')});
  }});
  await app.tap('Music');assert.equal(lookups,0);
  await app.tap('Build my queue');
  app.has('15:00 · 2 songs');assert.deepEqual(app.links,[]);
  await app.tap('Select queued song Still');
  assert.ok(app.disabled('Previous track'));app.has('1 of 2');
  await app.tap('Next track');app.has('2 of 2');assert.ok(app.disabled('Next track'));
  assert.deepEqual(app.links,[]);
  await app.tap('Open in Spotify');
  assert.deepEqual(app.links,['https://open.spotify.com/track/'+'2'.padStart(22,'0')]);
  const start=lookups;
  await app.tap('Minimise');await app.tap('Music');
  app.has('15:00 · 2 songs');assert.equal(lookups,start);
  await app.setOnline(false);assert.doesNotMatch(app.screen(),/15:00|Build my queue/);
  await app.setOnline(true);app.has('15:00 · 2 songs');assert.deepEqual(app.deckEvents,[]);
});

test('a signed-in listening list starts from the saved passage, hides prayer text and clears on account change',async t=>{
  const {localMedia,readings}=require('../../modules/recommendations/index.mjs');
  const base=backend(),row=readings.find(r=>r.key==='grateful');
  const when=new Date();when.setMinutes(when.getMinutes()-when.getTimezoneOffset());
  const today=when.toISOString().slice(0,10);
  let first=true;
  const queries=[];
  const app=await mount(t,{environment:release,signedIn:true,platform:'android',respond:async req=>{
    if(req.url.startsWith('/v1/media?')){
      const key=/^\/v1\/media\?id=([a-z0-9-]+)$/.exec(req.url)?.[1];
      assert.equal(req.headers.authorization,undefined);
      assert.equal(req.body,undefined);
      queries.push(key);
      return Response.json({...localMedia(readings.find(r=>r.key===key)),sources:{music:'spotify'},
        spotifyUrl:'https://open.spotify.com/track/'+String(queries.length).padStart(22,'0'),durationMs:300000});
    }
    const result=base(req);
    if(first&&req.url==='/v1/me'){
      first=false;
      return Response.json({...await result.json(),history:[{moodId:row.id,ref:row.ref,day:today,
        context:{moodIds:[row.id],prayer:'Keep these words private.',source:'Your own words'}}]});
    }
    return result;
  }});
  await app.tap('Music');app.has('For this moment');await app.tap('Build my queue');
  assert.equal(queries[0],row.key);app.has('15:00 · 3 songs');
  await app.tap('Select queued song Gratitude');app.has('1 of 3');app.has('Read Psalm 107');
  assert.doesNotMatch(app.screen(),/Keep these words private/);
  await app.changeIdentity('Sam');await app.tap('Music');app.has('Build my queue');
  assert.doesNotMatch(app.screen(),/15:00|Keep these words private/);
  assert.deepEqual(app.links,[]);
});

test('searching the full library and choosing the private player never starts audio or opens Spotify without a tap',async t=>{
  const app=await mountMember(t,{environment:release,platform:'android'});
  await app.tap('Music');await app.tap('Browse all 38 songs');
  await app.input('Jireh');
  app.has('Jireh');assert.doesNotMatch(app.screen(),/Way Maker/);
  await app.tap('Choose Jireh');assert.equal(app.disabled('Play Jireh in Spotify'),false);
  assert.deepEqual(app.links,[]);
  await app.tap('Music queue');await app.tap('Play from this phone');app.has('Choose audio files');
  await app.back();app.has('Music queue');
  assert.deepEqual(app.links,[]);
});
