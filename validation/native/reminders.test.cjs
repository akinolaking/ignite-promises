const assert=require('node:assert/strict');
const test=require('node:test');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen}=require('./harness.cjs');

async function screen(t,granted=true){
  const events=[],listeners=new Set(),stored=new Map();
  let slot;
  const {Reminders,reconcileReminder}=loadScreen('Reminders',{
    react:React,
    'react-native':{
      Platform:{OS:'ios'},StyleSheet:{create:styles=>styles},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',
      AppState:{addEventListener(_event,fn){listeners.add(fn);return {remove:()=>listeners.delete(fn)};}},
      Linking:{openSettings:async()=>events.push('settings')},
    },
    'react-native-svg':{SvgXml:'SvgXml'},
    'expo-secure-store':{
      getItemAsync:async key=>stored.get(key)??null,
      setItemAsync:async(key,value)=>stored.set(key,value),
      deleteItemAsync:async key=>stored.delete(key),
    },
    'expo-notifications':{
      SchedulableTriggerInputTypes:{DAILY:'daily'},
      getAllScheduledNotificationsAsync:async()=>slot?[slot]:[],
      getPermissionsAsync:async()=>({granted,canAskAgain:true}),
      requestPermissionsAsync:async()=>{events.push('prompt');return {granted};},
      scheduleNotificationAsync:async request=>{slot=request;events.push('schedule');return request.identifier;},
      cancelScheduledNotificationAsync:async id=>{if(slot?.identifier===id)slot=null;},
    },
  });
  let tree;
  const render=userId=>React.createElement(Reminders,{account:{userId}});
  await act(async()=>{tree=create(render('first'));});
  t.after(async()=>{
    await act(async()=>tree.unmount());
    assert.equal(listeners.size,0);
  });
  const label=n=>n.findAllByType('Text').map(item=>item.children.join('')).join(' ');
  const find=name=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===name||label(n)===name);
  const field=()=>tree.root.findByType('TextInput');
  const enter=value=>act(async()=>field().props.onChangeText(value));
  const tap=name=>act(async()=>{
    const button=find(name);
    assert.ok(button,'Missing '+name+' on '+label(tree.root));assert.ok(!button.props.disabled);
    await button.props.onPress();
  });
  const wake=()=>act(async()=>{for(const fn of listeners)fn('active');});
  const change=userId=>act(async()=>tree.update(render(userId)));
  return {enter,find,tap,events,field,wake,change,reconcileReminder,permission:v=>{granted=v;},
    checked:()=>find('Daily reminder').props.accessibilityState.checked,read:()=>label(tree.root),slot:()=>slot};
}

test('member opts in, sets a local time, reviews it on return, then switches it off',async t=>{
  const app=await screen(t);
  assert.equal(app.checked(),false);assert.deepEqual(app.events,[]);
  await app.enter('2540');assert.match(app.read(),/00:00 to 23:59/);assert.ok(app.find('Daily reminder').props.disabled);
  await app.enter('0705');assert.equal(app.field().props.value,'07:05');
  await app.tap('Daily reminder');assert.equal(app.checked(),true);assert.equal(app.slot().content.sound,false);
  assert.match(app.read(),/Daily at 07:05/);
  await app.enter('14:34');assert.equal(app.slot().trigger.hour,7);
  await app.tap('Save time');assert.equal(app.slot().trigger.hour,14);
  await app.wake();assert.equal(app.field().props.value,'14:34');
  await app.tap('Daily reminder');assert.equal(app.checked(),false);assert.equal(app.slot(),null);
});

test('denial links to the phone settings, and granting permission alone does not opt in',async t=>{
  const app=await screen(t,false);
  assert.deepEqual(app.events,[]);
  await app.tap('Daily reminder');
  assert.deepEqual(app.events,['prompt']);assert.equal(app.checked(),false);
  await app.tap('Open phone settings');app.permission(true);await app.wake();
  assert.deepEqual(app.events,['prompt','settings']);assert.equal(app.checked(),false);
  await app.tap('Daily reminder');app.permission(false);await app.wake();
  assert.equal(app.slot(),null);assert.equal(app.checked(),false);
  assert.match(app.read(),/Allow notifications/);
});

test('switching users clears the schedule and resets the time in the visible form',async t=>{
  const app=await screen(t);
  await app.enter('2330');await app.tap('Daily reminder');
  await app.change('second');
  assert.equal(app.checked(),false);assert.equal(app.slot(),null);assert.equal(app.field().props.value,'08:00');
  await app.tap('Daily reminder');
  await app.reconcileReminder(null);assert.equal(app.slot(),null);
});

for(const platform of ['ios','android'])test(platform+' · Today opens Profile, then Reminders and returns without opting in',async t=>{
  const {mount}=require('./harness.cjs');
  const version='2026-12-14.2';
  const app=await mount(t,{signedIn:true,platform,respond:request=>{
    assert.equal(request.method,'GET');
    if(request.url==='/v1/me')return Response.json({
      sync:true,adFree:false,access:'free',journalLimit:140,history:[],
      profile:{name:'Ada',age:27,gender:'undisclosed'},
    });
    assert.equal(request.url,'/v1/operations');
    return Response.json({version,consent:{version,training:false},ministers:[],requests:[]});
  }});
  app.has('How are you feeling?');
  await app.tap('you');app.has('Profile');app.has('Edit profile');
  const before=app.calls.length;
  await app.tap('Reminders');app.has('Daily reminder');app.has('Local time, 24-hour clock');
  assert.equal(app.root.findByProps({accessibilityLabel:'Daily reminder'}).props.accessibilityState.checked,false);
  assert.equal(app.field(),'08:00');await app.input('2315');assert.equal(app.field(),'23:15');
  if(platform==='android')await app.back();else await app.tap('Back');
  app.has('Profile');app.has('Edit profile');assert.doesNotMatch(app.screen(),/Daily reminder/);
  await app.tap('Reminders');assert.equal(app.field(),'08:00');
  assert.equal(app.calls.length,before);
  assert.ok(!app.stored.has('promises.reminder.v1'));
});
