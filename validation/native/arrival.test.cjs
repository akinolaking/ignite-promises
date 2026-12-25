const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('react');
const {act,create} = require('react-test-renderer');
const {loadScreen,mount} = require('./harness.cjs');
const {nativeAccess} = require('../../mobile/arrivalRoute.mjs');

async function entry(t,{configured=true,signIn,signUp,startSSOFlow,registration=false,mode,destination,initialPage,onSignInShown}={}) {
  const routes=[], links=[], launches=[], ref={current:null},setup={current:null};
  const {Arrival,Registration,ArrivalConsent}=loadScreen('Arrival',{
    react:React,
    'react-native':{
      Alert:{alert:()=>assert.fail('Unexpected alert')},Linking:{openURL:async url=>links.push(url)},
      BackHandler:{addEventListener:()=>({remove(){}})},StyleSheet:{create:x=>x},Platform:{OS:'ios'},
      useWindowDimensions:()=>({height:874,width:402,fontScale:1}),
      View:'View',Text:'Text',Pressable:'Pressable',ScrollView:'ScrollView',
      TextInput:'TextInput',KeyboardAvoidingView:'KeyboardAvoidingView',
    },
    'expo-status-bar':{StatusBar:'StatusBar'},
    '@expo/vector-icons/MaterialIcons':'Icon','react-native-svg':{SvgXml:'SvgXml'},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
  });
  const account={configured,ready:true,base:'https://ignite-promises-testing.vercel.app',
    auth:nativeAccess({signIn,signUp,startSSOFlow,setup,active:()=>true}),
    signIn:async()=>{launches.push('login');return false;},
    signUp:async()=>{launches.push('signup');return false;}};
  const props={onSignInShown,onOpenNotice:section=>routes.push(section),done:page=>routes.push(page),back:()=>routes.push('back'),account,returnPage:ref,
    initialPage,mode,destination};
  let tree;
  const component=mode==='consent'?ArrivalConsent:registration?Registration:Arrival;
  await act(async()=>{tree=create(React.createElement(component,props));});
  t.after(async()=>{await act(async()=>tree.unmount());});
  const text=n=>n.findAllByType('Text').map(label=>label.children.join('')).join(' ');
  const button=label=>tree.root.findAllByType('Pressable').find(p=>
    p.props.accessibilityLabel===label || text(p)===label);
  async function tap(label) {
    const control=button(label);
    assert.ok(control,'Missing '+label+' in '+text(tree.root));
    assert.ok(!control.props.disabled);
    await act(async()=>{await control.props.onPress();});
  }
  const input=(label,value)=>act(async()=>
    tree.root.findByProps({accessibilityLabel:label}).props.onChangeText(value));
  const swipe=to=>act(async()=>{
    const target=tree.root.findAllByType('View').find(v=>v.props.onTouchEnd);
    target.props.onTouchStart({nativeEvent:{pageX:110,pageY:15}});
    target.props.onTouchEnd({nativeEvent:{pageX:to,pageY:15}});
  });
  return {tap,input,button,swipe,routes,links,launches,ref,setup,screen:()=>text(tree.root),root:tree.root};
}

test('three manual introductions support next, swipe, back, skip and a sign-in shortcut',async t=>{
  const app=await entry(t);
  const background=()=>app.root.findByType('SafeAreaView').props.style.at(-1).backgroundColor;
  assert.match(app.screen(),/Welcome to Promises\./);
  assert.equal(background(),'#4148E8');
  assert.ok(!app.root.findAllByType('SvgXml').some(svg=>svg.props.xml.includes('<linearGradient')));
  await app.tap('Next');
  assert.match(app.screen(),/Track your feelings\. See what changes\./);
  assert.equal(background(),'#FFFFFF');
  await app.swipe(5);
  assert.match(app.screen(),/Find comfort in God’s promises through Scripture, prayer and music\./);
  assert.equal(background(),'#11162B');
  assert.ok(!app.button('Skip'));
  await app.swipe(220);await app.tap('Back');await app.tap('Skip');
  assert.match(app.screen(),/Welcome back/);
  assert.doesNotMatch(app.screen(),/Facebook|Terms|password/i);
  await app.tap('Back');await app.tap('Sign in');
  assert.ok(app.button('Create an account'));
  assert.deepEqual(app.routes,[]);assert.deepEqual(app.launches,[]);
});

