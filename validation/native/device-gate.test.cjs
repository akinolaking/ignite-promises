const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen}=require('./harness.cjs');
const {policyKey,createProtection}=require('../../mobile/deviceGate.mjs');

const stored=minutes=>JSON.stringify({v:1,minutes});
async function setup(t,{os='android',version=34,store=new Map(),initial='alice',read,write,level=3,brokenShield=false,firstTime=false,refined=false}={}){
  const subscriptions=new Set(),back=new Set(),events=[],requests=[],results=[],alerts=[];
  const appState={currentState:'active',addEventListener:(name,fn)=>{
    assert.equal(name,'change');subscriptions.add(fn);return {remove:()=>subscriptions.delete(fn)};
  }};
  const screenCapture={
    async preventScreenCaptureAsync(key){events.push('secure');if(brokenShield)throw Error('unavailable');},
    async allowScreenCaptureAsync(key){events.push('release');},
    async enableAppSwitcherProtectionAsync(amount){assert.equal(amount,1);events.push('blur');},
    async disableAppSwitcherProtectionAsync(){events.push('unblur');}
  };
  const completed=[];
  const {DeviceGate,DeviceSetup,ProtectionSettings,useDeviceVisible,useScreenLock}=loadScreen('DeviceGate',{
    react:React,'@expo/vector-icons/Feather':'Icon','./Glyph':{Glyph:'Icon'},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
    'react-native':{Platform:{OS:os,Version:version},StyleSheet:{create:styles=>styles},
      Alert:{alert:(title,body,options)=>alerts.push(options)},Keyboard:{dismiss(){events.push('dismiss');}},
      BackHandler:{addEventListener:(name,fn)=>{back.add(fn);return {remove:()=>back.delete(fn)};}},
      useWindowDimensions:()=>({height:874,fontScale:1}),ScrollView:'ScrollView',AppState:appState,View:'View',Pressable:'Pressable',Text:'Text',ActivityIndicator:'ActivityIndicator'},
    'expo-secure-store':{WHEN_UNLOCKED_THIS_DEVICE_ONLY:'device',
      getItemAsync:read||(async key=>store.get(key)??null),
      setItemAsync:write||(async(key,value,options)=>{
        assert.equal(options.keychainAccessible,'device');store.set(key,value);
      })},
    'expo-screen-capture':screenCapture,
    'expo-local-authentication':{
      getEnrolledLevelAsync:async()=>level,
      authenticateAsync:async options=>{requests.push(options);return results.shift()??{success:true};},
      cancelAuthenticate:async()=>events.push('cancel')
    }
  },undefined,refined?{EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true'}:{});
  let serial=0,tree;
  function Content({owner}){
    const visible=useDeviceVisible();
    const lock=useScreenLock();
    const [done,finish]=React.useState(!firstTime);
    if(firstTime&&!done)return React.createElement(DeviceSetup,{userId:owner,onDone:()=>{completed.push(owner);finish(true);}});
    return React.createElement(Draft,{owner,visible,lock});
  }
  function Draft({owner,visible,lock}){
    const [draft]=React.useState(()=>owner+' draft '+(++serial));
    return React.createElement('View',null,
      React.createElement('Text',null,draft),
      visible&&React.createElement('Modal',null,React.createElement('Text',null,'Private sheet')),
      React.createElement('Pressable',{onPress:lock.toggle,disabled:!lock.available,accessibilityState:{checked:lock.enabled}},
        React.createElement('Text',null,'Profile lock '+(lock.enabled?'on':'off'))),
      React.createElement(ProtectionSettings));
  }
  const render=owner=>act(async()=>{
    const app=React.createElement(DeviceGate,{userId:owner,onSignOut:async()=>false},React.createElement(Content,{owner}));
    if(tree)tree.update(app);else tree=create(app);
  });
  await render(initial);
  t.after(async()=>{
    await act(async()=>tree.unmount());
    assert.equal(subscriptions.size,0);assert.equal(back.size,0);
  });
  const text=node=>node.findAllByType('Text').map(n=>n.children.join('')).join(' ');
  const tap=async label=>act(async()=>{
    const action=tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n)===label);
    assert.ok(action,'Missing '+label+' in '+text(tree.root));
    assert.ok(!action.props.disabled);
    await action.props.onPress();
  });
  const content=()=>tree.root.findAllByProps({testID:'member-content'})[0];
  const curtain=()=>tree.root.findAllByProps({testID:'privacy-curtain'})[0];
  function masked(){
    assert.ok(curtain());
    assert.equal(tree.root.findAllByType('Modal').length,0);
    if(!content())return;
    const props=content().props;
    assert.equal(props.style.display,'none');
    assert.equal(props.pointerEvents,'none');
    assert.equal(props.importantForAccessibility,'no-hide-descendants');
    assert.ok(props.accessibilityElementsHidden);
  }
  const change=state=>act(async()=>{appState.currentState=state;for(const fn of subscriptions)fn(state);});
  const press=label=>act(async()=>{
    const action=tree.root.findAllByType('Pressable').find(n=>text(n)===label);
    assert.ok(action,label);void action.props.onPress();
  });
  return {completed,change,events,requests,store,results,tap,press,masked,curtain,content,render,alerts,screen:()=>text(tree.root)};
}

