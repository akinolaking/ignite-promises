const test=require('node:test');
const assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');
const {randomUUID}=require('node:crypto');
const flags={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_PRAYER_BOARD_V3:'true',EXPO_PUBLIC_PROMISES_DECISION_V3:'true',EXPO_PUBLIC_PROMISES_PRAYER_JOURNEY_V2:'true',
 EXPO_PUBLIC_PROMISES_GATHERINGS_V2:'true',EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true',EXPO_PUBLIC_PROMISES_RHYTHMS_V2:'true'};
const ref='scripture:BSB:JHN:3:16:17',version='2026-12-14.2';
const field=async(app,label,value)=>act(async()=>{
 const n=app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel===label);
 assert.ok(n,label);n.props.onChangeText(value);
});
const toggle=async(app,label)=>act(async()=>{
 const n=app.root.findAllByType('Switch').find(n=>n.props.accessibilityLabel===label);assert.ok(n,label);n.props.onValueChange(true);
});
function backend(edition){
 let requests=[],backup=null;
 function respond({url,method,body,headers}){
  if(url.startsWith('/v1/me'))return Response.json({adFree:true,access:'included',proEnabled:false,sync:true,history:[],profile:{name:'Ada',age:35,gender:'undisclosed',...(edition?{scriptureEdition:edition}:{})},journalLimit:2000});
  if(url==='/v1/operations')return Response.json({version,consent:{version,training:false},requests:[],ministers:[]});
  if(url.startsWith('/v1/today')||url.startsWith('/v1/media'))return Response.json({}, {status:503});
  if(url==='/v1/partners')return Response.json({links:[]});
  if(url==='/v1/prayerShares')return Response.json({shares:[]});
  assert.equal(url,'/v1/prayerBoard');assert.equal(headers.authorization,'Bearer test-token');
  if(method==='GET')return Response.json({requests,warrior:null,canRespond:false});
  if(body.action==='submit'){
   assert.equal(body.confirmed,true);requests=[{id:body.id,intention:body.intention,category:body.category,status:'pending',answered:null,replies:[]}];
   return Response.json({saved:true,id:body.id});
  }
  if(body.action==='finish'){requests[0].replies[0].finishedAt=new Date().toISOString();return Response.json({saved:true});}
  if(body.action==='link'){requests[0].replies[0].linkedId=body.linkId;return Response.json({saved:true});}
  if(body.action==='answered'){requests[0].answered=body.date;return Response.json({saved:true});}
  if(body.action==='undo'){requests[0].answered=null;return Response.json({saved:true});}
  if(body.action==='decisionLoad')return Response.json({milestone:backup,followups:[]});
  if(body.action==='decisionSave'){backup={recorded:true,date:body.date};return Response.json({saved:true});}
  if(body.action==='decisionDelete'){backup=null;return Response.json({saved:true});}
  throw Error('unexpected action '+body.action);
 }
 return {respond,deliver(){requests[0].status='approved';requests[0].replies=[{id:randomUUID(),prayer:'May you know peace.',refs:[ref,'scripture:LSV:ROM:15:13:13'],finishedAt:null,linkedId:null}];},requests:()=>requests};
}
test('actual mobile Prayer journey routes to anonymous composer, explicit consent, receipt, received Scripture, finish/link and private answered undo',async t=>{
 const data=backend(),app=await mount(t,{signedIn:true,environment:flags,respond:data.respond,confirm:false});
 await app.tap('journey');await app.tap('Prayer journey');await app.tap('Request prayer support');
 await app.tap('Request prayer support');
 await field(app,'Prayer intention','Please pray for peace.');
 await toggle(app,'I consent to this anonymous moderated intention');
 await app.tap('Submit for review');
 assert.equal(app.calls.filter(c=>c.body?.action==='submit').length,0);
 await app.chooseAlert('Send');app.has('Pending review');assert.equal(app.calls.filter(c=>c.body?.action==='submit').length,1);
 data.deliver();await app.setAppState('background');await app.setAppState('active');
 app.has('May you know peace.');
 await app.tap('Read John 3:16–17');app.has('For God so loved the world');app.has('John 3:16–17 · BSB');
 await app.tap('Read Romans 15:13');app.has('Romans 15:13 · LSV');
 assert.doesNotMatch(app.screen(),/Public domain|Covenant Press|CC BY-SA|creativecommons.org/i);
 await app.tap('Finish prayer');app.has('Save your prayer');
 await field(app,'Your private note (optional)','Private reflection');
 await app.tap('Save to Prayer journey');app.has('Saved to Prayer journey');
 assert.ok(data.requests()[0].replies[0].linkedId);
 assert.doesNotMatch(JSON.stringify(app.calls),/Private reflection/);
 await app.tap('Mark as answered');app.has('Answered');
 await app.tap('Undo answered status');app.has('Answered status removed');
 await app.tap('Back to prayer support');await app.tap('My Prayer journey');app.has('Prayer received');
 await app.changeIdentity('another');assert.doesNotMatch(app.screen(),/Private reflection/);
});
test('first decision persists locally without automatic backup; established believer path never rewrites date',async t=>{
 const data=backend('LSV'),app=await mount(t,{signedIn:true,environment:flags,respond:data.respond,confirm:false});
 await app.tap('you');await app.tap('Account settings');await app.tap('Give my life to Christ');
 await app.tap('I want to give my life to Christ');app.has('John 1:35–42 · LSV');
 assert.doesNotMatch(app.screen(),/Covenant Press|CC BY-SA|creativecommons.org/i);
 await app.tap('I’ve decided to follow Jesus');
 await field(app,'Decision date YYYY-MM-DD','2020-06-01');
 await app.tap('Save my private milestone');app.has('2020-06-01');
 assert.ok([...app.stored.values()].some(x=>x?.includes?.('2020-06-01')));
 assert.equal(app.calls.filter(c=>c.body?.action==='decisionSave').length,0);
 await app.tap('Close');await app.tap('Give my life to Christ');app.has('2020-06-01');
 await app.tap('I’ve already given my life to Christ');app.has('Your private decision date has not changed.');app.has('John 10:27–29 · LSV');
 assert.doesNotMatch(app.screen(),/Covenant Press|CC BY-SA|creativecommons.org/i);
 assert.equal(app.calls.filter(c=>c.body?.action==='decisionSave').length,0);
});

