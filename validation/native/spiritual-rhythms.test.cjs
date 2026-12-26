const test=require('node:test');
const assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');
const flags={
 EXPO_PUBLIC_API_URL:'https://promises.invalid',
 EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_QUIET_TIME_V2:'true',
 EXPO_PUBLIC_PROMISES_PRAYER_JOURNEY_V2:'true',
 EXPO_PUBLIC_PROMISES_RHYTHMS_V2:'true',
 EXPO_PUBLIC_PROMISES_JOURNEY_INSIGHTS_V2:'true'
};
const version='2026-12-14.2',linkId='ae863456-654b-43ca-925d-03274a8ec30c';
function backend(){
 let shares=[];
 return ({url,method,body})=>{
  if(url.startsWith('/v1/me'))return Response.json({adFree:true,access:'included',proEnabled:false,sync:true,history:[],profile:{name:'Ada',age:35,gender:'undisclosed'},journalLimit:2000});
  if(url==='/v1/operations')return Response.json({version,consent:{version,training:false},requests:[],ministers:[]});
  if(url.startsWith('/v1/today')||url.startsWith('/v1/media'))return Response.json({}, {status:503});
  if(url==='/v1/partners')return Response.json({links:[{linkId,owner:true,name:'Ava',pending:false,unverified:false,ghost:false}]});
  if(url==='/v1/prayerShares'){
   if(method==='GET')return Response.json({shares});
   if(body.action==='share'){
    shares=[{id:linkId,linkId,requestKey:body.requestKey,text:body.text,mine:true,name:'Ava',expiresAt:new Date(Date.now()+86400000).toISOString()}];
    return Response.json({shared:true,id:linkId});
   }
   if(body.action==='revoke'){shares=[];return Response.json({revoked:true});}
  }
  throw Error('Unexpected '+url);
 };
}
async function field(app,label,value){
 await act(async()=>app.root.findByProps({accessibilityLabel:label,editable:undefined}).props.onChangeText(value));
}
async function input(app,label,value){
 const node=app.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel===label);
 assert.ok(node,label);
 await act(async()=>node.props.onChangeText(value));
}
test('feature flags off preserve old entry points',async t=>{
 const app=await mount(t,{signedIn:true,respond:backend()});
 assert.equal(app.root.findAllByProps({accessibilityLabel:'Quiet time'}).length,0);
 assert.equal(app.root.findAllByProps({accessibilityLabel:'Spiritual rhythms'}).length,0);
 await app.tap('journey');
 assert.equal(app.root.findAllByProps({accessibilityLabel:'Prayer journey'}).length,0);
 assert.equal(app.root.findAllByProps({accessibilityLabel:'Journey insights'}).length,0);
 assert.ok(!app.calls.some(c=>c.url==='/v1/prayerShares'));
});
test('real Today and Journey entry points expose guided sessions, private prayers, consented sharing and opt-in insights',async t=>{
 const app=await mount(t,{signedIn:true,environment:flags,respond:backend(),confirm:false});
 await app.tap('Quiet time');
 app.has('Make room for God');await app.tap('10 minutes');
 await app.tap('Begin Quiet Time');app.has('Read slowly');
 await app.tap('End without saving');app.has('Begin Quiet Time');
 await app.tap('Back');
 await app.tap('journey');await app.tap('Prayer journey');
 await input(app,'Prayer request title','Testing prayer');
 await input(app,'Private request (optional)','Private note must stay here');
 await app.tap('Save private prayer');await app.tap('Open prayer Testing prayer');
 app.has('Private note must stay here');
 await input(app,'Private prayer update','Private follow-up');
 await app.tap('Save prayer update');app.has('Private follow-up');
 await app.tap('Share with prayer partner');
 await input(app,'Only this text will be shared','Share just this');
 await app.tap('Share with Ava');await app.tap('Review sharing consent');
 assert.ok(!app.calls.some(c=>c.body?.action==='share'));
 await app.chooseAlert('Share for 24 hours');
 assert.deepEqual(app.calls.find(c=>c.body?.action==='share').body.text,'Share just this');
 assert.ok(!JSON.stringify(app.calls).includes('Private note must stay here'));
 assert.ok(!JSON.stringify(app.calls).includes('Private follow-up'));
 await app.tap('Revoke sharing with Ava');
 assert.ok(app.calls.some(c=>c.body?.action==='revoke'));
 await input(app,'Private testimony (optional)','Thankful');
 await app.tap('Mark prayer answered');app.has('Answered');
 await app.tap('Back to my prayers');await app.tap('answered prayers');app.has('Testing prayer');
 await app.tap('Back');await app.tap('Journey insights');
 app.has('Show private Journey insights');
 const toggle=app.root.findAllByType('Switch').find(n=>n.props.accessibilityLabel==='Show private Journey insights');
 await act(async()=>toggle.props.onValueChange(true));
 app.has('1 prayers marked answered');
 await app.changeIdentity('different');
 assert.ok(!app.screen().includes('Testing prayer'));
});
test('rhythm entry sets local days and time, records a practice, and leaves existing reminders accessible',async t=>{
 const app=await mount(t,{signedIn:true,environment:flags,respond:backend()});
 await app.tap('Spiritual rhythms');app.has('A rhythm that fits your life');
 await input(app,'Prayer local time (HH:MM)','07:30');
 await app.tap('Save prayer rhythm');
 await app.tap('I made time for prayer');app.has('Recorded for today');
 await app.tap('Back');await app.tap('Reminders');
 app.has('Quiet time and focus');app.has('Use your iPhone’s Focus settings');
});