test('app lock defaults off, obscures switching, asks once before enrollment and authenticates before turning off',async t=>{
  const ui=await setup(t);
  assert.match(ui.screen(),/Turn on app lock/);
  assert.match(ui.screen(),/blocks screenshots/);
  assert.equal(ui.requests.length,0);assert.equal(ui.store.size,0);
  await ui.change('inactive');ui.masked();
  await ui.change('active');assert.equal(ui.curtain(),undefined);
  ui.results.push({success:false,error:'user_cancel'});
  await ui.tap('Turn on app lock');
  assert.equal(ui.store.size,0);
  await ui.tap('Turn on app lock');
  assert.equal(ui.store.get(policyKey('alice')),stored(1));
  assert.equal(ui.requests.at(-1).biometricsSecurityLevel,'strong');
  assert.equal(ui.requests.at(-1).disableDeviceFallback,false);
  assert.ok(ui.events.includes('secure'));
  await ui.tap('At once');
  await ui.change('background');ui.masked();
  await ui.change('active');ui.masked();
  await ui.tap('Unlock Promises');
  assert.match(ui.screen(),/alice draft 1/);
  ui.results.push({success:false,error:'authentication_failed'});
  await ui.tap('Turn off app lock');
  assert.equal(ui.store.get(policyKey('alice')),stored(0));
  await ui.tap('Turn off app lock');
  assert.equal(ui.store.get(policyKey('alice')),stored(null));
  assert.ok(ui.events.includes('release'));
});

test('a locked cold start never mounts private views, retries after cancel and cannot be bypassed by failed sign-out',async t=>{
  const ui=await setup(t,{store:new Map([[policyKey('alice'),stored(5)]])});
  ui.masked();assert.doesNotMatch(ui.screen(),/draft/);
  ui.results.push({success:false,error:'user_cancel'});
  await ui.tap('Unlock Promises');ui.masked();
  await ui.tap('Sign in another way');
  await act(async()=>ui.alerts.at(-1).find(x=>x.style==='destructive').onPress());
  ui.masked();assert.match(ui.screen(),/Couldn’t sign out/);
  await ui.tap('Try again');
  assert.match(ui.screen(),/alice draft 1/);
  await ui.tap('Lock Promises now');ui.masked();
});

test('a stale biometric result cannot unlock a changed account or follow a background interruption',async t=>{
  const store=new Map([[policyKey('alice'),stored(1)],[policyKey('bob'),stored(15)]]);
  const ui=await setup(t,{store});
  const old=Promise.withResolvers();
  ui.results.push(old.promise);
  await ui.press('Unlock Promises');
  await ui.render('bob');
  await act(async()=>old.resolve({success:true}));
  ui.masked();assert.doesNotMatch(ui.screen(),/alice|bob/);
  const interrupted=Promise.withResolvers();
  ui.results.push(interrupted.promise);
  await ui.press('Unlock Promises');await ui.change('background');
  await act(async()=>interrupted.resolve({success:true}));
  await ui.change('active');ui.masked();assert.ok(ui.events.includes('cancel'));
  await ui.tap('Try again');assert.match(ui.screen(),/bob draft 1/);
  assert.doesNotMatch(ui.screen(),/alice/);
  await ui.render('alice');ui.masked();assert.doesNotMatch(ui.screen(),/bob/);
  await ui.tap('Unlock Promises');
  assert.match(ui.screen(),/alice draft 2/);
  assert.equal(store.get(policyKey('bob')),stored(15));
});