test('approved volunteer writes prayer and searches/attaches multiple exact licensed references with explicit preview',async t=>{
 const ordinary=backend(),requestID=randomUUID();
 let sent;
 const app=await mount(t,{signedIn:true,environment:flags,respond:req=>{
  if(req.url!=='/v1/prayerBoard')return ordinary.respond(req);
  if(req.method==='GET')return Response.json({requests:[],warrior:{id:randomUUID(),status:'approved'},canRespond:true});
  if(req.body.action==='board')return Response.json({board:[{id:requestID,category:'faith',intention:'Please pray for peace.'}],replies:[]});
  if(req.body.action==='reply'){sent=req.body;return Response.json({saved:true,id:sent.replyId});}
  throw Error('Unexpected action '+req.body.action);
 }});
 await app.tap('journey');await app.tap('Prayer journey');await app.tap('Request prayer support');await app.tap('Open Prayer Board');
 await app.tap('Write prayer for faith: Please pray for peace.');await field(app,'Your prayer','May you know peace.');
 async function find(query,label){
  if(app.root.findAllByType('Pressable').some(n=>n.props.accessibilityLabel==='Find a Bible passage'))await app.tap('Find a Bible passage');
  await field(app,'Search Bible passage or reference',query);await app.tap('Search Scripture');await app.tap(label);await app.tap('Attach Scripture');
 }
 await find('John 3:16–17','Choose John 3:16–17');
 await find('Romans 15:13','Choose Romans 15:13');
 await toggle(app,'I reviewed this prayer and references');await app.tap('Submit prayer for review');
 assert.equal(sent.id,requestID);assert.equal(sent.prayer,'May you know peace.');
 assert.deepEqual(sent.refs,['scripture:BSB:JHN:3:16:17','scripture:BSB:ROM:15:13:13']);
 assert.equal(sent.confirmed,true);app.has('Prayer submitted for review.');
});
