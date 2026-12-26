const test=require('node:test'),assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');
const {spiritualVault,addPrayer,changePrayer}=require('../../mobile/spiritualRhythms.mjs');
const {localDay,shiftDay,dayLabel}=require('../../mobile/historyCalendar.mjs');
const flags={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_EXPERIENCE_V3:'true',EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true',EXPO_PUBLIC_PROMISES_PRAYER_JOURNEY_V2:'true',
 EXPO_PUBLIC_PROMISES_JOURNEY_INSIGHTS_V2:'true'};
const version='2026-12-14.2',uid='ae863456-654b-43ca-925d-03274a8ec30c';
const day=localDay(),olderDay=shiftDay(day,-20);
function backend({history=[],nextBefore=null,older=[],failHistory=false}={}){
 let shares=[],fail=failHistory;
 const respond=({url,method,body})=>{
  if(url.startsWith('/v1/me?before=')){
   if(fail){fail=false;return Response.json({error:'Retry later'},{status:503});}
   return Response.json({sync:true,adFree:true,history:older,nextBefore:null});
  }
  if(url.startsWith('/v1/me'))return Response.json({adFree:true,access:'included',proEnabled:false,sync:true,history,nextBefore,profile:{name:'Ada',age:35,gender:'undisclosed'},journalLimit:2000});
  if(url==='/v1/operations')return Response.json({version,consent:{version,training:false},requests:[],ministers:[]});
  if(url==='/v1/partners')return Response.json({links:[{linkId:uid,owner:true,name:'Ava',pending:false,unverified:false,ghost:false}]});
  if(url==='/v1/prayerShares'){
    if(method==='GET')return Response.json({shares});
    if(body.action==='share'){shares=[{id:uid,linkId:uid,requestKey:body.requestKey,text:body.text,mine:true,name:'Ava',expiresAt:new Date(Date.now()+3600000).toISOString()}];return Response.json({shared:true,id:uid});}
    if(body.action==='revoke'){shares=[];return Response.json({revoked:true});}
  }
  return Response.json({},{status:503});
 };
 return respond;
}
async function input(app,label,value){
 const item=app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel===label);
 assert.ok(item,label+' on '+app.screen());
 await act(async()=>item.props.onChangeText(value));
}
const field=(app,label)=>app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel===label)?.props.value;
async function route(app){
 await app.tap('journey');await app.tap('Prayer journey');app.has('Your prayers');
 assert.equal(app.root.findAllByType('TextInput').length,0,'new prayer form belongs to focused create screen');
}
test('Build24 private prayer creates once, retains draft after failed storage, and restores list through both Back paths',async t=>{
 const app=await mount(t,{signedIn:true,environment:flags,respond:backend(),confirm:false,width:320,fontScale:1.5,platform:'android'});
 await route(app);
 await app.tap('New private prayer');await input(app,'Prayer request title','A private prayer');
 await input(app,'Private request (optional)','Only my eyes');
 await app.back();await app.chooseAlert('Keep writing');
 assert.equal(field(app,'Prayer request title'),'A private prayer');
 assert.equal(field(app,'Private request (optional)'),'Only my eyes');
 const original=app.stored.set.bind(app.stored);let failed=false;
 app.stored.set=(key,value)=>{if(!failed&&key.includes('promises.rhythms.v1.')){failed=true;throw Error('Storage interrupted');}return original(key,value);};
 try{
  await app.tap('Save private prayer');app.has('Couldn’t save');
  assert.equal(field(app,'Prayer request title'),'A private prayer');
 }finally{app.stored.set=original;}
 await app.tap('Save private prayer');app.has('Your prayers');
 assert.equal(app.root.findAllByType('TextInput').length,0);
 assert.equal(app.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel==='Open prayer A private prayer').length,1);
 await app.tap('Open prayer A private prayer');app.has('Only my eyes');
 await app.tap('Edit request');await input(app,'Prayer request title','Unsaved replacement');
 await app.tap('Back');await app.chooseAlert('Discard');app.has('A private prayer');
 assert.doesNotMatch(app.screen(),/Unsaved replacement/);
 await app.tap('Add prayer update');await input(app,'Private prayer update','Private update');
 await app.tap('Save prayer update');app.has('Private update');
 await app.tap('Mark prayer answered');await input(app,'Private testimony (optional)','Private testimony');
 await app.tap('Mark prayer answered');app.has('Private testimony');
 await app.back();app.has('Your prayers');await app.tap('answered prayers');await app.tap('Open prayer A private prayer');
 await app.tap('Prayer options');await app.tap('Reopen prayer request');app.has('Open ·');
 await app.tap('Back');app.has('Your prayers');await app.tap('open prayers');app.has('A private prayer');
 await app.tap('Back');app.has('More for your journey');
 assert.ok(!app.calls.some(c=>c.method==='POST'&&c.url==='/v1/prayerShares'),'private edits never submit a share');
});
test('Build24 scoped sharing refuses stale approval, confirms exact snapshot, handles revoke without disclosing private notes',async t=>{
 const app=await mount(t,{signedIn:true,environment:flags,respond:backend(),confirm:false});
 await route(app);await app.tap('New private prayer');await input(app,'Prayer request title','For today');
 await input(app,'Private request (optional)','Private journal text never leaves');
 await app.tap('Save private prayer');await app.tap('Open prayer For today');
 await app.tap('Share with prayer partner');await input(app,'Only this text will be shared','Please pray for patience');
 await app.tap('Share with Ava');await app.tap('Review sharing consent');
 assert.ok(!app.calls.some(c=>c.body?.action==='share'));
 await app.setAppState('background');await app.setAppState('active');
 await app.chooseAlert('Share for 24 hours');app.has('Sharing approval expired');
 assert.ok(!app.calls.some(c=>c.body?.action==='share'));
 await app.tap('Review sharing consent');await app.setOnline(false);await app.setOnline(true);
 await app.chooseAlert('Share for 24 hours');app.has('Sharing approval expired');
 assert.ok(!app.calls.some(c=>c.body?.action==='share'));
 await app.tap('Review sharing consent');await app.chooseAlert('Share for 24 hours');
 const sent=app.calls.find(c=>c.body?.action==='share');assert.equal(sent.body.text,'Please pray for patience');
 assert.equal(sent.body.link,uid);assert.equal(sent.body.confirmed,true);
 assert.ok(!JSON.stringify(app.calls).includes('Private journal text never leaves'));
 await app.back();await app.tap('Shared by you');app.has('Please pray for patience');await app.tap('Revoke sharing with Ava');app.has('No active shared requests.');
 await app.back();app.has('Your prayers');await app.tap('From partners');app.has('No shared requests right now.');
 await app.changeIdentity('different');assert.doesNotMatch(app.screen(),/Private journal text never leaves|Please pray for patience/);
});
for(const count of [20,40])test('Build24 prayer list stays bounded and restores a filtered page for '+count+' requests',async t=>{
 const app=await mount(t,{signedIn:true,environment:flags,respond:backend(),confirm:false,width:320,fontScale:1.5});
 const user='list-'+count,id='user-'+user;
 const store={getItemAsync:async k=>app.stored.get(k),setItemAsync:async(k,v)=>app.stored.set(k,v),deleteItemAsync:async k=>app.stored.delete(k)};
 const vault=spiritualVault(store,id);
 await vault.change(prev=>{for(let i=0;i<count;i++)prev=addPrayer(prev,'item-'+i,'Prayer '+i,'Recorded private text '+i,day);
  return changePrayer(prev,'item-1',{answered:true,testimony:'Grateful'},day);
 });
 await app.changeIdentity(user);await route(app);
 const rows=()=>app.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Open prayer '));
 assert.equal(rows().length,8);
 assert.equal(app.disabled('New private prayer'),count===40);
 await app.tap('all prayers');await app.tap('Next prayer page');
 app.has('Page 2 of '+Math.ceil(count/8));
 const label=rows()[0].props.accessibilityLabel;
 await app.tap(label);await app.back();
 app.has('Page 2 of '+Math.ceil(count/8));assert.equal(rows()[0].props.accessibilityLabel,label);
 await app.tap('Search private prayers');await input(app,'Search private prayers','Recorded private text '+(count-1));
 assert.equal(rows().length,1);await app.tap('Open prayer Prayer '+(count-1));await app.tap('Back');
 assert.equal(field(app,'Search private prayers'),'Recorded private text '+(count-1));assert.equal(rows().length,1);
 await app.back();assert.equal(rows().length,8);
 await app.tap('answered prayers');assert.deepEqual(rows().map(n=>n.props.accessibilityLabel),['Open prayer Prayer 1']);
});
test('Build24 highlights use actual 7/30 periods, explicit privacy opt-in, partial-history recovery and drill-down',async t=>{
 const history=[{day,ref:'Psalm 46:1',moodId:'worried',reflection:'Today private note'}],older=[{day:olderDay,ref:'Psalm 147:3',moodId:'sad',reflection:'Earlier private note'}];
 const app=await mount(t,{signedIn:true,environment:flags,respond:backend({history,nextBefore:day,older,failHistory:true}),confirm:false});
 await app.tap('journey');await app.tap('Journey highlights');app.has('Choose whether to see your private Journey highlights.');
 await app.tap('Review Journey privacy settings');
 const toggle=app.root.findAllByType('Switch').find(n=>n.props.accessibilityLabel==='Show private Journey insights');assert.ok(toggle);
 await act(async()=>toggle.props.onValueChange(true));await app.tap('Back');app.has('Recent history only');app.has('Loaded check-in days');
 await app.tap('Past 30 days');await app.tap('Load remaining days');app.has('Couldn’t load earlier days');
 await app.tap('Load remaining days');app.has('Days you checked in');
 assert.doesNotMatch(app.screen(),/Recent history only|Couldn’t load earlier days/);
 app.has('Sad');app.has('Worried');
 await app.tap('See saved days');app.has(dayLabel(olderDay));app.has(dayLabel(day));await app.back();app.has('Your saved moments');
 await app.tap('Past 7 days');assert.doesNotMatch(app.screen(),/Sad|Psalm 147:3/);
 await app.tap('See saved days');assert.doesNotMatch(app.screen(),new RegExp(dayLabel(olderDay)));await app.back();
 await app.tap('Back');app.has('More for your journey');
});
test('Build24 incoming live invitation and reminder widget cannot silently overwrite a private prayer draft',async t=>{
 const app=await mount(t,{signedIn:true,environment:flags,respond:backend(),confirm:false});
 await route(app);await app.tap('New private prayer');await input(app,'Prayer request title','Draft survives external route');
 await input(app,'Private request (optional)','Still mine');
 await app.link('ignitepromises://live/AB1234');
 const invitation=app.alerts.at(-1);
 assert.match(invitation.title,/Open this session/);
 assert.match(invitation.message,/unsaved changes/i);
 await app.chooseAlert('Stay here');assert.equal(field(app,'Prayer request title'),'Draft survives external route');
 await app.link('ignitepromises://widget/reminders');
 const widget=app.alerts.at(-1);
 assert.match(widget.title,/Discard/);
 await app.chooseAlert('Keep writing');
 assert.equal(field(app,'Private request (optional)'),'Still mine');
 await app.tap('Save private prayer');app.has('Draft survives external route');
});