test('iOS transient inactivity waits for a live foreground and release removes the native blur',async t=>{
  const ui=await setup(t,{os:'ios',store:new Map([[policyKey('alice'),stored(0)]])});
  const suspended=Promise.withResolvers();ui.results.push(suspended.promise);
  await ui.press('Unlock Promises');await ui.change('inactive');
  await act(async()=>suspended.resolve({success:true}));
  ui.masked();assert.ok(ui.events.includes('blur'));
  await ui.change('active');assert.match(ui.screen(),/alice draft 1/);
  assert.equal(ui.curtain(),undefined);
  await ui.render('someone-else');
  assert.ok(ui.events.includes('unblur'));
  assert.doesNotMatch(ui.screen(),/alice/);
});

test('missing enrollment or unsupported device protection leaves the prior setting intact',async t=>{
  const ui=await setup(t,{level:0});
  await ui.tap('Turn on app lock');
  assert.equal(ui.requests.length,0);
  assert.equal(ui.store.size,0);
  assert.match(ui.screen(),/Set up a screen lock/);
});

test('a failed secure read, malformed preference or native shield failure cannot expose a cold account',async t=>{
  let reads=0;
  const ui=await setup(t,{read:async()=>{if(!reads++)throw Error('unavailable');return reads===2?'bad JSON':stored(1);},brokenShield:true});
  ui.masked();await ui.tap('Retry app lock');ui.masked();
  await ui.tap('Retry app lock');ui.masked();
  assert.doesNotMatch(ui.screen(),/alice/);
  assert.equal(ui.requests.length,0);
});

test('inactivity is measured from the last interaction and checked on foreground even if timers were suspended',async()=>{
  let time=0,timer,state;
  const controller=createProtection({userId:'alice',initial:'active',read:async()=>stored(1),write:async()=>{},
    authenticate:async()=>({success:true}),shield:async()=>{},cancel:()=>{},commit:s=>state=s,
    now:()=>time,schedule:(fn,delay)=>{timer={fn,delay};return timer;},unschedule:()=>{timer=null;}});
  await controller.restore();assert.equal(state.phase,'locked');
  await controller.confirm();assert.equal(timer.delay,60000);
  time=45000;controller.touched();time=60000;timer.fn();
  assert.equal(state.phase,'open');assert.equal(timer.delay,45000);
  time=105000;timer.fn();assert.equal(state.phase,'locked');
  await controller.confirm();controller.change('inactive');
  time+=59000;controller.change('active');assert.equal(state.phase,'open');
  controller.change('background');time+=2000;controller.change('active');
  assert.equal(state.phase,'locked');controller.dispose();
});

async function member(t){
  const {mount}=require('./harness.cjs');
  return mount(t,{signedIn:true,respond:({url})=>{
    if(url==='/v1/me'||url==='/v1/me?access=1')
      return Response.json({sync:true,adFree:true,proEnabled:true,profile:{},history:[]});
    if(url==='/v1/billing/checkout')return Response.json({plan:'pro'});
    if(url.startsWith('/v1/media?'))return Response.json({},{status:503});
    assert.fail('Unexpected request '+url);
  }});
}
function privacyCheck(app){
  assert.equal(app.root.findAllByType('Modal').length,0);
  assert.ok(app.root.findByProps({testID:'privacy-curtain'}));
  const content=app.root.findByProps({testID:'member-content'});
  assert.equal(content.props.style.display,'none');
  assert.equal(content.props.importantForAccessibility,'no-hide-descendants');
  assert.equal(content.props.pointerEvents,'none');
}

test('a member reaches app lock from You and hidden settings do not handle Back or leak to the next account',async t=>{
  const app=await member(t);
  await app.tap('you');await app.tap('Account settings');await app.tap('App lock');
  app.has('Turn on app lock');
  await app.setAppState('inactive');privacyCheck(app);
  await app.back();await app.setAppState('active');
  app.has('Turn on app lock');
  app.stored.set(policyKey('user-Sam'),'unreadable');
  await app.changeIdentity('Sam');app.has('Retry app lock');
  assert.equal(app.root.findAllByProps({testID:'member-content'}).length,0);
  assert.doesNotMatch(app.screen(),/Ella|Turn on app lock|weekly score/);
  await app.changeIdentity('Mark');
  await app.tap('you');app.has('Mark');
  assert.doesNotMatch(app.screen(),/Ella|Retry app lock/);
});

test('the mounted scripture prayer dialog is absent from the app switcher and resumes for its owner',async t=>{
  const app=await member(t);
  await app.tap('Bible');await app.tap('Pray with this verse');
  assert.equal(app.root.findAllByType('Modal').length,1);
  await app.setAppState('inactive');privacyCheck(app);
  await app.setAppState('background');privacyCheck(app);
  await app.setAppState('active');app.has('Finish prayer');
  await app.tap('Finish prayer');
  assert.equal(app.root.findAllByType('Modal').length,0);
});

