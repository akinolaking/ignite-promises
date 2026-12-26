const test=require('node:test');
const assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');
const {randomUUID}=require('node:crypto');
const version='2026-12-14.2',minister={name:'Miriam',ministry:'Olive Grove',key:'8'.repeat(32)};
const flags={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_EXPERIENCE_V3:'true',EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true',EXPO_PUBLIC_PROMISES_FAITH_V3:'true',
 EXPO_PUBLIC_PROMISES_PRAYER_BOARD_V3:'true',EXPO_PUBLIC_PROMISES_DECISION_V3:'true',
 EXPO_PUBLIC_PROMISES_PRAYER_JOURNEY_V2:'true',EXPO_PUBLIC_PROMISES_RHYTHMS_V2:'true',
 EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true',EXPO_PUBLIC_PROMISES_GATHERINGS_V2:'true'};
const ref='scripture:BSB:JHN:3:16:17';
function data({careCount=0,requestCount=0,volunteer=false}={}){
 let careRows=Array.from({length:careCount},(_,i)=>({id:randomUUID(),kind:'care',status:'responded',minister:minister.name,recipientKey:minister.key,
 message:'Private request '+i,reply:'Private reply '+i,turns:[],createdAt:'2026-12-15T10:00:00.000Z'}));
 let requests=Array.from({length:requestCount},(_,i)=>({id:randomUUID(),category:'faith',intention:'Intention '+i,status:'approved',replies:[]}));
 const board=Array.from({length:100},(_,i)=>({id:randomUUID(),category:'faith',intention:'Approved intention '+i}));
 let replies=[],changes=[],bookmarks=[],followed=[];
 const resource={id:'source-a',title:'Practise forgiveness',author:'Fixture contributor',contributorId:'fixture-contributor',body:'A reflection on forgiveness.',metadata:{kind:'study',topic:'Forgiveness',summary:'A practical reflection',references:['John 3:16']},featured:'message-week'};
 function respond({url,method,body,headers}){
  if(url.startsWith('/v1/me'))return Response.json({adFree:true,access:'included',sync:true,proEnabled:false,history:[],profile:{name:'Ada',age:35,gender:'undisclosed',scriptureEdition:'BSB'},journalLimit:2000});
  if(url==='/v1/operations'){
   if(method==='GET')return Response.json({version,consent:{version,training:false},requests:careRows,ministers:[minister]});
   changes.push(body);
   if(body.action==='care'){const id=randomUUID();careRows.unshift({id,kind:'care',status:'open',minister:minister.name,recipientKey:minister.key,message:body.message,turns:[]});return Response.json({id,status:'open'});}
   if(body.action==='withdraw'){careRows=careRows.filter(r=>r.id!==body.id);return Response.json({id:body.id,status:'withdrawn'});}
   throw Error('Unexpected care action '+body.action);
  }
  if(url==='/v1/prayerBoard'){
   assert.equal(headers.authorization,'Bearer test-token');
   if(method==='GET')return Response.json({requests,warrior:volunteer?{id:randomUUID(),status:'approved'}:null,canRespond:volunteer});
   changes.push(body);
   if(body.action==='decisionLoad')return Response.json({milestone:null,followups:[]});
   if(body.action==='submit'){assert.equal(body.confirmed,true);requests.unshift({id:body.id,intention:body.intention,category:body.category,status:'pending',answered:null,replies:[]});return Response.json({saved:true,id:body.id});}
   if(body.action==='board')return Response.json({board,replies});
   if(body.action==='reply'){replies.push({id:body.replyId,request:body.id,prayer:body.prayer,refs:body.refs,status:'pending'});return Response.json({saved:true,id:body.replyId});}
   if(body.action==='finish'){requests.flatMap(r=>r.replies).find(r=>r.id===body.id).finishedAt=new Date().toISOString();return Response.json({saved:true});}
   if(body.action==='link'){requests.flatMap(r=>r.replies).find(r=>r.id===body.id).linkedId=body.linkId;return Response.json({saved:true});}
   if(body.action==='answered'){requests.find(r=>r.id===body.id).answered=body.date;return Response.json({saved:true});}
   if(body.action==='undo'){requests.find(r=>r.id===body.id).answered=null;return Response.json({saved:true});}
   throw Error('Unexpected board action '+body.action);
  }
  if(url.startsWith('/v1/faith')){
   if(method==='POST'){changes.push(body);if(body.action==='save')bookmarks=[body.id];if(body.action==='unsave')bookmarks=[];if(body.action==='follow')followed=[body.id];if(body.action==='unfollow')followed=[];}
   return Response.json({items:[resource],bookmarks,followed,canAuthor:false});
  }
  if(url==='/v1/partners')return Response.json({links:[]});
  if(url==='/v1/prayerShares')return Response.json({shares:[]});
  if(url.startsWith('/v1/today')||url.startsWith('/v1/media'))return Response.json({}, {status:503});
  return Response.json({}, {status:503});
 }
 return {respond,changes,careRows,requests,board,deliver(){requests[0].status='approved';requests[0].replies=[{id:randomUUID(),prayer:'May you know peace.',refs:[ref],finishedAt:null,linkedId:null}];}};
}
async function field(app,label,value){const n=app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel===label);assert.ok(n,label);await act(async()=>n.props.onChangeText(value));}
async function toggle(app,label,value=true){const n=app.root.findAllByType('Switch').find(n=>n.props.accessibilityLabel===label);assert.ok(n,label);await act(async()=>n.props.onValueChange(value));}
async function enterCare(app){await app.tap('Explore faith');app.has('A quiet moment with Jesus');await app.tap('Talk to someone');app.has('You can pray here.');}