test('no valid account service means no entry into member content',async t=>{
  const app=await entry(t,{configured:false});
  await app.tap('Sign in');
  assert.equal(app.button('Continue with email').props.disabled,true);
  assert.equal(app.button('Continue with Google').props.disabled,true);
  assert.ok(!app.button('Create an account'));
  assert.doesNotMatch(app.screen(),/guest|today|dashboard/i);
  assert.deepEqual(app.routes,[]);assert.equal(app.ref.current,null);
});

test('email sign-in validates input, checks a pasted code, supports retry and activates exactly once',async t=>{
  const calls=[];
  const signIn={id:'attempt',emailCode:{
    sendCode:async args=>{calls.push(args);return {error:null};},
    verifyCode:async({code})=>{
      calls.push(code);
      if(code!=='001234')return {error:{errors:[{code:'form_code_incorrect'}]}};
      signIn.status='complete';signIn.createdSessionId='member';return {error:null};
    }},
    finalize:async()=>{calls.push('activated');return {error:null};}};
  const app=await entry(t,{signIn,initialPage:'login'});
  await app.input('Email address','user');await app.tap('Continue with email');
  assert.match(app.screen(),/Enter a valid email/);assert.deepEqual(calls,[]);
  await app.input('Email address',' user@example.org ');await app.tap('Continue with email');
  assert.match(app.screen(),/Check your email/);
  assert.match(app.screen(),/Resend code in 0:/);
  assert.equal(app.button('Sign in').props.disabled,true);
  await app.input('Six-digit email code','003');
  assert.equal(app.button('Sign in').props.disabled,true);
  assert.equal(app.root.findByProps({accessibilityLabel:'Six-digit email code'}).props.value,'003');
  await app.input('Six-digit email code','778899');await app.tap('Sign in');
  assert.match(app.screen(),/wasn’t recognised/);assert.equal(app.ref.current,null);
  await app.input('Six-digit email code','001 234');await app.tap('Sign in');
  assert.deepEqual(calls,[{emailAddress:'user@example.org'},'778899','001234','activated']);
  assert.deepEqual(app.ref.current,{page:'today',at:app.ref.current.at});
  assert.deepEqual(app.launches,[]);assert.equal(app.setup.current,null);
});

test('email signup blocks underage enrollment, replaces expired codes, and keeps age bound to the new session',async t=>{
  const calls=[];
  const signUp={id:'new',create:async args=>{calls.push(args);return {error:null};},verifications:{
    emailAddress:{expireAt:null},
    sendEmailCode:async()=>{
      signUp.verifications.emailAddress.expireAt=new Date(Date.now()+(calls.length===1?-1000:60000));
      calls.push('send');return {error:null};
    },
    verifyEmailCode:async()=>{
      signUp.createdSessionId='assigned';signUp.status='complete';return {error:null};
    }},
    finalize:async()=>{calls.push('activated');return {error:null};}};
  const app=await entry(t,{signUp,initialPage:'login',startSSOFlow:()=>assert.fail('Underage Google login')});
  await app.tap('Create an account');
  await app.input('Email address','new@example.org');
  await app.input('Your age','15');await app.tap('Continue with Google');
  assert.match(app.screen(),/You need to be 16 or older/);
  await app.tap('Edit age');await app.tap('Continue with email');assert.deepEqual(calls,[]);
  await app.input('Your age','16');await app.tap('Continue with email');
  assert.match(app.screen(),/code expired/);
  await app.tap('Send a new code');
  assert.equal(app.ref.current,null);assert.equal(app.setup.current,null);
  await app.input('Six-digit email code','000012');await app.tap('Verify email');
  assert.deepEqual(calls,[{emailAddress:'new@example.org'},'send','send','activated']);
  assert.deepEqual(app.setup.current,{sessionId:'assigned',age:16});
  assert.deepEqual(app.ref.current,{page:'firstProfile',at:app.ref.current.at});
});

