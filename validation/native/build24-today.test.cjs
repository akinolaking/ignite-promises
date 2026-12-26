const test=require('node:test');
const assert=require('node:assert/strict');
const {act}=require('react-test-renderer');
const {mount}=require('./harness.cjs');
const {localDay,shiftDay}=require('../../mobile/historyCalendar.mjs');
const source=require('../../content/today/01.json');
const environment={
 EXPO_PUBLIC_API_URL:'https://promises.invalid',
 EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_EXPERIENCE_V3:'true',
 EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true',
 EXPO_PUBLIC_PROMISES_DASHBOARD_V2:'true',
 EXPO_PUBLIC_PROMISES_TODAY_V2:'true',
 EXPO_PUBLIC_PROMISES_NOTIFICATIONS_V2:'true',
 EXPO_PUBLIC_PROMISES_QUIET_TIME_V2:'true',
 EXPO_PUBLIC_PROMISES_RHYTHMS_V2:'true',
 EXPO_PUBLIC_PROMISES_UNIFIED_REMINDERS_V3:'true'
};
function data(){const day=localDay(),start=shiftDay(day,-1);
 const cards=[0,1].map(i=>({...source.days[i],id:'card'+i,day:shiftDay(start,i),contributorId:'contributor',contributor:'Test author',ministry:'Fixture',series:source.title,reflection:Array.from({length:180},(_,j)=>'word'+j).join(' ')}));
 const feed={today:day,start,slots:Array.from({length:7},(_,i)=>({day:shiftDay(start,i),locked:i>1,card:i>1?null:cards[i]})),saved:[],followed:[],votes:[],contributors:[]};
 let notifications=[],fail=false,history=[],before=null;const actions=[];
 return {day,feed,cards,actions,history,setBefore:value=>before=value,setNotifications:rows=>notifications=rows,fail:()=>fail=true,respond:({url,method,body})=>{
  if(url==='/v1/me')return Response.json({sync:true,adFree:true,access:'included',proEnabled:false,profile:{name:'Ada',age:35,gender:'undisclosed'},history,nextBefore:before,journalLimit:2000});
  if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
  if(url==='/v1/today'){
   if(method==='POST'){actions.push(body);
    if(body.action==='save')feed.saved=[cards.find(c=>c.id===body.id)];
    if(body.action==='follow')feed.followed=[body.id];
    if(body.action==='voteUp')feed.votes=[{id:body.id,direction:'up'}];
   }
   return Response.json(feed);
  }
  if(url==='/v1/notifications'){
   if(method==='POST'){actions.push(body);if(fail){fail=false;return Response.json({},{status:503});}
    notifications=notifications.map(row=>row.id===body.id?{...row,read:body.action==='read'}:row);}
   return Response.json({items:notifications,unread:notifications.filter(x=>!x.read).length,next:null});
  }
  return Response.json({},{status:503});
 }};
}
for(const [width,fontScale] of [[390,1],[320,1.5]]) test('V4 first fold and compact devotional preserve entry and exact private feedback/save at '+width+'/'+fontScale,async t=>{
 const f=data();
 const app=await mount(t,{signedIn:true,todayEnabled:true,environment,respond:f.respond,width,fontScale});
 const text=app.screen();
 assert.ok(text.indexOf('How are you feeling?')<text.indexOf('Your personal promise'));
 assert.ok(text.indexOf('Today so far')<text.indexOf('DAILY DEVOTIONAL'));
 for(const label of ['Music','Go live','Pray','Prayer partners','Saved verses','Explore faith','Reminders','Your personal promise'])app.has(label);
 await app.tap('Read Today, '+f.cards[1].title);
 // Date controls never unlock a future devotional.
 assert.equal(app.disabled('Next day'),true);
 await app.tap('Previous day');app.has(f.cards[0].reflection);
 await app.tap('Subscribe to contributor');
 await app.tap('Read full Scripture, '+f.cards[0].reference);app.has(f.cards[0].scripture);
 await app.tap('Continue to prayer');app.has(f.cards[0].prayer);
 await app.tap('Helpful');app.has('Thanks for your feedback');
 assert.doesNotMatch(app.screen(),/leaderboard|responses|% helpful/);
 await app.tap('Back');app.has(f.cards[0].scripture);
 await app.tap('Back');app.has(f.cards[0].reflection);
 await app.tap('Continue to Scripture');await app.tap('Continue to prayer');
 await app.tap('Save to Journey');
 assert.deepEqual(f.actions,[{action:'follow',id:'contributor'},{action:'voteUp',id:'card0'},{action:'save',id:'card0'}]);
 await app.tap('Finish');await app.tap('Journey');await app.tap('From Today');app.has(f.cards[0].title);
 assert.ok(!app.calls.some(x=>x.url==='/v1/entries'));
});
test('V4 incomplete history is labelled, and opens Journey rather than inventing a check-in',async t=>{
 const f=data();f.history.push({day:shiftDay(f.day,-2),moodId:'worried',ref:'Psalm 46:1'});f.setBefore(shiftDay(f.day,-2));
 const app=await mount(t,{signedIn:true,environment,respond:f.respond});
 app.has('From available history · More in Journey');
 await app.tap('30 days');app.has('From available history · More in Journey');
 await app.tap('View feeling history');app.has('Journey');assert.ok(!app.calls.some(x=>x.url==='/v1/entries'&&x.method==='POST'));
});
test('V4 inbox groups real dates, retry preserves unread and exact action target',async t=>{
 const f=data(),id='a'.repeat(64),old='b'.repeat(64);
 f.setNotifications([
  {id,kind:'checkin',at:new Date().toISOString(),read:false,title:'Check-in saved',detail:'Saved in Journey',destination:'journey'},
  {id:old,kind:'checkin',at:new Date(Date.now()-86400000).toISOString(),read:true,title:'Earlier check-in',detail:'Saved in Journey',destination:'journey'}
 ]);
 const app=await mount(t,{signedIn:true,environment,respond:f.respond,width:390});
 await app.tap('Notifications · 1 unread');
 app.has('Check-in saved');app.has('Earlier');app.has('Earlier check-in');
 assert.doesNotMatch(app.screen(),/Listening activity|Back to Today/);
 f.fail();await app.tap('Unread: Check-in saved');app.has('Could not refresh notifications');
 assert.equal(f.actions.at(-1).id,id);
 await app.tap('Unread: Check-in saved');app.has('Journey');
 assert.deepEqual(f.actions,[{action:'read',id},{action:'read',id}]);
});
test('V4 compact rhythm editor keeps same prayer schedule, discard and explicit Quiet Time completion',async t=>{
 const f=data(),scheduled=new Map();
 const notificationMocks={
  SchedulableTriggerInputTypes:{DAILY:'daily',WEEKLY:'weekly',DATE:'date'},
  getPermissionsAsync:async()=>({status:'granted'}),
  getAllScheduledNotificationsAsync:async()=>[...scheduled.values()],
  scheduleNotificationAsync:async item=>{scheduled.set(item.identifier,item);return item.identifier;},
  cancelScheduledNotificationAsync:async id=>scheduled.delete(id)
 };
 const app=await mount(t,{signedIn:true,environment,respond:f.respond,notificationMocks,confirm:false,width:320,fontScale:1.5});
 await app.tap('Manage your spiritual rhythm');await app.tap('Edit Prayer reminder');
 const toggle=()=>app.root.findAllByType('Switch').find(x=>x.props.accessibilityLabel==='Enable reminder');
 await act(async()=>toggle().props.onValueChange(true));
 await app.tap('Cancel');assert.equal(toggle().props.value,true);assert.equal(scheduled.size,0);
 await app.chooseAlert('Discard');assert.equal(scheduled.size,0);
 await app.tap('Edit Prayer reminder');await app.tap('Choose reminder time');
 const picker=app.root.findByType('DateTimePicker');
 await act(async()=>picker.props.onValueChange({},new Date(2026,11,26,7,30)));
 await act(async()=>toggle().props.onValueChange(true));await app.tap('Save reminder');assert.equal(scheduled.size,1);app.has('7:30 am');
 await app.tap('Record Prayer today');app.has('Recorded');
 await app.tap('Back');await app.tap('Reminders');app.has('7:30 am');await app.tap('Edit Prayer reminder');await act(async()=>toggle().props.onValueChange(false));await app.tap('Save reminder');assert.equal(scheduled.size,0);
 await app.tap('Back');await app.tap('Start Quiet Time');app.has('A moment with God');await app.tap('10 minutes');const now=Date.now();const clock=t.mock.method(Date,'now',()=>now);
 await app.tap('Start');app.has('Read slowly');clock.mock.mockImplementation(()=>now+600000);
 await app.setAppState('background');await app.setAppState('active');app.has('Completed');
 await app.tap('Save completed Quiet Time');app.has('How are you feeling?');
});
