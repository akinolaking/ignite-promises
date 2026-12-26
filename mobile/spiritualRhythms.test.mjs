import test from 'node:test';
import assert from 'node:assert/strict';
import {spiritualVault,emptyRhythms,addPrayer,changePrayer,removePrayer,putRhythm,recordPractice,quietPhase,journeyInsights,rhythmSchedule} from './spiritualRhythms.mjs';
import {focusController} from './rhythm-focus.mjs';
import {rhythmReminderService} from './rhythm-reminders.mjs';

const sample='2026-12-24';
const storage=()=>{
  const map=new Map();
  return {map,WHEN_UNLOCKED_THIS_DEVICE_ONLY:'secure',getItemAsync:async key=>map.get(key),setItemAsync:async(key,value)=>{map.set(key,value);},deleteItemAsync:async key=>{map.delete(key);}};
};
test('private vault is isolated by signed-in account, survives remounts, preserves failed writes, and erases both slots',async()=>{
  const store=storage(),a=spiritualVault(store,'user_a'),b=spiritualVault(store,'user_b');
  assert.equal(spiritualVault(store,null),null);
  await a.change(s=>addPrayer(s,'prayer-a','Private title','Private test words',sample));
  await a.change(s=>changePrayer(s,'prayer-a',{update:'Followup'},sample));
  assert.equal((await spiritualVault(store,'user_a').load()).prayers[0].updates[0].text,'Followup');
  assert.deepEqual((await b.load()).prayers,[]);
  const write=store.setItemAsync;
  store.setItemAsync=async(key,value)=>{if(key.endsWith('.0'))throw Error('Temporary write failure');return write(key,value);};
  await assert.rejects(a.change(s=>changePrayer(s,'prayer-a',{answered:true,testimony:'Thankful'},sample)),/Temporary/);
  assert.equal((await a.load()).prayers[0].answered,null);
  store.setItemAsync=write;
  await a.clear();
  assert.equal([...store.map.keys()].filter(k=>k.includes('user_a')).length,0);
  assert.equal((await a.load()).prayers.length,0);
});
test('prayer lifecycle preserves update and testimony, and no sharing occurs in private model',()=>{
  let s=addPrayer(emptyRhythms(),'p','Healing','Private details',sample);
  s=changePrayer(s,'p',{update:'Followup'},sample);
  s=changePrayer(s,'p',{answered:true,testimony:'Thankful'},sample);
  assert.equal(s.prayers[0].answered,sample);
  assert.equal(s.prayers[0].testimony,'Thankful');
  s=changePrayer(s,'p',{answered:false},sample);
  assert.equal(s.prayers[0].answered,null);
  assert.equal(s.prayers[0].testimony,'Thankful');
  assert.equal(removePrayer(s,'p').prayers.length,0);
});
test('quiet phases preserve actual duration and never mark unfinished activity',()=>{
  for(const duration of [5,10,15]){
    const total=duration*60000;
    assert.equal(quietPhase(10000,duration,10000).step,0);
    assert.equal(quietPhase(10000,duration,10000+total*.3).step,1);
    assert.equal(quietPhase(10000,duration,10000+total*.6).step,2);
    assert.equal(quietPhase(10000,duration,10000+total*.9).step,3);
    assert.equal(quietPhase(10000,duration,10000+total-1).done,false);
    assert.equal(quietPhase(10000,duration,10000+total).done,true);
  }
  assert.equal(quietPhase(100,8,200),null);
});
test('insights are opt-in, factual, date scoped, edition aware and based on explicit actions',()=>{
  let s=emptyRhythms();
  const entries=[{day:sample,ref:'Psalm 1:1',version:'WEB',reflection:'Saved'},{day:'2026-12-23',ref:'Psalm 1:1',version:'BSB'},
    {day:'2026-11-01',ref:'John 3:16',version:'WEB'}];
  assert.equal(journeyInsights(entries,s,sample,7),null);
  s={...s,insights:true};s=recordPractice(s,'Prayer',sample);s=recordPractice(s,'Prayer',sample);
  const insight=journeyInsights(entries,s,sample,7);
  assert.equal(insight.checkins,2);assert.equal(insight.reflections,1);assert.equal(insight.practices.find(p=>p.kind==='Prayer').count,1);
  assert.equal(insight.passages.length,2);
  assert.equal(insight.passages[0].ref,'Psalm 1:1');
});
test('focus controller cannot override global DND, ignores stale asynchronous starts, and iOS is advisory',async()=>{
  let release,ended=0;
  const bridge={status:()=> 'available',start:()=>new Promise(r=>release=r),stop:async()=>{ended++;}};
  const focus=focusController(bridge,'android');
  const started=focus.start('bible',15);
  await Promise.resolve();
  const off=focus.end();
  release('active');
  assert.equal(await started,'ended');
  await off;assert.equal(focus.current(),null);assert.equal(ended,2);
  const ios=focusController(bridge,'ios');
  assert.equal(ios.status(),'system');assert.equal(await ios.start('quiet',5),'system');
  assert.equal(ended,2);
});
test('rhythm scheduling preserves goals when reminders pause or snooze',()=>{
  let s=putRhythm(emptyRhythms(),'Prayer',{days:[2,4],time:'06:30',remind:true});
  assert.deepEqual(rhythmSchedule(s.plans).map(r=>[r.weekday,r.hour,r.minute]),[[2,6,30],[4,6,30]]);
  s=putRhythm(s,'Prayer',{paused:true});
  assert.deepEqual(rhythmSchedule(s.plans),[]);
  s=putRhythm(s,'Prayer',{paused:false,snoozedUntil:5000});
  assert.equal(rhythmSchedule(s.plans,100).find(r=>r.id.endsWith('.snooze'))?.at,5000);
  assert.equal(rhythmSchedule(s.plans,6000).length,2);
});
test('permission, one-account notification bindings, generic text, pause and sign-out are safe',async()=>{
  const store=storage(),scheduled=new Map();let permission='denied',asks=0;
  const notifications={
    AndroidImportance:{LOW:2,NONE:0},SchedulableTriggerInputTypes:{DATE:'date',WEEKLY:'weekly'},
    getPermissionsAsync:async()=>({status:permission,canAskAgain:true}),requestPermissionsAsync:async()=>{asks++;permission='granted';return {status:permission};},
    setNotificationChannelAsync:async()=>({importance:2}),getAllScheduledNotificationsAsync:async()=>[...scheduled.values()],
    scheduleNotificationAsync:async x=>{scheduled.set(x.identifier,x);return x.identifier;},cancelScheduledNotificationAsync:async id=>scheduled.delete(id)
  };
  const service=rhythmReminderService({notifications,store,platform:'android',clock:()=>100});
  const s=putRhythm(emptyRhythms(),'Prayer',{days:[2,4],time:'06:30',remind:true});
  assert.equal(await service.refresh('user_a',s.plans,false),'denied');
  assert.equal(asks,0);assert.equal(scheduled.size,0);
  assert.equal(await service.refresh('user_a',s.plans,true),'on');
  assert.equal(asks,1);assert.equal(scheduled.size,2);
  for(const notification of scheduled.values()){
    assert.equal(notification.content.body,'A gentle invitation to make time for your faith.');
    assert.ok(!JSON.stringify(notification).includes('user_a'));
  }
  const response={notification:{request:{identifier:[...scheduled.keys()][0]}}};
  assert.equal(await service.handles(response),true);
  await service.refresh('user_b',[]);
  assert.equal(scheduled.size,0);assert.equal(await service.handles(response),false);
  await service.refresh('user_b',s.plans);
  await service.refresh(null,[]);
  assert.equal(scheduled.size,0);
});