test('Google account transfer asks for age on the native screen before restoring a public invite',async t=>{
  const calls=[];
  const app=await entry(t,{registration:true,mode:'login',destination:{page:'live',code:'0AB543',draft:'secret'},
    startSSOFlow:async()=>({
      createdSessionId:'new',signUp:{emailAddress:'new@example.org',createdSessionId:'new',status:'complete'},
      setActive:async args=>{calls.push(args);}
    })});
  assert.equal(app.root.findAllByType('KeyboardAvoidingView').length,1);
  await app.tap('Continue with Google');
  assert.match(app.screen(),/Finish joining.*new@example.org/);
  await app.tap('Continue');assert.equal(app.ref.current,null);
  await app.input('Your age','15');await app.tap('Continue');assert.deepEqual(calls,[]);
  await app.input('Your age','29');await app.tap('Continue');
  assert.deepEqual(calls,[{session:'new'}]);
  assert.deepEqual(app.setup.current,{sessionId:'new',age:29});
  assert.deepEqual(app.ref.current,{page:'live',code:'0AB543',at:app.ref.current.at});
});

test('cancelled sign-in and declined fallback leave the visitor signed out and never claim the destination',async t=>{
  const app=await entry(t,{registration:true,mode:'login',
    startSSOFlow:async()=>({authSessionResult:{type:'cancel'}})});
  await app.tap('Continue with Google');assert.match(app.screen(),/Sign-in wasn’t completed/);
  assert.doesNotMatch(app.screen(),/browser/i);
  await app.input('Email address','someone@example.org');await app.tap('Continue with email');
  assert.deepEqual(app.launches,[]);
  await app.tap('Continue secure verification');assert.match(app.screen(),/Sign-in wasn’t completed/);
  await app.tap('Back');
  assert.deepEqual(app.launches,['login']);assert.deepEqual(app.routes,['back']);assert.equal(app.ref.current,null);
});

test('reaching sign-in completes the intro before Google opens and an incomplete Google flow stays in Promises',async t=>{
  const events=[];
  const app=await entry(t,{onSignInShown:()=>events.push('intro'),
    startSSOFlow:async()=>{events.push('google');throw {code:'additional_step'};}});
  await app.tap('Next');await app.tap('Next');
  assert.deepEqual(events,[]);
  await app.tap('Sign in');
  assert.deepEqual(events,['intro']);
  await app.tap('Continue with Google');
  assert.deepEqual(events,['intro','google']);
  assert.match(app.screen(),/Google couldn’t finish signing you in/);
  assert.ok(app.button('Continue with email'));
  assert.doesNotMatch(app.screen(),/Welcome to Promises|Continue secure verification/i);
  assert.deepEqual(app.links,[]);
  assert.deepEqual(app.launches,[]);
});

test('consent opens the in-app notice reader without a browser or sign-in',async t=>{
  const app=await entry(t,{mode:'consent'});
  await app.tap('Terms and Conditions');
  await app.tap('Privacy and data use');
  assert.deepEqual(app.routes,['terms','privacy']);
  assert.deepEqual(app.links,[]);
  assert.deepEqual(app.launches,[]);assert.equal(app.ref.current,null);
});

test('changing address starts over, cooldown holds, and a superseded identifier cannot verify',async t=>{
  t.mock.timers.enable({apis:['Date','setInterval'],now:Date.now()});
  const calls=[];
  const signIn={reset:async()=>{calls.push('reset');signIn.id=undefined;return {error:null};},
    emailCode:{
      sendCode:async args=>{
        if(args)signIn.id=args.emailAddress;
        calls.push(signIn.id);return {error:null};
      },verifyCode:async()=>assert.fail('The superseded challenge must not verify')
    }};
  const app=await entry(t,{signIn,initialPage:'login'});
  await app.input('Email address','old@example.org');await app.tap('Continue with email');
  assert.equal(app.button('Resend code in 0:30').props.disabled,true);
  await act(async()=>t.mock.timers.tick(30000));await app.tap('Resend code');
  await app.input('Six-digit email code','004155');await app.tap('Change email');
  await app.input('Email address','new@example.org');await app.tap('Continue with email');
  assert.equal(app.root.findByProps({accessibilityLabel:'Six-digit email code'}).props.value,'');
  assert.deepEqual(calls,['old@example.org','old@example.org','reset','new@example.org']);
  signIn.id='other';
  await app.input('Six-digit email code','124567');await app.tap('Sign in');
  assert.match(app.screen(),/code expired/);assert.equal(app.ref.current,null);
});

