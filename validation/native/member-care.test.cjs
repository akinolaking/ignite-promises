const test=require('node:test');
const assert=require('node:assert/strict');
const {mount}=require('./harness.cjs');

const id='7aae7d91-cafe-4600-8951-ea2a4f42d192';
const version='2026-12-14.2';
const minister={name:'Miriam',ministry:'Olive Grove',key:'8'.repeat(32)};
const care={id,kind:'care',minister:minister.name,recipientKey:minister.key,status:'responded',
  message:'Current private note',reply:'Current private reply',turns:[{message:'Earlier note',reply:'Earlier reply'}]};
const owner={owner:true,linkId:id,name:'Grace',unverified:false,pending:false};
function fixture({rows=[],partner=owner,failRefresh=false,invalidToken=false}={}) {
  const changes=[];
  const home={version,consent:{version,training:false},ministers:[minister],requests:rows};
  async function respond({url,body,method,headers}){
    if(url.startsWith('/v1/media'))return Response.json({}, {status:503});
    assert.equal(headers.authorization,'Bearer test-token');
    if(url.startsWith('/v1/me'))return Response.json({adFree:true,access:'subscription',sync:true,profile:{name:'Ada',age:32,gender:'undisclosed'},history:[],journalLimit:2000});
    if(url==='/v1/operations'){
      if(method==='GET')return changes.length&&failRefresh?Response.json({}, {status:503}):Response.json(home);
      changes.push(body);
      if(body.action==='care'){
        home.requests=[{...care,status:'open',message:body.message,reply:null,turns:[]}];
        return Response.json({id,status:'open'});
      }
      if(body.action==='withdraw'){
        home.requests=[];
        return Response.json({id,status:'withdrawn'});
      }
      if(body.action==='concern'){
        home.requests=[{...care,status:'closed',stopped:true}];
        return Response.json({id});
      }
      assert.fail(body.action);
    }
    assert.equal(url,'/v1/partners');
    if(method==='GET')return Response.json({links:[partner]});
    changes.push(body);
    if(body.action==='prepare')return Response.json(invalidToken?{}:{token:'b'.repeat(64)});
    if(body.action==='share'){
      partner={...partner,feeling:'Sad'};
      return Response.json({shared:true});
    }
    assert.fail(body.action);
  }
  return {respond,changes};
}

test('personal care preview includes the chosen minister and reply preference, and never submits on edit or resume',async t=>{
  const data=fixture();
  const app=await mount(t,{signedIn:true,confirm:false,respond:data.respond});
  await app.tap('you');await app.tap('Account settings');await app.tap('Give my life to Christ');
  await app.tap('I’m 18 or older');await app.tap('Miriam');
  await app.input('  My own message.  ');
  await app.tap('Reply preferences');await app.tap('Yoruba');await app.tap('Evening');
  await app.tap('Review message');
  app.has('Miriam will receive');app.has('Olive Grove');app.has('My own message.');app.has('Yoruba · Evening UTC');
  assert.ok(app.disabled('Send request'));
  await app.tap('Send this message');
  await app.setAppState('background');
  assert.doesNotMatch(app.screen(),/Miriam|My own message|Yoruba/);
  await app.setAppState('active');
  assert.ok(app.disabled('Send request'));
  await app.tap('Edit message');await app.input('New draft');await app.tap('Review message');
  assert.ok(app.disabled('Send request'));
  assert.deepEqual(data.changes,[]);
  await app.tap('Send this message');await app.tap('Send request');
  const [{requestId,...request}]=data.changes;
  assert.equal(data.changes.length,1);
  assert.match(requestId,/^[0-9a-f-]{36}$/);
  assert.deepEqual(request,{action:'care',adult:true,minister:minister.key,consent:true,
    message:'New draft',language:'Yoruba',window:'Evening'});
});

