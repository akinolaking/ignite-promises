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
const {chapterText}=require('../../modules/recommendations/index.mjs');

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
  await app.tap('Music');app.has('Music for gatherings');
  if (title==='In the quiet') return app.tap('Select queued song '+title);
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
  await listen(app,'In the quiet');app.has('Promises · Instrumental');
  await app.tap('Music queue');await app.tap('Back');app.has('Go Live');app.has('In the quiet');
  await app.tap('Go Live');app.has('Your private queue stays on this phone');
  await app.tap('Promises music');app.has('Use Still waters');
  await app.back();app.has('What will people hear?');
  await app.tap('Keep listening privately');app.has('In the quiet');
  await app.tap('Pray');app.has('Psalm 46:1');
  await app.tap('Back');app.has('In the quiet');app.has('Go Live');
  await app.tap('Minimise');app.has('How are you feeling?');
  await app.tap('Open In the quiet by Promises');
  assert.deepEqual(app.links,[]);
  assert.deepEqual(app.deckEvents,[]);
  await app.tap('Play In the quiet');app.has('Now playing');
  assert.deepEqual(app.links,[]);assert.doesNotMatch(app.screen(),/Spotify/);
  assert.deepEqual(app.calls.map(r=>r.url),['/v1/me','/v1/operations']);
  assert.deepEqual(app.shares,[]);assert.deepEqual(app.deckEvents,['play']);
});

test('a member going offline keeps local listening and Scripture and cannot host',async t=>{
  const app=await mountMember(t,{environment:release,platform:'android'});
  await app.setOnline(false);
  await listen(app,'In the quiet');app.has('In the quiet');
  await app.tap('Go Live');await app.tap('Microphone');
  assert.match(app.alerts.at(-1).title,/offline/i);
  await app.tap('Keep listening privately');
  await app.tap('Music queue');await app.tap('Choose Rest');
  await play(app,'Rest');await app.tap('Go live with music');
  assert.equal(app.alerts.length,2);assert.match(app.alerts.at(-1).title,/offline/i);
  await app.tap('Read Psalm 46');app.has('God is our refuge');
  assert.ok(app.disabled('Continue in Bible.com'));
  await app.tap('Pray with this verse');await app.tap('Finish prayer');
  await app.back();app.has('Rest');app.has('Now playing');
  await app.tap('Pause music');app.has('Paused');
  assert.ok(app.disabled('Next track'));await app.tap('Previous track');app.has('Lift');
  assert.deepEqual(app.deckEvents.slice(-2),['release','delete']);
  await app.setOnline(true);app.has('Lift');assert.doesNotMatch(app.screen(),/Spotify/);
  assert.deepEqual(app.calls.map(r=>r.url),['/v1/me','/v1/operations']);
  assert.deepEqual(app.authLaunches,[]);assert.deepEqual(app.links,[]);
});