const profileResponse=req=>{
  assert.equal(req.url,'/v1/me');assert.equal(req.headers.authorization,'Bearer test-token');
  return Response.json({sync:true,profile:{name:'Jordan',age:28,gender:'undisclosed'},history:[]});
};
async function visit(t) {
  const app=await mount(t,{configured:true,signedIn:true,online:false,confirm:false,respond:profileResponse});
  app.has('How are you feeling?');
  assert.equal(app.calls.length,1);
  assert.equal(app.authLaunches.length,0);
  return app;
}

for(const options of [
  {configured:false},
  {configured:true,authLoaded:false},
  {configured:true,firstUse:true},
  {configured:true,online:false},
  {configured:true,initialURL:'ignitepromises://live/ABC123'}
]){
  test('account gate exposes no dashboard or guest action '+JSON.stringify(options),async t=>{
    const app=await mount(t,{...options,respond:()=>assert.fail('No public member requests')});
    const locked=()=>assert.doesNotMatch(app.screen(),/guest|today’s promise|how are you feeling|check in|join live|open journey/i);
    locked();
    if(options.firstUse){await app.tap('Skip');locked();}
    if(options.configured&&options.authLoaded!==false){
      app.has('Welcome back');await app.tap('Create an account');locked();
      await app.back();locked();
    }
    assert.equal(app.calls.length,0);
  });
}

test('first offline prayer returns from Scripture with its private edit intact',async t=>{
  const app=await visit(t);
  await app.tap('Pray');app.has('Heavenly Father');
  await app.tap('Edit prayer');await app.input('Lord, help me today.');await app.tap('Save');
  await app.tap('Psalm 46:1');app.has('World English Bible');app.has('God is our refuge and strength');
  await app.tap('Back');app.has('Lord, help me today.');
  await app.tap('Finish prayer');app.has('Journey');
  assert.equal(app.calls.length,1);assert.equal(app.shares.length,0);
});

test('music opens a catalogue item and Scripture without starting playback or joining Live',async t=>{
  const app=await visit(t);
  await app.tap('Music');await app.tap('Select queued song In the quiet');
  app.has('In the quiet');app.has('Read Psalm 46');
  await app.tap('Read Psalm 46');app.has('World English Bible');
  await app.tap('Back');app.has('In the quiet');
  await app.tap('Minimise');app.has('How are you feeling?');
  assert.equal(app.links.length,0);assert.equal(app.calls.length,1);
});

test('member reflection survives a cancelled sign-out and never enters local storage',async t=>{
  const app=await visit(t);
  await app.tap('Pray');await app.tap('Write a note');
  await app.input('Private first reflection');await app.tap('Done');
  app.has('This note stays in this session.');
  await app.tap('Back');await app.tap('Back');
  await app.tap('you');await app.tap('Sign out');await app.chooseAlert('Stay signed in');
  assert.equal(app.authLaunches.length,0);
  await app.tap('today');await app.tap('Pray');await app.tap('Read my note');
  app.has('Private first reflection');
  assert.equal(app.calls.length,1);assert.equal(app.shares.length,0);
  assert.doesNotMatch(JSON.stringify([...app.stored.entries()]),/Private first reflection/);
});

test('returning member sees the sign-in screen directly, then Google restores the member dashboard',async t=>{
  const app=await mount(t,{configured:true,authSucceeds:true,respond:req=>{
    assert.equal(req.url,'/v1/me');assert.equal(req.headers.authorization,'Bearer test-token');
    return Response.json({sync:true,profile:{name:'Jordan',age:28,gender:'undisclosed'},history:[]});
  }});
  app.has('Welcome back');assert.doesNotMatch(app.screen(),/Skip|Welcome to Promises/);
  await app.tap('Continue with Google');
  assert.deepEqual(app.authLaunches,[{provider:'google',native:true,args:[]}]);
  await app.changeIdentity('Jordan');app.has('Jordan');app.has('How are you feeling?');
});

