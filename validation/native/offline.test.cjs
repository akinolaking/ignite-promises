const test=require('node:test');
const assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');

const prior='a'.repeat(64);
const later='b'.repeat(64);
const day=new Date().toLocaleDateString('sv-SE');

function member() {
  const state={conflict:false,expired:false};
  function respond({url,method,body}) {
    if(url==='/v1/me'||url==='/v1/me?access=1'){
      if(state.expired)return Response.json({}, {status:401});
      return Response.json({
        profile:{name:'Ada',age:32,gender:'undisclosed'}, history:[{day,moodId:'worried',ref:'Psalm 46:1',reflection:'Earlier note',revision:prior}],
        sync:true, adFree:false, access:'free', entryRevisions:true, journalLimit:140,
      });
    }
    if(url==='/v1/operations')return Response.json({version:'current',consent:{version:'current'}});
    if(url.startsWith('/v1/media'))return Response.json(null,{status:503});
    assert.equal(url,'/v1/entries');
    assert.equal(method,'POST');
    assert.equal(body.expectedRevision,prior);
    return state.conflict?Response.json({code:'entry_changed'},{status:409}):
      Response.json({...body,revision:later});
  }
  return {state,respond};
}

async function keepDraft(app) {
  await app.tap('you');
  await app.tap('Account settings');
  await app.tap('Storage and offline use');
  const toggle=app.root.findByProps({accessibilityLabel:'Keep drafts offline'});
  await act(async()=>toggle.props.onValueChange(true));
  await app.setOnline(false);
  await app.tap('Back');
  await app.tap('Done');
  await app.tap('journey');
  await app.tap('Worried');
  await app.tap('Read reflection');
  await app.input('A private offline edit');
  await app.tap('Keep offline draft');
  app.has('Reconnect to save this draft');
  app.has('A private offline edit');
  assert.equal(app.disabled('Sync offline draft'),true);
  assert.equal(app.calls.filter(req=>req.url==='/v1/entries').length,0);
  assert.doesNotMatch(JSON.stringify([...app.stored]),/private offline edit|Earlier note/);
}

test('cold start can use the bundled guest check-in while Clerk is still loading',async t=>{
  const app=await mount(t,{configured:true,authLoaded:false,online:false,firstUse:true,respond:()=>{
    assert.fail('Offline guest should make no network request');
  }});
  await app.tap('Continue offline as guest');
  app.has('Offline guest mode');
  await app.tap('Go live');app.has('Return online to join or host');await app.back();
  await app.tap('Check in');await app.tap('Type it out');
  await app.input('I am worried about tomorrow');
  await app.tap('Find my feeling');await app.tap('Worried');await app.tap('See my Promise');
  app.has('Psalm 46');app.has('Spotify playback needs a connection');
  assert.equal(app.root.findAllByProps({accessibilityRole:'link'}).some(link=>link.props.disabled===true),true);
  await app.tap('Write a reflection');await app.input('Only in this session');
  await app.tap('Keep for this session');
  app.has('Saved on this device until you close the app');
  assert.equal(app.calls.length,0);
  assert.doesNotMatch(JSON.stringify([...app.stored]),/Only in this session/);
  await app.tap('you');await app.tap('Return online');await app.chooseAlert('Leave');
  app.has('Continue offline as guest');
});

test('signed-in offline draft is not saved until explicitly retried and acknowledged',async t=>{
  const app=await mount(t,{signedIn:true,respond:member().respond});
  await keepDraft(app);
  await app.back();app.has('Review offline draft');
  await app.setOnline(true);
  assert.equal(app.calls.filter(req=>req.url==='/v1/entries').length,0);
  await app.tap('Review offline draft');await app.tap('Sync offline draft');
  app.has('Saved to Journey.');
  assert.equal(app.calls.filter(req=>req.url==='/v1/entries').length,1);
  await app.tap('Worried');await app.tap('Read reflection');
  assert.equal(app.field(),'A private offline edit');
});

test('a lost save acknowledgement retains the same offline payload for explicit retry',async t=>{
  const service=member();
  let committed;
  const app=await mount(t,{signedIn:true,respond:req=>{
    if(req.url!=='/v1/entries')return service.respond(req);
    if(committed){
      assert.deepEqual(req.body,committed);
      return service.respond(req);
    }
    committed=req.body;
    return Response.json({}, {status:503});
  }});
  await keepDraft(app);
  await app.setOnline(true);await app.tap('Sync offline draft');
  app.has('Couldn’t confirm this draft');app.has('A private offline edit');
  assert.doesNotMatch(app.screen(),/Saved to Journey\./);
  await app.tap('Sync offline draft');app.has('Saved to Journey.');
  assert.equal(app.calls.filter(req=>req.url==='/v1/entries').length,2);
});

test('conflicting offline edit remains available without overwriting Journey or following another user',async t=>{
  const service=member();
  const app=await mount(t,{signedIn:true,respond:service.respond,confirm:false});
  await keepDraft(app);
  service.state.conflict=true;
  await app.setOnline(true);await app.tap('Sync offline draft');
  app.has('Journey changed on another device');
  app.has('A private offline edit');
  assert.equal(app.disabled('Sync offline draft'),true);
  await app.tap('Refresh saved Journey');await app.chooseAlert('Refresh');
  await app.tap('Worried');await app.tap('Read reflection');
  assert.equal(app.field(),'Earlier note');
  assert.equal(app.calls.filter(req=>req.url==='/v1/entries').length,1);
  await app.changeIdentity('Another member');
  await app.tap('journey');
  assert.doesNotMatch(app.screen(),/private offline edit|Review offline draft/);
});

test('a revoked signed session clears the offline draft and private screen',async t=>{
  const service=member();
  const app=await mount(t,{signedIn:true,respond:service.respond});
  await keepDraft(app);
  service.state.expired=true;
  await app.setOnline(true);await app.setAppState('active');
  app.has('Your session has ended');
  assert.doesNotMatch(app.screen(),/private offline edit|Review offline draft|Earlier note/);
  assert.equal(app.calls.filter(req=>req.url==='/v1/entries').length,0);
});