test('an offline launch and cancelled sign-in keep listening and hosting locked after reconnecting',async t=>{
  const app=await mount(t,{environment:release,configured:true,authLoaded:false,online:false,respond:backend()});
  const locked=()=>{
    assert.doesNotMatch(app.screen(),/Play this queue|How are you feeling|Go Live|Music for gatherings|Music queue/i);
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
  await listen(app,'In the quiet');await app.tap('Go Live');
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
  assert.doesNotMatch(app.screen(),/Play this queue|Go Live|Connect an encoder/i);
  await app.tap('I accept the terms');await app.tap('I’ve read');await app.tap('Continue');
  await listen(app,'In the quiet');await app.tap('Go Live');await app.tap('Connect an encoder');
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
  assert.equal(app.calls.filter(row=>row.url.includes('chapter=')).length,0);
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
  await listen(app,'In the quiet');await app.tap('Go Live');
  await app.tap('Promises music');await app.tap('Use Still waters');
  await app.tap('Back to gatherings');app.has('Your gatherings');await app.back();
  app.has('Still waters');app.has('Go live with music');app.has('Paused');
  assert.doesNotMatch(app.screen(),/Promises · Spotify/);
  assert.deepEqual(liveActions(app),['rooms']);assert.deepEqual(app.links,[]);assert.deepEqual(app.deckEvents,[]);
});

const {originals,forMoment,clock}=require('../../mobile/soundtrack.mjs');
function checkQueue(app,tracks) {
  const ms=tracks.reduce((sum,row)=>sum+row.durationMs,0);
  assert.ok(tracks.length>=2&&ms<=900000);
  assert.equal(new Set(tracks.map(t=>t.key)).size,tracks.length);
  app.has(tracks.length+' songs · '+clock(ms/1000)+' · Available offline');
  tracks.forEach(t=>app.has(t.title));
  assert.doesNotMatch(app.screen(),/https?:/i);
  assert.equal(app.screen().includes('Connect Spotify'),false);
}

test('a free member plays a capped in-app queue across offline and online sessions',async t=>{
  const app=await mount(t,{environment:release,signedIn:true,platform:'android',respond:backend({paid:false})});
  const queue=forMoment(null);
  await app.tap('Music');checkQueue(app,queue);
  assert.deepEqual(app.deckEvents,[]);
  await app.setOnline(false);checkQueue(app,queue);
  await app.tap('Play this queue');
  app.has(queue[0].title);app.has('Now playing');
  assert.ok(app.disabled('Previous track'));
  await app.tap('Next track');app.has(queue[1].title);app.has('Now playing');
  assert.deepEqual(app.deckEvents,['play','pause','release','play']);
  await app.tap('Minimise');await app.tap('Music');checkQueue(app,queue);
  await app.setOnline(true);checkQueue(app,queue);
  await app.tap('Back');await app.tap('Open '+queue[1].title+' by Promises');
  app.has('Now playing');app.has(queue[1].title);
  for(const item of queue.slice(2)){
    await app.tap('Next track');app.has(item.title);app.has('Now playing');
  }
  assert.ok(app.disabled('Next track'));
  assert.deepEqual(app.links,[]);assert.ok(!app.calls.some(r=>r.url.startsWith('/v1/media')));
});

test('a signed-in listening list starts from the saved passage, hides prayer text and clears on account change',async t=>{
  const {readings}=require('../../modules/recommendations/index.mjs');
  const base=backend(),row=readings.find(r=>r.key==='grateful');
  const when=new Date();when.setMinutes(when.getMinutes()-when.getTimezoneOffset());
  const today=when.toISOString().slice(0,10);
  let first=true;
  const app=await mount(t,{environment:release,signedIn:true,platform:'android',respond:async req=>{
    const result=base(req);
    if(first&&req.url==='/v1/me'){
      first=false;
      return Response.json({...await result.json(),history:[{moodId:row.id,ref:row.ref,day:today,
        context:{moodIds:[row.id],prayer:'Keep these words private.',source:'Your own words'}}]});
    }
    return result;
  }});
  const queue=forMoment({moodIds:[row.id],ref:row.ref});
  await app.tap('Music');app.has('For this moment');checkQueue(app,queue);
  await app.tap('Select queued song '+queue[0].title);app.has('Read Psalm 107');
  assert.doesNotMatch(app.screen(),/Keep these words private/);
  await app.tap('Play '+queue[0].title);app.has('Now playing');
  await app.changeIdentity('Sam');await app.tap('Music');app.has('A quiet pause');
  assert.deepEqual(app.deckEvents.slice(-2),['pause','release']);
  assert.doesNotMatch(app.screen(),/For this moment|Keep these words private/);
  assert.deepEqual(app.links,[]);
});

test('library search, player selection and private files stay in Promises and only play on request',async t=>{
  const app=await mountMember(t,{environment:release,platform:'android'});
  assert.ok(originals.length>32);
  await app.tap('Music');await app.tap('Browse all '+originals.length+' songs');
  await app.input('Grace for today');
  app.has('Grace for today');assert.doesNotMatch(app.screen(),/In the quiet/);
  await app.tap('Choose Grace for today');assert.equal(app.disabled('Play Grace for today'),false);
  assert.ok(app.disabled('Next track'));
  assert.deepEqual(app.links,[]);assert.deepEqual(app.deckEvents,[]);
  await app.tap('Play Grace for today');app.has('Now playing');
  await app.tap('Music queue');await app.tap('Play from this phone');app.has('Choose audio files');
  assert.deepEqual(app.deckEvents,['play','pause','release']);
  await app.back();app.has('Music queue');
  assert.deepEqual(app.links,[]);
});

test('a private queue is retired before selecting a gathering instrumental and no track is shared automatically', async t=>{
  const audioCapture=capture();
  const app=await mount(t,{environment:release,signedIn:true,respond:backend(),audioCapture});
  await app.tap('Music');await app.tap('Play this queue');app.has('Now playing');
  await app.tap('Go Live');app.has('Your private queue stays on this phone');
  await app.tap('Promises music');await app.tap('Use Still waters');
  assert.deepEqual(app.deckEvents,['play','pause','release']);
  assert.deepEqual(liveActions(app),[]);
  await app.input(room.title);await app.tap('Start session');
  app.has('Play Still waters');assert.ok(app.disabled(broadcast));
  assert.deepEqual(liveActions(app),['create','roleInfo']);
  assert.equal(audioCapture.requests,0);
  await app.tap('Back to music');app.has('Still waters');app.has('Paused');
  assert.deepEqual(app.links,[]);
});


test('a pause from the in-app player permits resume without restarting the track',async t=>{
  const app=await mount(t,{environment:release,signedIn:true,respond:backend()});
  await app.tap('Music');await app.tap('Play this queue');app.has('Now playing');
  await app.tap('Pause music');
  const title=forMoment(null)[0].title;
  assert.equal(app.disabled('Play '+title),false);
  await app.tap('Play '+title);app.has('Now playing');
  assert.deepEqual(app.deckEvents,['play','pause','play']);
  assert.deepEqual(app.links,[]);
});

test('choosing a later song keeps access to earlier items once playback begins',async t=>{
  const app=await mount(t,{environment:release,signedIn:true,respond:backend()});
  const queue=forMoment(null);
  await app.tap('Music');await app.tap('Select queued song '+queue[2].title);
  await app.tap('Play '+queue[2].title);app.has('Now playing');
  assert.equal(app.disabled('Previous track'),false);
  await app.tap('Previous track');app.has(queue[1].title);app.has('Now playing');
  await app.tap('Previous track');app.has(queue[0].title);app.has('Now playing');
  assert.equal(app.disabled('Previous track'),true);
  assert.deepEqual(app.links,[]);
});

test('opening an earlier original from Journey stops the current song and keeps the selected title',async t=>{
  const app=await mount(t,{environment:release,signedIn:true,respond:backend()});
  await app.tap('Music');await app.tap('Play this queue');
  const [first,second]=forMoment(null);
  await app.tap('Next track');app.has(second.title);app.has('Now playing');
  await app.tap('Minimise');await app.tap('Journey');await app.tap('History');await app.tap('Music');
  await app.tap('Listen to '+first.title+' by Promises');
  app.has(first.title);
  assert.deepEqual(app.deckEvents.slice(-2),['pause','release']);
  await app.tap('Minimise');app.has('History');
  await app.link('ignitepromises://widget/player');app.has(first.title);
  assert.deepEqual(app.links,[]);
});

test('each saved passage reopens a stable queue within 15 minutes and the full catalogue is reachable',()=>{
  const {readings}=require('../../modules/recommendations/index.mjs');
  const found=new Set();
  for (const row of readings) {
    const moment={moodIds:[row.id],ref:row.ref};
    const queue=forMoment(moment);
    assert.deepEqual(queue,forMoment({...moment,prayer:'Private text'}));
    assert.ok(queue.length>1);
    assert.equal(new Set(queue.map(t=>t.key)).size,queue.length);
    assert.ok(queue.reduce((total,t)=>total+t.durationMs,0)<=900000);
    queue.forEach(t=>found.add(t.key));
  }
  assert.deepEqual(found,new Set(originals.map(t=>t.key)));
});

test('artwork-enabled private worship player keeps explicit playback, matching bundled cover and Scripture entry',async t=>{
  const app=await mountMember(t,{environment:{...release,EXPO_PUBLIC_PROMISES_ARTWORK_V5:'true'},platform:'android',width:320,height:540,fontScale:1.6});
  const cover=(id)=>app.root.findAllByType('Image').find(node=>node.props.testID===id)?.props.source?.uri;
  await app.tap('Music');
  assert.ok(app.root.findAllByType('Image').some(node=>node.props.testID==='music-track-cover'));
  await app.tap('Select queued song In the quiet');app.has('In the quiet');
  assert.equal(cover('music-playing-cover'),'asset://cover-reflection.png');
  assert.deepEqual(app.deckEvents,[]);
  await app.tap('Read Psalm 46');app.has('God is our refuge');
  await app.tap('Pray with this verse');
  assert.equal(cover('scripture-prayer-art'),'asset://bible-open-book.png');
  await app.tap('Finish prayer');app.has('God is our refuge');
  assert.deepEqual(app.deckEvents,[]);assert.deepEqual(app.shares,[]);assert.deepEqual(app.links,[]);
});