for(const [name,nativeGoogle,copy] of [
  ['cancellation',async()=>({createdSessionId:null}),'Sign-in wasn’t completed.'],
  ['provider failure',async()=>{throw Error('Internal failure');},'Google couldn’t finish signing you in.'],
  ['verification',async()=>({signIn:{status:'needs_second_factor'}}),'Google couldn’t finish signing you in.']
]){
  test('Android native Google '+name+' stays in the app and keeps email available',async t=>{
    const app=await mount(t,{platform:'android',firstUse:true,configured:true,nativeGoogle});
    await app.tap('Sign in');
    await app.tap('Continue with Google');
    app.has('Welcome back');app.has(copy);app.has('Continue with email');
    assert.equal(app.screen().includes('Continue in browser'),name!=='cancellation');
    assert.doesNotMatch(app.screen(),/Welcome to Promises|Continue secure verification|Internal failure/i);
    assert.deepEqual(app.authLaunches,[{provider:'google',native:true,args:[]}]);
    assert.deepEqual(app.links,[]);
    assert.equal(app.stored.get('promises.welcome.v1'),'done');
    assert.equal(app.calls.length,0);
  });
}

test('Clerk session boundary exposes only its own email and signup age, then forgets them on switch',async t=>{
  let account,tree,session=null,user=null;
  const ok=async()=>({error:null});
  const signUp={create:async({emailAddress})=>{
    signUp.id='first-attempt';signUp.emailAddress=emailAddress;return {error:null};
  },verifications:{sendEmailCode:ok,verifyEmailCode:async()=>{
    signUp.status='complete';signUp.createdSessionId='session-Jordan';return {error:null};
  }},finalize:ok};
  const {Accounts}=loadScreen('Account',{
    react:React,'react-native':{AppState:{addEventListener:()=>({remove(){}})}},
    expo:{isRunningInExpoGo:()=>false},
    '@clerk/expo':{
      ClerkProvider:({children})=>children,
      useSession:()=>({session}),useUser:()=>({user}),
      useAuth:()=>({isLoaded:true,isSignedIn:!!session,sessionId:session?.id,userId:user?.id}),
      useSignIn:()=>({}),useSignUp:()=>({signUp}),useSSO:()=>({}),
    },
    '@clerk/expo/token-cache':{tokenCache:{}},
    '@clerk/expo/hosted-auth':{useHostedAuth:()=>({})},
  },async()=>Response.json({sync:true,profile:{},history:[]}));
  const render=()=>React.createElement(Accounts,null,current=>{account=current;return null;});
  const change=async name=>{
    session=name?{id:'session-'+name,getToken:async()=>'test-session'}:null;
    user=name?{id:'user-'+name,primaryEmailAddress:{emailAddress:name+'@example.org'}}:null;
    await act(async()=>tree.update(render()));
  };
  await act(async()=>{tree=create(render());});
  t.after(async()=>{await act(async()=>tree.unmount());});
  const challenge=await account.auth.send('signup','Jordan@example.org','28');
  const verified=await challenge.verify('123456');
  assert.equal(await verified.activate(28),true);
  await change('Jordan');
  assert.equal(account.setupAge,28);assert.equal(account.email,'Jordan@example.org');
  await assert.rejects(challenge.verify('123456'));
  await change('Devon');
  assert.equal(account.setupAge,undefined);assert.equal(account.email,'Devon@example.org');
  await change(null);
  assert.equal(account.setupAge,undefined);assert.equal(account.email,'');
  await change('Jordan');
  assert.equal(account.setupAge,undefined);
});

for(const code of ['factor_not_found','captcha_missing_token']) {
  test('email '+code+' needs a separate recovery action before opening hosted verification',async t=>{
    const app=await entry(t,{initialPage:'login',signIn:{emailCode:{sendCode:async()=>({
      error:{errors:[{code,message:'never show the raw provider error'}]}
    })}}});
    await app.input('Email address','member@example.org');await app.tap('Continue with email');
    assert.match(app.screen(),/One more step to verify your identity/);assert.doesNotMatch(app.screen(),/raw provider error/);
    assert.deepEqual(app.launches,[]);assert.equal(app.ref.current,null);
    await app.tap('Continue secure verification');assert.deepEqual(app.launches,['login']);
  });
}

