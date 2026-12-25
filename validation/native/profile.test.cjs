const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen}=require('./harness.cjs');

async function openProfile(t,{initial={},entries=[],firstSetup=false,age,initialEdit=false,api,width=402,fontScale=1,sync=true}={}){
  let back=null;
  const {MemberProfile,SetupProfile}=loadScreen('MemberProfile',{
    react:React,'./Glyph':{Glyph:'Icon'},
    './DeviceGate':{useScreenLock:()=>({enabled:false,available:true,toggle:()=>events.push('toggle')})},
    'react-native':{
      BackHandler:{addEventListener(name,handler){back=handler;return {remove(){back=null;}};}},
      View:'View',Text:'Text',TextInput:'TextInput',Pressable:'Pressable',ScrollView:'ScrollView',
      KeyboardAvoidingView:'KeyboardAvoidingView',Platform:{OS:'ios'},
      useWindowDimensions:()=>({width,fontScale}),StyleSheet:{create:styles=>styles}
    },
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
    'react-native-svg':{SvgXml:'SvgXml'},'@expo/vector-icons/Feather':'Icon'
  });
  const saved=[],events=[],go=name=>()=>events.push(name);
  const page=(owner,profile)=>React.createElement(firstSetup?SetupProfile:MemberProfile,{
    account:{userId:owner,email:owner+'@example.com',sync,api,profile},profile,entries,age,initialEdit,onSave:v=>saved.push(v),
    onSubmit:v=>{saved.push(v);return api?.(v);},onOpenNotice:kind=>events.push(kind),onBack:go('back'),
    onPrivacy:go('privacy'),onReminders:go('reminders'),onSignOut:go('signOut'),
    onClose:go('close'),onSettings:go('settings'),
    onRead:go('read'),onJourney:go('journey'),onDisplay:go('display')
  });
  let tree;
  await act(async()=>{tree=create(page('first',initial));});
  t.after(async()=>{await act(async()=>tree.unmount());assert.equal(back,null);});
  const text=n=>n.findAllByType('Text').map(v=>v.children.join('')).join(' ');
  function action(label){
    const button=tree.root.findAllByType('Pressable').find(b=>b.props.accessibilityLabel===label||text(b).trim()===label);
    assert.ok(button,'Missing action '+label);
    return button.props;
  }
  function field(label){return tree.root.findAllByType('TextInput').find(f=>f.props.accessibilityLabel===label).props;}
  const tap=async label=>{const button=action(label);assert.ok(!button.disabled);await act(async()=>button.onPress());};
  const type=(label,v)=>act(async()=>field(label).onChangeText(v));
  return {tap,type,field,action,saved,events,text:()=>text(tree.root),back:()=>act(async()=>{back();}),
    switchUser:(id,profile)=>act(async()=>tree.update(page(id,profile)))};
}

test('profile shows the current week without revealing feelings or notes, and respects hidden history',async t=>{
  const {localDay,shiftDay}=require('../../mobile/historyCalendar.mjs');
  const today=localDay();
  const entries=[today,today,shiftDay(today,-6),shiftDay(today,-7)].map(day=>({
    day,moodId:'worried',reflection:'Private reflection'
  }));
  const view=await openProfile(t,{initial:{name:'Ada'},entries});
  assert.match(view.text(),/2 check-ins in the last 7 days/);
  assert.doesNotMatch(view.text(),/worried|Private reflection/i);
  await view.switchUser('second',{name:'Kai',showScore:false});
  assert.doesNotMatch(view.text(),/in the last 7 days|Ada/);
  await view.tap('My journey');
  assert.deepEqual(view.events,['journey']);
});