test('member history is private by default, withdrawal can be cancelled and confirmed erasure survives a refresh failure',async t=>{
  const {respond,changes}=fixture({rows:[care],failRefresh:true});
  const app=await mount(t,{signedIn:true,respond,confirm:false});
  await app.tap('you');await app.tap('Account settings');await app.tap('Help and support');
  app.has('Reply received');
  const privateText=/Current private|Earlier note|Earlier reply/;
  assert.doesNotMatch(app.screen(),privateText);
  await app.tap('Show messages');app.has(care.message);app.has(care.turns[0].reply);
  await app.setAppState('background');assert.doesNotMatch(app.screen(),privateText);
  await app.setAppState('active');assert.doesNotMatch(app.screen(),privateText);
  await app.tap('Withdraw');await app.chooseAlert('Keep');
  assert.deepEqual(changes,[]);app.has(id);
  await app.tap('Withdraw');await app.chooseAlert('Withdraw');
  assert.deepEqual(changes,[{action:'withdraw',id}]);
  assert.doesNotMatch(app.screen(),privateText);assert.ok(!app.screen().includes(id));
  app.has('Refresh Your requests');
  await app.tap('Back');await app.tap('Help and support');assert.ok(!app.screen().includes(id));
});

test('changing optional safeguarding evidence requires fresh consent and only submits the selected scope',async t=>{
  const {respond,changes}=fixture({rows:[care]});
  const app=await mount(t,{signedIn:true,respond,confirm:false});
  await app.tap('you');await app.tap('Account settings');await app.tap('Help and support');await app.tap('Raise a concern');
  await app.tap('Pressure or coercion');await app.tap('Stop this conversation');
  assert.equal(app.disabled('Stop contact and report'),false);
  await app.tap('Include only the latest');
  assert.ok(app.disabled('Stop contact and report'));
  await app.tap('Include only the latest');await app.tap('Stop this conversation');
  await app.tap('Stop contact and report');
  assert.deepEqual(changes,[{action:'concern',id,reason:'pressure',evidence:false,consent:true}]);
  app.has('Awaiting independent review');
  assert.doesNotMatch(app.screen(),/Reply to minister|Choose another minister|Current private/);
});

async function previewShare(t,options) {
  const {respond,changes}=fixture(options);
  const app=await mount(t,{signedIn:true,respond,confirm:false});
  await app.tap('Check in');await app.tap('Choose feelings');await app.tap('Sad');
  await app.tap('Review my feelings');await app.tap('Open my Promise');
  await app.tap('Share with my prayer partner');
  app.has('Only this feeling will be visible to Grace');app.has('Your notes stay private');
  await app.tap('Share “Sad”');
  assert.deepEqual(changes,[]);
  return {app,changes};
}

test('one-time partner approval binds the label to the current recipient, then hides the completed share',async t=>{
  const {app,changes}=await previewShare(t);
  await app.chooseAlert('Confirm');
  assert.equal(changes.length,2);
  const {confirmedAt}=changes[0];
  assert.ok(Number.isSafeInteger(confirmedAt));
  const choice={id,moodId:'sad',scope:'once',confirmedAt};
  assert.deepEqual(changes,[{...choice,action:'prepare'},{...choice,action:'share',token:'b'.repeat(64)}]);
  app.has('Last shared · Sad');
  assert.doesNotMatch(app.screen(),/Share “Sad”/);
});

test('a previous partner approval cannot be reused after the app has been backgrounded',async t=>{
  const {app,changes}=await previewShare(t);
  await app.setAppState('background');assert.doesNotMatch(app.screen(),/Grace|Sad/);
  await app.setAppState('active');await app.chooseAlert('Confirm');
  assert.deepEqual(changes,[]);
});

test('missing partner preparation token never sends a share',async t=>{
  const {app,changes}=await previewShare(t,{invalidToken:true});
  await app.chooseAlert('Confirm');
  assert.deepEqual(changes.map(x=>x.action),['prepare']);
  app.has('Couldn’t confirm your partnership');
});
