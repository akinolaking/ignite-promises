const test=require('node:test');
const assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');
const environment={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_EXPERIENCE_V3:'true',EXPO_PUBLIC_PROMISES_NOTIFICATIONS_V2:'true',EXPO_PUBLIC_PROMISES_FEEDBACK_V1:'true'};
function fixtures(extra){
 const history=[],writes=[];
 const respond=({url,method,body})=>{
  if(url==='/v1/me')return Response.json({sync:true,access:'included',adFree:true,profile:{name:'Ada',age:24,gender:'undisclosed'},history,journalLimit:2000});
  if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
  if(url==='/v1/entries'&&method==='POST'){writes.push(body);history.push({...body,createdAt:new Date().toISOString()});return Response.json(history.at(-1))}
  if(url==='/v1/notifications')return Response.json({items:[],unread:0,next:null});
  if(extra)return extra({url,method,body});
  assert.fail(url);
 };
 return {writes,respond};
}
test('Build23 quick check opens a review, lets user choose primary feeling and only saves after devotional and explicit reflection skip',async t=>{
 const {respond,writes}=fixtures();
 const app=await mount(t,{signedIn:true,environment,respond});
 await app.tap('Worried');
 assert.equal(writes.length,0);
 app.has('Open my Promise');app.has('A Scripture and prayer for this moment.');
 await app.tap('Change feelings');await app.tap('Hopeful');await app.tap('Review my feelings');
 await app.tap('Hopeful is most present');
 await app.tap('Open my Promise');app.has('Scripture · 1 of 3');
 assert.equal(writes.length,0);await app.tap('Continue to prayer');
 app.has('Prayer · 2 of 3');await app.tap('Pray in my own words');
 const editor=app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel==='Edit this prayer');
 assert.equal(editor.props.value,'');
 await act(async()=>editor.props.onChangeText('Thank you, Lord.'));
 await app.tap('Use my words');await app.tap('Continue to reflection');app.has('Reflection · 3 of 3');
 await app.tap('Skip reflection');assert.equal(writes.length,1);assert.equal(writes[0].moodId,'hopeful');
 assert.equal(writes[0].context.prayer,'Thank you, Lord.');assert.equal(writes[0].reflection,undefined);
 app.has('Return to Today');
});
test('compact inbox keeps actual unread action and ordinary back navigation without unrelated links',async t=>{
 let read=false;
 const id='a'.repeat(64);
 const {respond:base}=fixtures();
 const app=await mount(t,{signedIn:true,environment,respond:({url,method,body})=>{
  if(url==='/v1/notifications'){
   if(method==='POST')read=body.action==='read';
   return Response.json({items:[{id,kind:'checkin',at:new Date().toISOString(),read,title:'Check-in saved',detail:'Saved in Journey',destination:'journey'}],unread:read?0:1,next:null});
  }
  return base({url,method,body});
 }});
 await app.tap('Notifications · 1 unread');app.has('Check-in saved');
 assert.doesNotMatch(app.screen(),/Listening activity|Back to Today/);
 await app.tap('More actions for Check-in saved');await app.tap('Mark read');
 assert.equal(read,true);
 await app.back();app.has('How are you feeling?');
});
test('feedback member journey requires explicit submit, gives actual receipt and reloads private history',async t=>{
 const items=[];
 const {respond}=fixtures(({url,method,body})=>{
  assert.equal(url,'/v1/feedback');
  if(method==='POST'){assert.equal(body.screenshot,undefined);assert.equal(body.build,undefined);assert.equal(body.replyAllowed,false);
   const item={id:'00000000-0000-0000-0000-000000000001',category:body.category,message:body.message,replyAllowed:false,status:'new'};items.push(item);return Response.json({item});
  }
  return Response.json({items});
 });
 const app=await mount(t,{signedIn:true,environment,respond});
 await app.tap('you');await app.tap('Account settings');await app.tap('Send feedback');
 await app.tap('Report an issue');const input=app.root.findAllByType('TextInput').find(x=>x.props.accessibilityLabel==='Your feedback');
 await act(async()=>input.props.onChangeText('The button did not open.'));
 assert.equal(items.length,0);await app.tap('Send feedback');assert.equal(items.length,1);
 app.has('Thank you for your feedback.');app.has('The button did not open.');
});
test('Check-in licensed online display does not persist protected text; explicit preview opens same offline chapter',async t=>{
 const sample='Synthetic licensed response for display only';
 const {respond:base,writes}=fixtures(({url})=>{
  if(url.includes('/v1/media?edition=NKJV&access=1'))return Response.json({edition:'NKJV',available:true,onlineOnly:true});
  if(url.includes('/v1/media?edition=NKJV&passage=')){
   const id=decodeURIComponent(url.split('passage=')[1]);
   return Response.json({id,reference:'Test reference',version:'NKJV',verse:sample,attribution:'Display-only test attribution',offline:false,shareAllowed:false,presentationAllowed:false});
  }
  return Response.json({},{status:503});
 });
 const app=await mount(t,{signedIn:true,environment:{...environment,EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true'},respond:base});
 await app.tap('Worried');await app.tap('Open my Promise');
 app.has(sample);app.has('Display-only test attribution');
 const onlineText=app.root.findAllByType('Text').find(n=>n.props.children===sample);
 assert.equal(onlineText.props.selectable,false);
 await app.tap('Read full chapter');app.has(sample);
 assert.ok(app.calls.some(c=>/passage=[A-Z0-9]+\.\d+$/.test(c.url)));
 await app.tap('Back');
 await app.tap('Change translation');await app.tap('LSV');
 assert.doesNotMatch(app.screen(),new RegExp(sample));
 assert.doesNotMatch(app.screen(),/Covenant Press|CC BY-SA|creativecommons.org/i);
 await app.tap('Read full chapter');
 app.has('LSV');
 await app.tap('Back');
 await app.tap('Continue to prayer');await app.tap('Continue to reflection');await app.tap('Skip reflection');
 assert.equal(writes.length,1);assert.equal(writes[0].context.scriptureEdition,'LSV');assert.doesNotMatch(JSON.stringify(writes),new RegExp(sample));
});
test('Unlicensed online Scripture response is not fetched or activated; decision parent navigation returns without loops',async t=>{
 const {respond:base}=fixtures(({url,method,body})=>{
  if(url.includes('/v1/media?edition=NKJV&access=1'))return Response.json({edition:'NKJV',available:false,onlineOnly:true});
  if(url==='/v1/prayerBoard')return Response.json(method==='GET'?{requests:[],warrior:null,canRespond:false}:{milestone:null,followups:[]});
  return Response.json({},{status:503});
 });
 const app=await mount(t,{signedIn:true,environment:{...environment,EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true',EXPO_PUBLIC_PROMISES_DECISION_V3:'true',EXPO_PUBLIC_PROMISES_PRAYER_BOARD_V3:'true',EXPO_PUBLIC_PROMISES_PRAYER_JOURNEY_V2:'true'},respond:base});
 await app.tap('Worried');await app.tap('Open my Promise');app.has('BSB');
 assert.doesNotMatch(app.screen(),/Public domain|berean.bible/i);
 assert.ok(app.calls.some(c=>c.url.includes('edition=NKJV&access=1')));
 assert.ok(!app.calls.some(c=>c.url.includes('edition=NKJV&passage=')));
 await app.tap('Continue to prayer');await app.tap('Give my life to Christ');
 await app.tap('Request prayer support');
 app.has('Prayer support');await app.back();app.has('Faith in Christ');
 await app.tap('Close');app.has('Prayer · 2 of 3');
});

test('Quiet Time can visit Focus settings and back to original dashboard',async t=>{
 const {respond}=fixtures(()=>Response.json({},{status:503}));
 const app=await mount(t,{signedIn:true,environment:{...environment,EXPO_PUBLIC_PROMISES_QUIET_TIME_V2:'true'},respond});
 await app.tap('Start Quiet Time');app.has('Begin Quiet Time');
 await app.tap('Focus settings');app.has('Reminders & Focus');
 await app.back();app.has('Begin Quiet Time');
 await app.back();app.has('How are you feeling?');
});