test('Build24 Explore care navigation preserves list and filters, draft, and correct logical parent on both Back paths',async t=>{
 const fixture=data({careCount:20}),app=await mount(t,{signedIn:true,environment:flags,respond:fixture.respond,platform:'android',confirm:false,width:320,fontScale:1.35});
 await enterCare(app);await app.tap('Your requests');
 const label='Open pastoral care request, Reply received, '+fixture.careRows[0].id;
 assert.doesNotMatch(app.screen(),/Private request \d|Private reply \d/);
 assert.equal(app.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Open pastoral care request')).length,12);
 await app.tap('Show more requests');assert.equal(app.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Open pastoral care request')).length,20);
 await app.tap(label);await app.tap('Show messages');app.has('Private request 0');app.has('Private reply 0');
 await app.tap('Back');assert.doesNotMatch(app.screen(),/Private request 0|Private reply 0/);
 assert.equal(app.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Open pastoral care request')).length,20);
 await app.back();app.has('You can pray here.');await app.tap('Pray with a partner');await app.back();app.has('You can pray here.');
 await app.tap('I’m 18 or older');await app.tap('Miriam');await field(app,'Message for your minister','Private unsent draft');await app.tap('Review message');
 await app.back();assert.equal(app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel==='Message for your minister').props.value,'Private unsent draft');
 await app.back();await app.chooseAlert('Keep editing');assert.equal(app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel==='Message for your minister').props.value,'Private unsent draft');
 await app.back();await app.chooseAlert('Discard');app.has('You can pray here.');assert.equal(fixture.changes.length,0);
 await app.tap('Back');app.has('A quiet moment with Jesus');assert.doesNotMatch(app.screen(),/Account settings/);
});

test('Build24 anonymous support preserves six-step lifecycle and no stale consent, private note leakage or double submit',async t=>{
 const fixture=data({requestCount:20}),app=await mount(t,{signedIn:true,environment:flags,respond:fixture.respond,platform:'android',confirm:false});
 await enterCare(app);await app.tap('Anonymous prayer support');await app.tap('My requests');assert.equal(app.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Open Receiving prayer')).length,12);
 await app.tap('Request prayer support');await field(app,'Prayer intention','Please pray for peace.');
 await toggle(app,'I consent to this anonymous moderated intention');await app.tap('Submit for review');
 await app.setAppState('background');await app.setAppState('active');await app.chooseAlert('Send');
 assert.equal(fixture.changes.filter(c=>c.action==='submit').length,0);
 await toggle(app,'I consent to this anonymous moderated intention');await app.tap('Submit for review');await app.chooseAlert('Send');app.has('Pending review');
 assert.equal(fixture.changes.filter(c=>c.action==='submit').length,1);
 fixture.deliver();await app.setAppState('background');await app.setAppState('active');app.has('May you know peace.');
 await app.tap('Read John 3:16–17');app.has('John 3:16–17 · BSB');
 await app.tap('Finish prayer');app.has('Save your prayer');await field(app,'Your private note (optional)','Confidential journal words');
 await app.tap('Save to Prayer journey');app.has('Saved to Prayer journey');assert.ok(fixture.requests[0].replies[0].linkedId);
 await app.tap('Mark as answered');app.has('Save answered status');await app.tap('Save answered status');app.has('Answered status saved.');
 await app.tap('Undo answered status');app.has('Answered status removed.');
 assert.doesNotMatch(JSON.stringify(app.calls),/Confidential journal words/);
 await app.tap('Open Prayer journey');app.has('Prayer received');app.has('Confidential journal words');
 await app.back();app.has('Prayer received');
 await app.back();app.has('Your prayer request');app.has('May you know peace.');
 await app.back();app.has('My requests');await app.tap('Back');app.has('My Prayer journey');
 await app.back();app.has('You can pray here.');await app.back();app.has('A quiet moment with Jesus');
});

test('Build24 anonymous volunteer list is bounded, drafts survive a local Back and approved reply uses exact Scripture IDs',async t=>{
 const fixture=data({volunteer:true}),app=await mount(t,{signedIn:true,environment:flags,respond:fixture.respond,confirm:false});
 await enterCare(app);await app.tap('Anonymous prayer support');await app.tap('Open Prayer Board');
 assert.equal(app.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Write prayer for')).length,12);
 await app.tap('Show more');assert.equal(app.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Write prayer for')).length,24);
 await app.tap('Write prayer for faith: Approved intention 0');await field(app,'Your prayer','May you know peace.');
 if(app.root.findAllByType('Pressable').some(n=>n.props.accessibilityLabel==='Find a Bible passage'))await app.tap('Find a Bible passage');
 await field(app,'Search Bible passage or reference','John 3:16–17');await app.tap('Search Scripture');await app.tap('Choose John 3:16–17');await app.tap('Attach Scripture');
 await app.back();app.has('Intentions');await app.tap('Write prayer for faith: Approved intention 0');
 const prayer=app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel==='Your prayer');assert.equal(prayer.props.value,'May you know peace.');app.has('John 3:16–17');
 await toggle(app,'I reviewed this prayer and references');await app.tap('Submit prayer for review');app.has('Prayer submitted for review.');
 const sent=fixture.changes.find(c=>c.action==='reply');assert.equal(sent.id,fixture.board[0].id);assert.equal(sent.prayer,'May you know peace.');assert.deepEqual(sent.refs,[ref]);assert.equal(sent.confirmed,true);
});

test('Build24 Faith library retains filtering, passage Back and authenticated bookmark/follow behavior',async t=>{
 const fixture=data(),app=await mount(t,{signedIn:true,environment:flags,respond:fixture.respond});
 await app.tap('Explore faith');await app.tap('Faith library');await field(app,'Search faith resources','forgiveness');await app.tap('Practise forgiveness');
 app.has('A reflection on forgiveness.');await app.tap('Save resource');await app.tap('Follow contributor');await app.tap('John 3:16');
 app.has('John 3:16');await app.tap('Open Bible');app.has('John 3');app.has('BSB');await app.back();app.has('John 3:16');await app.back();app.has('A reflection on forgiveness.');await app.tap('Back');
 const search=app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel==='Search faith resources');assert.equal(search.props.value,'forgiveness');
 await app.tap('Saved');app.has('Practise forgiveness');await app.tap('Back');app.has('A quiet moment with Jesus');
 assert.deepEqual(fixture.changes.filter(c=>['save','follow'].includes(c.action)),[{action:'save',id:'source-a'},{action:'follow',id:'fixture-contributor'}]);
});


test('Build24 minister submission receipt opens exact acknowledged request without a duplicate send',async t=>{
 const fixture=data(),app=await mount(t,{signedIn:true,environment:flags,respond:fixture.respond,confirm:false});
 await enterCare(app);await app.tap('I’m 18 or older');await app.tap('Miriam');await field(app,'Message for your minister','My specific prayer request');
 await app.tap('Review message');await app.tap('Send this message');await app.tap('Send request');app.has('Request received');
 const id=fixture.careRows[0].id;app.has(id);await app.tap('View my requests');app.has(id);await app.tap('Show messages');app.has('My specific prayer request');
 assert.equal(fixture.changes.filter(c=>c.action==='care').length,1);
 await app.back();app.has('Your requests');assert.doesNotMatch(app.screen(),/My specific prayer request/);
});

test('Build24 first decision date edits are guarded and never become automatic cloud writes',async t=>{
 const fixture=data(),app=await mount(t,{signedIn:true,environment:flags,respond:fixture.respond,confirm:false});
 await app.tap('Explore faith');await app.tap('Follow Jesus');await app.tap('I want to give my life to Christ');await app.tap('I’ve decided to follow Jesus');
 await field(app,'Decision date YYYY-MM-DD','2020-06-01');await app.back();await app.chooseAlert('Keep editing');
 const editable=app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel==='Decision date YYYY-MM-DD');assert.equal(editable.props.value,'2020-06-01');
 await app.tap('Save my private milestone');app.has('2020-06-01');assert.equal(fixture.changes.filter(c=>c.action==='decisionSave').length,0);
 await app.tap('Deepen my commitment');app.has('Your private decision date has not changed.');await app.back();app.has('2020-06-01');
});
