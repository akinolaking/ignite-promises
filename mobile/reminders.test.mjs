import assert from 'node:assert/strict';
import test from 'node:test';
import {reminderService,reminderTime,reminderBody} from './reminders.mjs';

function phone(platform='ios'){
  const slots=new Map([['other',{identifier:'other',trigger:{type:'daily',hour:11,minute:30}}]]);
  const records=new Map(),events=[];
  let channel;
  const notifications={
    AndroidImportance:{LOW:4,NONE:2},SchedulableTriggerInputTypes:{DAILY:'daily'},
    getAllScheduledNotificationsAsync:async()=>[...slots.values()],
    setNotificationChannelAsync:async(id,entry)=>{events.push('channel');return channel={id,...entry};},
    getNotificationChannelAsync:async()=>channel,
    getPermissionsAsync:async()=>{events.push('check');return {granted:true};},
    requestPermissionsAsync:async options=>{events.push(options);return {granted:true};},
    cancelScheduledNotificationAsync:async id=>{events.push('cancel');slots.delete(id);},
    dismissNotificationAsync:async id=>{events.push('dismiss '+id);},
    scheduleNotificationAsync:async request=>{
      events.push(request);
      const {hour,minute}=request.trigger;
      const trigger=platform==='ios'?{type:'calendar',repeats:true,dateComponents:{hour,minute}}:request.trigger;
      slots.set(request.identifier,{...request,trigger});return request.identifier;
    }
  };
  const store={
    WHEN_UNLOCKED_THIS_DEVICE_ONLY:1,
    setItemAsync:async (key,value)=>records.set(key,value),
    getItemAsync:async key=>records.get(key)??null,
    deleteItemAsync:async key=>records.delete(key),
  };
  const service=()=>reminderService({notifications,store,platform});
  return {slots,records,events,notifications,store,service,channel:()=>channel,...service()};
}

test('reminder time requires exact local HH:mm and treats midnight as a valid time',()=>{
  for(const value of ['24:00','19:60','1:00','0124','0:00','-1:00','12.00',null,900]){
    assert.equal(reminderTime(value),null);
  }
  assert.deepEqual(reminderTime('00:00'),{hour:0,minute:0});
  assert.deepEqual(reminderTime('23:59'),{hour:23,minute:59});
});

for(const os of ['ios','android'])test(os+' daily reminder is opt-in, silent, private, replaceable and verified across restarts',async()=>{
  const device=phone(os),uid='user-member-123';
  assert.equal((await device.reconcile(uid)).enabled,false);
  assert.equal((await device.update(uid,'27:00')).state,'invalid');
  assert.equal((await device.update('other-user','14:00')).state,'unavailable');
  assert.deepEqual(device.events,[]);
  assert.deepEqual(await device.update(uid,'00:04'),{enabled:true,time:'00:04',state:'on'});
  const first=device.events.find(v=>v?.trigger);
  assert.equal(first.trigger.type,'daily');
  assert.equal(first.trigger.hour,0);assert.equal(first.trigger.minute,4);
  assert.deepEqual(first.content,{title:'Promises',body:reminderBody,sound:false});
  assert.doesNotMatch(JSON.stringify(first),/user-member-123|email|journal|mood|check-in/i);
  if(os==='android'){
    assert.equal(device.events[0],'channel');
    assert.equal(first.trigger.channelId,device.channel().id);
    assert.equal(device.channel().sound,null);assert.equal(device.channel().enableVibrate,false);
  }else assert.equal(first.trigger.channelId,undefined);
  await device.update(uid,'18:32');
  assert.equal(device.slots.size,2);
  const restarted=device.service();
  assert.deepEqual(await restarted.reconcile(uid),{enabled:true,time:'18:32',state:'on'});
  assert.equal((await restarted.update(uid,null)).state,'off');
  assert.deepEqual([...device.slots.keys()],['other']);assert.equal(device.records.size,0);
  assert.ok(device.events.includes('dismiss '+first.identifier));
});

test('a denied permission is requested only after a tap, without sound, badge or automatic retry',async()=>{
  const device=phone();
  let allowed=false;
  device.notifications.getPermissionsAsync=async()=>({granted:allowed,canAskAgain:true});
  device.notifications.requestPermissionsAsync=async options=>{
    device.events.push(options);return {granted:false};
  };
  await device.reconcile('a');
  assert.deepEqual(device.events,[]);
  assert.equal((await device.update('a','09:30')).state,'denied');
  assert.deepEqual(device.events[0],{ios:{allowAlert:true,allowBadge:false,allowSound:false},android:{}});
  allowed=true;
  assert.equal((await device.reconcile('a')).enabled,false);
  assert.equal(device.slots.size,1);assert.equal(device.records.size,0);
  await device.update('a','22:00');allowed=false;
  assert.equal((await device.reconcile('a')).state,'denied');
  assert.equal(device.slots.size,1);assert.equal(device.records.size,0);
  assert.equal(device.events.filter(v=>v?.ios).length,1);
});

test('a blocked Android channel is never treated as active',async()=>{
  const device=phone('android');
  await device.reconcile('a');await device.update('a','12:34');
  device.channel().importance=device.notifications.AndroidImportance.NONE;
  assert.equal((await device.reconcile('a')).state,'denied');
  assert.equal(device.slots.size,1);
});