const sample={name:'Jordan',age:28,gender:'undisclosed'};
test('profile routes, edit, radio selection and verified readback return to the updated overview',async t=>{
  const calls=[];
  const view=await openProfile(t,{initial:{name:'Jay',scene:'blue'},api:async(url,method,data)=>{
    calls.push({url,method,data});
    return method==='PUT'?{profile:data.profile}:{sync:true,profile:{...sample,goal:4}};
  }});
  await view.tap('Account settings');
  assert.match(view.text(),/first@example.com/);
  await view.tap('My journey');
  await view.tap('Use screen lock');
  await view.tap('Reminders');
  await view.tap('Privacy and data');
  await view.tap('Sign out');
  assert.deepEqual(view.events,['settings','journey','toggle','reminders','privacy','signOut']);
  await view.tap('Edit profile');
  assert.equal(view.field('First name').value,'Jay');
  assert.equal(view.field('Age').value,'');
  for(const label of ['Male','Female','Prefer not to say'])assert.equal(view.action(label).accessibilityState.checked,label==='Prefer not to say');
  await view.type('First name','  Jordan  ');
  await view.type('Age','38.5');
  await view.tap('Save changes');
  assert.match(view.text(),/whole years/);
  await view.type('Age','28');
  assert.deepEqual(calls,[]);
  await view.tap('Female');
  await view.tap('Prefer not to say');
  assert.equal(view.action('Female').accessibilityState.checked,false);
  assert.equal(view.action('Prefer not to say').accessibilityState.checked,true);
  await view.tap('Save changes');
  assert.deepEqual(calls,[{url:'/api/me',method:'PUT',data:{profile:sample}},{url:'/api/me',method:'GET',data:undefined}]);
  assert.deepEqual(view.saved,[{scene:'blue',...sample,goal:4}]);
  assert.match(view.text(),/Jordan.+first@example.com/);
  assert.doesNotMatch(view.text(),/28|undisclosed/);
  await view.tap('Edit profile');
  await view.type('First name','Other');
  await view.back();
  assert.doesNotMatch(view.text(),/Other/);
  await view.tap('Close profile');
  assert.equal(view.events.at(-1),'close');
});

test('first setup requires a profile and consent, with a way back and no invented identity',async t=>{
  const view=await openProfile(t,{width:320,fontScale:1.6,firstSetup:true});
  assert.equal(view.field('First name').value,'');
  assert.equal(view.field('Age').value,'');
  assert.doesNotMatch(view.text(),/Skip/);
  assert.equal(view.action('Finish setting up').disabled,true);
  await view.tap('Back');
  assert.deepEqual(view.events,['back']);
  assert.deepEqual(view.saved,[]);
});

test('stale readback preserves input and never confirms a save',async t=>{
  const view=await openProfile(t,{initial:sample,api:async(url,method,data)=>({
    sync:true,profile:method==='PUT'?data.profile:sample
  })});
  await view.tap('Edit profile');
  await view.type('First name','Jordyn');
  await view.tap('Save changes');
  assert.equal(view.field('First name').value,'Jordyn');
  assert.match(view.text(),/couldn’t verify/);
  assert.deepEqual(view.saved,[]);
});
test('switching owner aborts an in-flight profile write, clearing unsaved personal details',async t=>{
  let resolve,signal,calls=0,pending;
  const view=await openProfile(t,{initial:sample,api:(url,method,data,operation)=>{
    ++calls;signal=operation;
    return new Promise(done=>{resolve=()=>done({profile:data.profile});});
  }});
  await view.tap('Edit profile');
  await view.type('First name','Other');
  await act(async()=>{pending=view.action('Save changes').onPress();});
  assert.equal(view.action('Saving…').disabled,true);
  await view.switchUser('second',{name:'Jules',showScore:false});
  assert.equal(signal.aborted,true);
  await act(async()=>{resolve();await pending;});
  assert.equal(calls,1);
  assert.deepEqual(view.saved,[]);
  assert.match(view.text(),/Jules/);
  assert.doesNotMatch(view.text(),/Jordan|Other|28|seven days|Prefer not to say/);
});
test('offline edit cannot report an account save',async t=>{
  const view=await openProfile(t,{initial:sample,sync:false,initialEdit:true,api:async()=>assert.fail('unexpected request')});
  assert.equal(view.action('Save changes').disabled,true);
  assert.match(view.text(),/Sign in and connect/);
  await view.tap('Back');
  assert.deepEqual(view.saved,[]);
});


const consent='I agree to the Terms and have read the Privacy Notice';
test('new member can read both notices without approving either, then submit the confirmed profile once',async t=>{
  const gate=Promise.withResolvers();
  const view=await openProfile(t,{firstSetup:true,initial:{name:'Ada'},age:28,api:()=>gate.promise});
  assert.equal(view.field('First name').value,'Ada');
  assert.doesNotMatch(view.text(),/Age|Skip for now/);
  assert.equal(view.action(consent).accessibilityState.checked,false);
  assert.equal(view.action('Finish setting up').disabled,true);
  await view.tap('Terms');await view.tap('the Privacy Notice.');
  assert.deepEqual(view.events,['terms','privacy']);
  assert.equal(view.action('Finish setting up').disabled,true);
  await view.tap('Female');await view.tap(consent);
  assert.equal(view.action('Finish setting up').disabled,false);
  await view.tap(consent);assert.equal(view.action('Finish setting up').disabled,true);
  await view.tap(consent);
  await act(async()=>{
    const submit=view.action('Finish setting up').onPress;
    const first=submit();await submit();gate.resolve();await first;
  });
  assert.deepEqual(view.saved,[{name:'Ada',age:28,gender:'female'}]);
});

