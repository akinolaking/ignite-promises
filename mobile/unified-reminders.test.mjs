import test from 'node:test';
import assert from 'node:assert/strict';
import {unifiedReminderService,migrateReminderPlans,unifiedSchedule,nextPracticeReminder,defaultPlan} from './unified-reminders.mjs';
const owner='user-a',oldDaily='promises.daily.v1',oldPrayer='promises.prayer.v1';
const localTime=(h,m)=>+new Date(2026,11,26,h,m,0);
function fixture({legacy=true,fail=false}={}){
 const storeMap=new Map(),scheduled=new Map(),events=[];
 const store={getItemAsync:async k=>storeMap.get(k),setItemAsync:async(k,v)=>storeMap.set(k,v),deleteItemAsync:async k=>storeMap.delete(k)};
 const oldPlans=[{practice:'Prayer',time:'07:30',days:[2,3,4,5,6],remind:true,paused:false,snoozedUntil:null}];
 const notifications={
  AndroidImportance:{LOW:2,NONE:0},SchedulableTriggerInputTypes:{DAILY:'daily',WEEKLY:'weekly',DATE:'date'},permission:'granted',
  getPermissionsAsync:async()=>({status:notifications.permission}),setNotificationChannelAsync:async()=>({importance:2}),
  getAllScheduledNotificationsAsync:async()=>[...scheduled.values()],
  scheduleNotificationAsync:async request=>{events.push(['schedule',request.identifier]);if(fail)throw Error('OS refused schedule');scheduled.set(request.identifier,request);return request.identifier;},
  cancelScheduledNotificationAsync:async id=>{events.push(['cancel',id]);scheduled.delete(id);}
 };
 if(legacy){
   storeMap.set('promises.reminder.v1',JSON.stringify({owner,time:'08:00'}));
   storeMap.set('promises.prayer.v1',JSON.stringify({owner,time:'20:00'}));
   scheduled.set(oldDaily,{identifier:oldDaily,trigger:{type:'daily',hour:8,minute:0}});
   scheduled.set(oldPrayer,{identifier:oldPrayer,trigger:{type:'daily',hour:20,minute:0}});
   for(const d of [2,3,4,5,6])scheduled.set('promises.rhythm.v1.prayer.'+d,{identifier:'promises.rhythm.v1.prayer.'+d,trigger:{type:'weekly',weekday:d,hour:7,minute:30}});
 }
 storeMap.set('promises.rhythm.binding.v1',JSON.stringify({owner,fingerprint:'prior'}));
 const make=()=>unifiedReminderService({notifications,store,platform:'android',loadOldPlans:async account=>account===owner?oldPlans:[],clock:()=>localTime(9,0),timeZone:()=> 'Europe/London'});
 return {make,storeMap,scheduled,events,notifications,oldPlans};
}
test('migration retains both old settings, resolves duplicate prayer to one verified schedule and remembers conflict',async()=>{
 const f=fixture(),service=f.make();
 assert.equal(await service.reconcile(owner),'on');
 assert.equal(service.snapshot().plans.find(x=>x.kind==='Prayer').time,'20:00');
 assert.equal(service.snapshot().conflicts[0].alternative.time,'07:30');
 assert.deepEqual([...f.scheduled.keys()].sort(),[oldDaily,oldPrayer].sort());
 assert.equal(await service.handles({notification:{request:{identifier:oldPrayer}}}),'prayer');
 const initial=f.events.length;
 const restart=f.make();assert.equal(await restart.reconcile(owner),'on');
 assert.equal(f.events.length,initial);
 assert.equal(restart.snapshot().conflicts.length,1);
 await restart.update(owner,'Prayer',{...restart.snapshot().conflicts[0].alternative,primary:'base'},false);
 assert.equal(restart.snapshot().conflicts.length,0);
 const prayer=[...f.scheduled.values()].filter(x=>x.identifier!==oldDaily);
 assert.equal(prayer.length,5);
 assert.equal(new Set(prayer.map(x=>x.trigger.weekday)).size,5);
 assert.equal(prayer.every(x=>x.trigger.type==='weekly'),true);
});
test('OS replacement failure leaves existing verified schedule, choices survive restart',async()=>{
 const f=fixture(),service=f.make();await service.reconcile(owner);
 f.notifications.scheduleNotificationAsync=async()=>{throw Error('OS refused schedule');};
 assert.equal(await service.update(owner,'Prayer',{time:'21:00'},false),'error');
 assert.equal(f.scheduled.get(oldPrayer).trigger.hour,20);
 assert.equal(service.snapshot().plans.find(p=>p.kind==='Prayer').time,'21:00');
});
test('permission denial stops delivery without deleting chosen plan; account switch and signout prevent stale tap',async()=>{
 const f=fixture(),service=f.make();await service.reconcile(owner);
 f.notifications.permission='denied';assert.equal(await service.reconcile(owner),'denied');
 assert.equal(f.scheduled.size,0);
 assert.equal(service.snapshot().plans.find(p=>p.kind==='Prayer').enabled,true);
 f.notifications.permission='granted';await service.reconcile(owner);
 await service.reconcile('user-b');assert.equal(f.scheduled.size,0);
 assert.equal(await service.handles({notification:{request:{identifier:oldPrayer}}}),null);
 await service.reconcile(owner);assert.equal(f.scheduled.size,2);
 await service.reconcile(null);assert.equal(f.scheduled.size,0);
});
test('snooze and next time derive from one plan, no duplicate weekday; daily schedule stays daily',()=>{
 const plan={...defaultPlan('Prayer'),enabled:true,time:'09:30',days:[7],snoozedUntil:localTime(10,0)};
 const schedule=unifiedSchedule([plan],localTime(9,0));
 assert.equal(schedule.length,2);assert.ok(schedule.every(x=>x.type==='date'));
 assert.equal(nextPracticeReminder([plan],localTime(9,0)).at,localTime(10,0));
 assert.equal(unifiedSchedule([{...plan,days:[1,2,3,4,5,6,7],snoozedUntil:null}],localTime(9,0)).length,1);
});