for(const next of [null,'other'])test('reminder ownership is cleared on '+(next?'account switch':'sign-out'),async()=>{
  const device=phone();
  await device.reconcile('first');await device.update('first','12:34');
  assert.equal((await device.reconcile(next)).state,'off');
  assert.equal((await device.update('first','13:00')).state,'unavailable');
  assert.equal((await device.reconcile('first')).state,'off');
  assert.equal(device.slots.size,1);assert.equal(device.records.size,0);
});

test('switching accounts invalidates an open permission prompt and a pending OS write',async()=>{
  for(const stage of ['requestPermissionsAsync','scheduleNotificationAsync']){
    const device=phone();
    await device.reconcile('first');
    const prompt=Promise.withResolvers(),response=Promise.withResolvers();
    const original=device.notifications[stage];
    if(stage==='requestPermissionsAsync')device.notifications.getPermissionsAsync=async()=>({granted:false});
    device.notifications[stage]=async(...args)=>{
      prompt.resolve();await response.promise;return original(...args);
    };
    const first=device.update('first','06:30');
    await prompt.promise;
    const change=device.reconcile('next');
    response.resolve();
    assert.equal((await first).enabled,false);assert.equal((await change).enabled,false);
    assert.equal(device.records.size,0);assert.equal(device.slots.size,1);
  }
});

test('an unconfirmed OS write or failed secure storage leaves no reminder behind',async()=>{
  for(const problem of ['storage','missing','mismatch']){
    const device=phone();
    await device.reconcile('first');
    if(problem==='storage')device.store.setItemAsync=async()=>{throw Error('locked');};
    if(problem==='missing')device.notifications.scheduleNotificationAsync=async request=>request.identifier;
    if(problem==='mismatch'){
      const issue=device.notifications.scheduleNotificationAsync;
      device.notifications.scheduleNotificationAsync=request=>issue({...request,trigger:{hour:17,minute:0}});
    }
    assert.equal((await device.update('first','06:30')).state,'error');
    assert.equal(device.slots.size,1);assert.equal(device.records.size,0);
  }
});

test('corrupted or unavailable ownership records never restore another member’s time',async()=>{
  const device=phone();
  await device.reconcile('first');await device.update('first','21:05');
  const key=[...device.records.keys()][0];
  device.records.set(key,'{');
  assert.equal((await device.service().reconcile('next')).state,'error');
  assert.equal(device.records.size,0);assert.equal(device.slots.size,1);
});

test('unconfirmed cancellation reports an error and is retried without rescheduling',async()=>{
  const device=phone();
  await device.reconcile('first');await device.update('first','22:00');
  const cancel=device.notifications.cancelScheduledNotificationAsync;
  device.notifications.cancelScheduledNotificationAsync=async()=>{};
  assert.equal((await device.update('first',null)).state,'error');
  assert.equal(device.records.size,0);
  device.notifications.cancelScheduledNotificationAsync=cancel;
  assert.equal((await device.reconcile('first')).state,'off');
  assert.equal(device.slots.size,1);
});

test('an immediate sign-out and sign-in cannot resurrect the old local opt-in',async()=>{
  const device=phone();
  await device.reconcile('member');await device.update('member','12:00');
  const leaving=device.reconcile(null),returning=device.reconcile('member');
  await leaving;
  assert.equal((await returning).enabled,false);
  assert.equal(device.slots.size,1);assert.equal(device.records.size,0);
});

test('iOS quiet authorization can display the reminder without a second prompt',async()=>{
  const device=phone();
  device.notifications.IosAuthorizationStatus={PROVISIONAL:3};
  device.notifications.getPermissionsAsync=async()=>({granted:false,ios:{status:3,allowsDisplayInNotificationCenter:true}});
  await device.reconcile('a');
  assert.equal((await device.update('a','09:30')).enabled,true);
  assert.equal(device.events.some(v=>v?.ios),false);
});

for(const platform of ['android','ios'])test(platform+' · check-in and prayer use independent, private local schedules',async()=>{
  const device=phone(platform);
  const prayerService=()=>reminderService({...device,platform,kind:'prayer'});
  const prayer=prayerService();
  const member='member-123';
  assert.equal((await prayer.reconcile(member)).time,'20:00');
  await device.reconcile(member);
  assert.deepEqual(device.events,[]);
  await device.update(member,'08:00');
  await prayer.update(member,'19:45');
  assert.equal(device.records.size,2);
  const [first,second]=device.events.filter(event=>event?.trigger);
  assert.notEqual(first.identifier,second.identifier);
  assert.deepEqual(second.content,{title:'Promises',body:'Pause for a moment of prayer.',sound:false});
  assert.doesNotMatch(JSON.stringify(second),/member-123|mood|journal|name|email/);
  if(platform==='android')assert.notEqual(first.trigger.channelId,second.trigger.channelId);
  assert.equal((await prayerService().reconcile(member)).time,'19:45');
  await prayer.update(member,'21:30');
  assert.equal(device.records.size,2);
  await device.update(member,null);
  assert.equal(device.slots.has(first.identifier),false);
  assert.equal((await prayer.reconcile(member)).time,'21:30');
  assert.equal(device.records.size,1);
  await prayer.reconcile('other');
  assert.deepEqual([...device.slots.keys()],['other']);
  assert.equal(device.records.size,0);
});