test('incomplete signup requires a valid age and resets consent, identity and errors on account change',async t=>{
  const view=await openProfile(t,{firstSetup:true,width:320,fontScale:1.6});
  await view.tap(consent);
  await view.tap('Finish setting up');
  assert.match(view.text(),/first name/i);
  await view.type('First name','  Ada  ');
  await view.type('Age','15');
  await view.tap('Finish setting up');
  assert.match(view.text(),/16/);
  assert.deepEqual(view.saved,[]);
  await view.type('Age','16');
  await view.tap('Finish setting up');
  assert.deepEqual(view.saved,[{name:'Ada',age:16,gender:'undisclosed'}]);
  await view.switchUser('second',{name:'Elle'});
  assert.equal(view.field('First name').value,'Elle');
  assert.equal(view.field('Age').value,'');
  assert.equal(view.action(consent).accessibilityState.checked,false);
  assert.equal(view.action('Finish setting up').disabled,true);
});

test('pencil shortcut enters the editor and cancelling returns to the invoking view',async t=>{
  const view=await openProfile(t,{initialEdit:true,initial:sample,api:()=>assert.fail('unexpected request')});
  assert.equal(view.field('Age').value,'28');
  await view.type('First name','unsaved');await view.back();
  assert.deepEqual(view.events,['close']);
  assert.deepEqual(view.saved,[]);
});

test('account settings links to the intended routes, restricts console access and respects offline and busy states',async t=>{
  const {SettingsMenu}=loadScreen('SettingsMenu',{
    react:React,'./Glyph':{Glyph:'Icon'},
    'react-native':{View:'View',Text:'Text',Pressable:'Pressable',StyleSheet:{create:styles=>styles}}
  });
  const events=[];
  const page=props=>React.createElement(SettingsMenu,{
    account:{},go:page=>events.push(page),onSignOut:()=>events.push('sign-out'),
    onHost:()=>events.push('host'),onMinistry:()=>events.push('ministry'),
    onCare:()=>events.push('care'),onPause:()=>events.push('pause'),...props
  });
  let tree;
  await act(async()=>{tree=create(page({}));});
  t.after(()=>act(async()=>tree.unmount()));
  const actions=()=>tree.root.findAllByType('Pressable');
  const item=label=>actions().find(n=>n.props.accessibilityLabel===label||n.findAllByType('Text')[0]?.children.join('')===label);
  const tap=label=>{
    const button=item(label);
    assert.ok(button,'Missing '+label);
    assert.ok(!button.props.disabled);
    button.props.onPress();
  };
  for (const label of ['Minister inbox','Mobile Console','Pause my account','Prayer partners','Give my life to Christ']){
    assert.equal(item(label),undefined);
  }
  assert.equal(item('Plan and billing'),undefined);
  await act(async()=>tree.update(page({account:{proEnabled:true}})));
  for (const [label,route] of Object.entries({
    'Reading and display':'settings','Activity and notifications':'activity','Manage account':'profileEdit',
    'Plan and billing':'plan','Privacy and AI':'notices','App lock':'protection','Storage and offline use':'storage',
    'Help and support':'requests','Live gatherings':'live','Host studio':'host','Sign out':'sign-out',
    'Close account settings':'profile',Done:'profile'
  })){
    tap(label);assert.equal(events.pop(),route);
  }
  const member={account:{operations:true,adFree:true},canCare:true,onApplyMinistry:()=>events.push('apply')};
  for(const workspaces of [undefined,[],['admin'],['minister'],'technical']){
    await act(async()=>tree.update(page({...member,workspaces})));
    assert.equal(item('Mobile Console'),undefined);
    assert.equal(item('Minister inbox'),undefined);
    tap('Ministry application');assert.equal(events.pop(),'apply');
  }
  for(const role of ['technical','reviewer','safeguarding']){
    await act(async()=>tree.update(page({...member,workspaces:[role]})));
    assert.equal(item('Minister inbox'),undefined);
    assert.equal(item('Ministry application'),undefined);
    tap('Mobile Console');assert.equal(events.pop(),'staff');
  }
  const staff={...member,workspaces:['ministry']};
  await act(async()=>tree.update(page({...staff,disconnected:true})));
  assert.equal(item('Mobile Console').props.disabled,true);
  await act(async()=>tree.update(page(staff)));
  for (const label of ['Minister inbox','Mobile Console','Prayer partner and Ghost Mode','Give my life to Christ','Pause my account'])tap(label);
  assert.deepEqual(events,['ministry','staff','partners','care','pause']);
  await act(async()=>tree.update(page({...staff,busy:true})));
  assert.ok(actions().every(button=>button.props.disabled));
});