test('the billing modal closes behind the privacy curtain and requires an explicit reopen',async t=>{
  const app=await member(t);
  await app.tap('you');await app.tap('Account settings');await app.tap('Plan and billing');await app.tap('Plan details');
  assert.equal(app.root.findAllByType('Modal').length,1);
  await app.setAppState('background');privacyCheck(app);
  await app.setAppState('active');
  assert.equal(app.root.findAllByType('Modal').length,0);
  app.has('Plan details');
});

test('a prayer editor is removed from the native modal layer and restores only the same member’s unsaved words',async t=>{
  const app=await member(t);
  await app.tap('Check in');await app.tap('Type it out');await app.input('I feel worried');
  await app.tap('Find my feeling');await app.tap('Worried');await app.tap('See my Promise');
  await app.tap('Edit prayer');
  await app.input('My private draft prayer');
  await app.setAppState('inactive');privacyCheck(app);
  await app.setAppState('active');assert.equal(app.field(),'My private draft prayer');
  await app.changeIdentity('Sam');
  assert.equal(app.root.findAllByType('Modal').length,0);
  assert.equal(app.root.findAllByType('TextInput').filter(f=>f.props.value==='My private draft prayer').length,0);
  assert.doesNotMatch(JSON.stringify(app.calls),/private draft prayer/);
});


test('device setup enrols only after OS verification and the profile switch requires a second challenge to disable',async t=>{
  const ui=await setup(t,{firstTime:true});
  assert.match(ui.screen(),/Keep Promises private/);
  ui.results.push({success:false,error:'user_cancel'});
  await ui.tap('Use screen lock');
  assert.equal(ui.store.size,0);
  assert.deepEqual(ui.completed,[]);
  assert.match(ui.screen(),/Check cancelled/);
  await ui.tap('Use screen lock');
  assert.deepEqual(ui.completed,['alice']);
  assert.equal(ui.store.get(policyKey('alice')),stored(1));
  assert.match(ui.screen(),/Profile lock on/);
  ui.results.push({success:false,error:'authentication_failed'});
  await ui.tap('Profile lock on');
  assert.equal(ui.store.get(policyKey('alice')),stored(1));
  await ui.tap('Profile lock on');
  assert.equal(ui.store.get(policyKey('alice')),stored(null));
  await ui.tap('Profile lock off');
  assert.equal(ui.store.get(policyKey('alice')),stored(1));
  assert.equal(ui.requests.length,5);
});

test('skipping device lock never opens an OS prompt or writes credentials',async t=>{
  const ui=await setup(t,{firstTime:true});
  await ui.tap('Skip for now');
  assert.deepEqual(ui.completed,['alice']);
  assert.equal(ui.requests.length,0);
  assert.equal(ui.store.size,0);
  assert.match(ui.screen(),/Profile lock off/);
});

test('an interrupted device setup never enables the lock for a different user',async t=>{
  const ui=await setup(t,{firstTime:true});
  const late=Promise.withResolvers();ui.results.push(late.promise);
  await ui.press('Use screen lock');ui.masked();
  await ui.render('bob');
  await act(async()=>late.resolve({success:true}));
  assert.deepEqual(ui.completed,[]);
  assert.equal(ui.store.size,0);
  await ui.tap('Use screen lock');
  assert.deepEqual(ui.completed,['bob']);
  assert.equal(ui.store.get(policyKey('bob')),stored(1));
  assert.equal(ui.store.has(policyKey('alice')),false);
});


test('refined app-lock presentation preserves prompted unlock and private curtain across backgrounding',async t=>{
  const ui=await setup(t,{refined:true});
  assert.match(ui.screen(),/Protection is off/);
  await ui.tap('Turn on app lock');assert.match(ui.screen(),/Protection is on/);
  assert.equal(ui.store.get(policyKey('alice')),stored(1));
  await ui.tap('At once');
  await ui.change('background');ui.masked();
  await ui.change('active');ui.masked();assert.match(ui.screen(),/Promises is locked/);
  ui.results.push({success:false,error:'user_cancel'});
  await ui.tap('Unlock Promises');ui.masked();
  await ui.tap('Try again');assert.equal(ui.curtain(),undefined);
  assert.match(ui.screen(),/alice draft 1/);
  await ui.tap('Turn off app lock');assert.equal(ui.store.get(policyKey('alice')),stored(null));
});
