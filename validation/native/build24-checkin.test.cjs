const test=require('node:test'),assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');
const env={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_EXPERIENCE_V3:'true',EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true',EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true',EXPO_PUBLIC_PROMISES_FAITH_V3:'true'};
function fixture(){
 const history=[],writes=[];
 return {writes,respond:({url,method,body})=>{
  if(url==='/v1/me')return Response.json({sync:true,access:'included',adFree:true,profile:{name:'Ada',age:32,gender:'undisclosed'},history,journalLimit:2000});
  if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
  if(url==='/v1/entries'&&method==='POST'){writes.push(body);history.push({...body,createdAt:new Date().toISOString()});return Response.json(history.at(-1));}
  if(url.startsWith('/v1/today')||url.startsWith('/v1/media')||url.startsWith('/v1/faith'))return Response.json({},{status:503});
  if(url==='/v1/partners')return Response.json({links:[]});
  if(url==='/v1/notifications')return Response.json({items:[],unread:0,next:null});
  return Response.json({},{status:503});
 }};
}
async function openPrayer(app){
 await app.tap('Worried');await app.tap('Change feelings');await app.tap('Hopeful');await app.tap('Review my feelings');await app.tap('Hopeful is most present');
 await app.tap('Open my Promise');app.has('Your Promise');await app.tap('Pray');
 app.has('Today’s promise');app.has('Finish prayer');
}
const field=(app,label)=>app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel===label);
test('Build24 prayer is the original focused hierarchy: one Back, edit, note, wallpaper and Finish; no premature save',async t=>{
 const {writes,respond}=fixture();
 const app=await mount(t,{signedIn:true,environment:env,respond,confirm:false,platform:'android',width:320,fontScale:1.5});
 await openPrayer(app);
 const one=app.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel==='Back');
 assert.equal(one.length,1);
 assert.doesNotMatch(app.screen(),/Back to Scripture|Music for this moment|Open music queue|Another prayer|Give my life to Christ|Report prayer|Make a card/);
 await app.tap('Edit prayer');app.has('Keep the original');await app.tap('Pray in my own words');
 const input=field(app,'Edit this prayer');assert.equal(input.props.value,'');
 await act(async()=>input.props.onChangeText('Thank you, Lord.'));
 await app.back();await app.chooseAlert('Keep editing');assert.equal(field(app,'Edit this prayer').props.value,'Thank you, Lord.');
 await app.tap('Use my words');app.has('Thank you, Lord.');
 await app.tap('Wallpaper');app.has('Wallpaper');await app.tap('First light');app.has('Save or share image');
 await app.back();await app.back();app.has('Thank you, Lord.');
 await app.tap('Prayer options');app.has('Another prayer');app.has('Open music queue');await app.back();
 app.has('Thank you, Lord.');assert.equal(writes.length,0);
 await app.tap('Finish prayer');app.has('Only you');assert.equal(writes.length,0);
 await app.back();app.has('Thank you, Lord.');
 await app.tap('Back');app.has('Your Promise');assert.equal(writes.length,0);
 await app.tap('Pray');app.has('Thank you, Lord.');
 await app.tap('Finish prayer');await app.tap('Skip reflection and save');
 assert.equal(writes.length,1);assert.equal(writes[0].moodId,'hopeful');assert.equal(writes[0].context.prayer,'Thank you, Lord.');assert.equal(writes[0].reflection,undefined);
});
test('Build24 reflection draft survives confirmation and Journey save is explicit',async t=>{
 const {writes,respond}=fixture(),app=await mount(t,{signedIn:true,environment:env,respond,confirm:false,width:390,fontScale:1});
 await openPrayer(app);await app.tap('Write a note');const input=field(app,'Reflection');
 await act(async()=>input.props.onChangeText('Private reflection'));
 await app.tap('Back');await app.chooseAlert('Keep writing');assert.equal(field(app,'Reflection').props.value,'Private reflection');assert.equal(writes.length,0);
 await app.tap('Save to Journey');assert.equal(writes.length,1);assert.equal(writes[0].reflection,'Private reflection');
});
test('Build24 report path retains originating reading and never writes when the user backs out',async t=>{
 const {writes,respond}=fixture(),app=await mount(t,{signedIn:true,environment:env,respond,confirm:false});
 await openPrayer(app);await app.tap('Prayer options');await app.tap('Report prayer');app.has('Report a prayer');
 await app.tap('Back');app.has('Finish prayer');assert.equal(writes.length,0);
 assert.equal(app.calls.filter(x=>x.body?.action==='report').length,0);
});
test('all twelve original Figma feeling paths retain their exact selected feeling and save only on request',async t=>{
 const {moods}=require('../../modules/recommendations/index.mjs');
 assert.equal(moods.length,12);
 for (const mood of moods) await t.test(mood.label,async tt=>{
  const {writes,respond}=fixture(),app=await mount(tt,{signedIn:true,environment:env,respond,confirm:false,width:320,fontScale:1.5});
  await app.tap('Check in');await app.tap('Choose feelings');await app.tap(mood.label);
  await app.tap('Review my feelings');app.has(mood.label);assert.doesNotMatch(app.screen(),/will guide your reading/);
  await app.tap('Open my Promise');await app.tap('Pray');app.has('Today’s promise');app.has('Finish prayer');
  assert.equal(writes.length,0);await app.tap('Finish prayer');assert.equal(writes.length,0);
  await app.tap('Skip reflection and save');assert.equal(writes.length,1);
  assert.equal(writes[0].moodId,mood.id);assert.ok(writes[0].ref);assert.ok(writes[0].context.prayer);
 });
});