test('required password finishes the same verified email attempt, with a safe retry and no new code',async t=>{
  const calls=[];
  const signUp={
    create:async()=>{signUp.id='registration';calls.push('create');return {}},
    verifications:{sendEmailCode:async()=>{calls.push('send');return {}},
      verifyEmailCode:async()=>{signUp.status='missing_requirements';signUp.missingFields=['password'];calls.push('verify');return {}}},
    update:async value=>{
      assert.deepEqual(Object.keys(value),['password']);
      calls.push('update');
      if (calls.length===4) return {error:{errors:[{code:'form_password_pwned',message:'provider detail'}]}};
      signUp.status='complete';signUp.missingFields=[];signUp.createdSessionId='new-user';return {};
    },finalize:async()=>{calls.push('activated');return {}}
  };
  const app=await entry(t,{initialPage:'login',signUp});
  await app.tap('Create an account');
  await app.input('Your age','22');await app.input('Email address','new@example.org');await app.tap('Continue with email');
  await app.input('Six-digit email code','001122');await app.tap('Verify email');
  assert.match(app.screen(),/Create a password/);assert.doesNotMatch(app.screen(),/Resend code|Verify email/);
  assert.equal(app.root.findByProps({accessibilityLabel:'New password'}).props.secureTextEntry,true);
  await app.input('New password','short');await app.tap('Finish creating account');
  assert.match(app.screen(),/at least 15/);assert.equal(calls.length,3);
  await app.input('New password','A disposable test value');await app.tap('Finish creating account');
  assert.match(app.screen(),/data breach/);assert.doesNotMatch(app.screen(),/provider detail/);assert.equal(app.setup.current,null);
  await app.input('New password','Another disposable test value');await app.tap('Finish creating account');
  assert.deepEqual(calls,['create','send','verify','update','update','activated']);
  assert.deepEqual(app.setup.current,{sessionId:'new-user',age:22});
  assert.deepEqual(app.ref.current,{page:'firstProfile',at:app.ref.current.at});
});

for(const [apiLevel,family] of [[25,'sans-serif'],[27,'sans-serif'],[28,'InterRegular'],[36,'InterRegular']]){
  test('Android '+apiLevel+' renders login and member labels and reading controls with one regular family', async t=>{
    const app=await mount(t,{platform:'android',apiLevel,firstUse:true,configured:true,respond:profileResponse});
    const hasLabel=(label)=>{
      const node=app.root.findAllByType('Text').find(x=>x.children.join('')===label);
      assert.ok(node,'Missing '+label);
      const style=Object.assign({},...[node.props.style].flat(Infinity).filter(Boolean));
      assert.equal(style.fontFamily,family,label);
    };
    hasLabel('Welcome to');
    await app.tap('Skip');
    hasLabel('Create an account');
    await app.changeIdentity('Jordan');
    hasLabel('Your personal promise');
    hasLabel('Read & pray');
    await app.tap('Bible');
    hasLabel('Bible');
    await app.back();
    hasLabel('Your personal promise');
  });
}

for(const [age,online,shown] of [[17,true,false],[undefined,true,false],[26,false,false],[26,true,true]]){
  test('personal Spotify discovery age '+age+' online '+online,async t=>{
    const app=await mount(t,{signedIn:true,online,respond:()=>Response.json({
      profile:{age,name:'Ella'},adFree:true,access:'included',proEnabled:false,history:[],sync:true})});
    assert.ok(!app.screen().includes('Spotify'));
    await app.tap('Music');
    assert.equal(app.screen().includes('Discover on Spotify'),shown);
    if(!shown)return;
    await app.tap('Discover on Spotify');app.has('Open in Spotify');
    const {readings,localMedia}=require('../../modules/recommendations/index.mjs');
    const track=localMedia(readings[0]);
    assert.equal(app.links.length,0);
    await app.tap(track.song);assert.deepEqual(app.links,[track.spotifyUrl]);
    assert.match(track.spotifyUrl,/^https:\/\/open\.spotify\.com\/(search|track)\//);
    await app.tap('Back');app.has('Play this queue');
  });
}

test('generic email failure keeps the address in place and offers explicit recovery',async t=>{
  const app=await entry(t,{signIn:{emailCode:{sendCode:async()=>{throw Error('Untrusted failure');}}}});
  await app.tap('Sign in');await app.input('Email address','ella@example.org');
  await app.tap('Continue with email');
  assert.ok(app.button('Continue in browser'));
  assert.doesNotMatch(app.screen(),/Untrusted failure/);
  assert.deepEqual(app.launches,[]);
});