test('a blocked old Android prayer channel is not bypassed by the unified scheduler',async()=>{
 const f=fixture();f.notifications.setNotificationChannelAsync=async name=>({importance:name==='promises.prayer.silent'?0:2});
 const service=f.make();assert.equal(await service.reconcile(owner),'partial');
 assert.deepEqual([...f.scheduled.keys()],[oldDaily]);
 assert.deepEqual(service.snapshot().activeKinds,['Check-in']);
 assert.equal(service.snapshot().plans.find(p=>p.kind==='Prayer').enabled,true);
});
test('weekly anchor stays fixed on weekday edits and never collapses into an overlapping daily request',async()=>{
 const f=fixture(),service=f.make();await service.reconcile(owner);
 await service.update(owner,'Prayer',{days:[2,3],time:'20:00'},false);
 const initial=[...f.scheduled.values()].filter(x=>x.identifier!==oldDaily);
 assert.equal(initial.length,2);
 assert.equal(initial.find(x=>x.identifier===oldPrayer).trigger.weekday,2);
 await service.update(owner,'Prayer',{days:[3,4]},false);
 const newer=[...f.scheduled.values()].filter(x=>x.identifier!==oldDaily);
 assert.equal(newer.length,2);
 assert.ok(newer.every(x=>x.identifier!==oldPrayer));
 await service.update(owner,'Prayer',{days:[1,2,3,4,5,6,7]},false);
 const all=[...f.scheduled.values()].filter(x=>x.identifier!==oldDaily);
 assert.equal(all.length,7);assert.ok(all.every(x=>x.trigger.type==='weekly'));
 const previousTag=all[0].content.data.rhythmTag;
 await service.reconcile('user-b');await service.update('user-b','Prayer',{enabled:true,time:'20:00'},false);
 assert.equal(await service.handles({notification:{request:{identifier:oldPrayer,content:{data:{rhythmTag:previousTag}}}}}),null);
});