test('Journey reads only saved Bible references (account-specific, no notes or browsing history)',async()=>{
 const {legacySavedPassageMetadata,normalizeSavedPassages}=await import('./journey-bookmarks.mjs');
 const {libraryKey,bookmarkKey}=await import('./bookmark.mjs');
 const storage=new Map([[libraryKey('member-a'),JSON.stringify({saved:[[0,0,1],[999,999,999]],recent:[[0,0,2]],notes:'Private text'})],
   [bookmarkKey('member-a'),'saved']]);
 const get=key=>Promise.resolve(storage.get(key));
 assert.deepEqual(await legacySavedPassageMetadata(null,{get}),[]);
 assert.deepEqual(await legacySavedPassageMetadata('member-b',{get}),[]);
 const result=await legacySavedPassageMetadata('member-a',{get});
 assert.deepEqual(result,[{ref:'Genesis 1:1',edition:'WEB'},{ref:'Psalms 56:3',edition:'WEB'}]);
 const clean=normalizeSavedPassages([{ref:'Genesis 1:1',edition:'WEB',note:'Private text'},{ref:'Genesis 1:1',edition:'WEB'}]);
 assert.deepEqual(clean,[{ref:'Genesis 1:1',edition:'WEB'}]);
});

test('Journey distinguishes actual pinned Scripture edition from external reference preference',()=>{
 const entries=[{day:'2026-12-24',moodId:'worried',ref:'Psalm 46:1',context:{translation:'NKJV',scriptureEdition:'BSB'}},{day:'2026-12-23',moodId:'worried',ref:'Psalm 46:1',context:{translation:'NKJV',scriptureEdition:'FBV'}}];
 const data={...emptyRhythms(),insights:true};
 assert.deepEqual(new Set(journeyInsights(entries,data,'2026-12-24').passages.map(p=>p.edition)),new Set(['BSB','FBV']));
});