test('optional backup consent and offline recovery through actual Prayer journey UI',async t=>{
 let remote={data:null,revision:'new'},counter=0;
 const ordinary=backend();
 const reply=request=>{
  if(request.url!=='/v1/spiritualState')return ordinary(request);
  if(request.method==='POST'){
   assert.equal(request.body.expectedRevision,remote.revision);
   remote={revision:'00000000-0000-0000-0000-'+String(++counter).padStart(12,'0'),data:request.body.data};
  }else if(request.method==='DELETE')remote={data:null,revision:'00000000-0000-0000-0000-'+String(++counter).padStart(12,'0')};
  return Response.json(remote);
 };
 const app=await mount(t,{signedIn:true,environment:{...flags,EXPO_PUBLIC_PROMISES_SPIRITUAL_SYNC_V2:'true'},respond:reply,confirm:false});
 await app.tap('journey');await app.tap('Prayer journey');
 await input(app,'Prayer request title','Backup prayer');await app.tap('Save private prayer');
 assert.equal(app.calls.filter(c=>c.url==='/v1/spiritualState').length,0);
 const toggle=()=>app.root.findAllByType('Switch').find(n=>n.props.accessibilityLabel==='Sync private activity to my account');
 await act(async()=>toggle().props.onValueChange(true));
 assert.equal(app.calls.filter(c=>c.url==='/v1/spiritualState').length,0);
 await app.chooseAlert('Enable backup');
 assert.equal(remote.data.prayers[0].title,'Backup prayer');
 await app.tap('Open prayer Backup prayer');
 await app.setOnline(false);
 await input(app,'Private prayer update','Offline update');await app.tap('Save prayer update');
 assert.equal(remote.data.prayers[0].updates.length,0);
 app.has('Offline update');
 await app.setOnline(true);
 await act(async()=>{await new Promise(r=>setImmediate(r));});
 assert.equal(remote.data.prayers[0].updates[0].text,'Offline update');
 await app.tap('Back to my prayers');
 await app.setOnline(false);
 await act(async()=>toggle().props.onValueChange(false));
 await app.chooseAlert('Remove cloud backup');
 app.has('Cloud removal is pending');assert.ok(remote.data);
 await app.setOnline(true);
 await act(async()=>{await new Promise(r=>setImmediate(r));});
 assert.equal(remote.data,null);
 app.has('Backup prayer');
});

test('a completed 5 minute Quiet Time is saved only after explicit confirmation even when foreground resumes',async t=>{
 const app=await mount(t,{signedIn:true,environment:flags,respond:backend()});
 const fixed=Date.now();const clock=t.mock.method(Date,'now',()=>fixed);
 await app.tap('Quiet time');await app.tap('Begin Quiet Time');app.has('Read slowly');
 clock.mock.mockImplementation(()=>fixed+300000);
 await app.setAppState('background');await app.setAppState('active');
 app.has('Completed');
 await app.tap('Save completed Quiet Time');
 await app.tap('journey');await app.tap('Journey insights');
 const toggle=app.root.findAllByType('Switch').find(n=>n.props.accessibilityLabel==='Show private Journey insights');
 await act(async()=>toggle.props.onValueChange(true));
 app.has('Quiet time: 1 days you recorded');
});

test('Build23 unified editor edits the same prayer schedule from both routes, concise Focus and backup under privacy',async t=>{
 const scheduled=new Map();
 const notificationMocks={
   SchedulableTriggerInputTypes:{DAILY:'daily',WEEKLY:'weekly',DATE:'date'},
   getPermissionsAsync:async()=>({status:'granted'}),
   getAllScheduledNotificationsAsync:async()=>[...scheduled.values()],
   scheduleNotificationAsync:async item=>{scheduled.set(item.identifier,item);return item.identifier;},
   cancelScheduledNotificationAsync:async id=>scheduled.delete(id)
 };
 const app=await mount(t,{signedIn:true,environment:{...flags,EXPO_PUBLIC_PROMISES_UNIFIED_REMINDERS_V3:'true',EXPO_PUBLIC_PROMISES_SPIRITUAL_SYNC_V2:'true'},respond:backend(),notificationMocks});
 await app.tap('Spiritual rhythms');app.has('Your spiritual rhythm');
 assert.equal(app.screen().includes('Private activity backup'),false);
 await app.tap('Edit Prayer reminder');await app.tap('Choose reminder time');
 const picker=app.root.findByType('DateTimePicker');
 await act(async()=>picker.props.onValueChange({},new Date(2026,11,26,7,30)));
 const toggle=app.root.findAllByType('Switch').find(x=>x.props.accessibilityLabel==='Enable reminder');
 await act(async()=>toggle.props.onValueChange(true));
 await app.tap('Save reminder');app.has('7:30 am');
 assert.equal(scheduled.size,1);
 await app.tap('Record Prayer today');app.has('Recorded');
 await app.tap('Back');await app.tap('Reminders');app.has('7:30 am');app.has('Managed in iPhone Focus settings.');
 await app.tap('Edit Prayer reminder');
 const off=app.root.findAllByType('Switch').find(x=>x.props.accessibilityLabel==='Enable reminder');
 await act(async()=>off.props.onValueChange(false));
 await app.tap('Save reminder');assert.equal(scheduled.size,0);
 await app.tap('Back');await app.tap('Quiet time');app.has('Scripture · Silence · Reflection · Prayer');
 await app.tap('Start');app.has('Read slowly');await app.tap('End without saving');
 await app.tap('Back');await app.tap('you');await app.tap('Privacy and data');app.has('Private activity backup');app.has('Back up your private activity across devices');
 await app.tap('What’s included?');app.has('not end-to-end encrypted');
});
