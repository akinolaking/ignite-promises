const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {mount,loadScreen}=require('./harness.cjs');
const config={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_REFINEMENT_V4:'true',EXPO_PUBLIC_PROMISES_EXPERIENCE_V3:'true',
 EXPO_PUBLIC_PROMISES_SCRIPTURE_V2:'true',EXPO_PUBLIC_PROMISES_NOTIFICATIONS_V2:'true',EXPO_PUBLIC_PROMISES_QUIET_TIME_V2:'true',
 EXPO_PUBLIC_PROMISES_FEEDBACK_V1:'true',EXPO_PUBLIC_PROMISES_PROFILE_COUNTRY_V2:'true'};

test('refined introduction preserves three original palettes, intentional entry, decorative-only pattern and one Back arrow',async t=>{
 const app=await mount(t,{environment:config,firstUse:true,configured:true,width:320,fontScale:1.5,respond:()=>assert.fail('Unauthenticated introduction made a private request')});
 const background=()=>app.root.findByType('SafeAreaView').props.style.at(-1).backgroundColor;
 const decoration=()=>app.root.findAllByType('View').find(v=>v.props.importantForAccessibility==='no-hide-descendants'&&v.props.pointerEvents==='none');
 for(const [i,color,words] of [[0,'#4148E8','Welcome to Promises.'],[1,'#FFFFFF','Track your feelings.'],[2,'#11162B','Find comfort in']]){
  assert.equal(background(),color);app.has(words);
  const overlay=decoration();assert.ok(overlay);
  assert.equal(overlay.props.accessibilityElementsHidden,true);
  assert.equal(overlay.findAllByType('circle').length,6);
  for(const ring of overlay.findAllByType('circle'))assert.ok(ring.props.strokeOpacity<=.12);
  if(i<2)await app.tap('Next');
 }
 assert.equal(app.root.findAllByProps({accessibilityLabel:'Back'}).filter(v=>v.type==='Pressable').length,1);
 assert.doesNotMatch(app.screen(),/\bBack\b/);
 await app.back();app.has('Track your feelings.');await app.tap('Back');app.has('Welcome to Promises.');
 await app.tap('Skip');app.has('Welcome back');assert.equal(decoration(),undefined);
 assert.deepEqual(app.authLaunches,[]);assert.deepEqual(app.calls,[]);
 assert.doesNotMatch(app.screen(),/How are you feeling\?|guest access/i);
});

test('bootstrap SplashFrame is static and exposes distinct loading label with no interactive route',async t=>{
 const {SplashFrame}=loadScreen('Splash',{
  react:React,'react-native':{View:'View',Text:'Text',ActivityIndicator:'ActivityIndicator',
   StyleSheet:{create:s=>s,absoluteFill:{position:'absolute',top:0,bottom:0,left:0,right:0}}},
 },undefined,config);
 let tree;await act(async()=>{tree=create(React.createElement(SplashFrame,{title:'Welcome to Promises.',label:'Connecting to Promises'}));});
 t.after(()=>act(async()=>tree.unmount()));
 assert.equal(tree.root.findByType('ActivityIndicator').props.accessibilityLabel,'Connecting to Promises');
 assert.equal(tree.root.findAllByType('Pressable').length,0);
 const decorative=tree.root.findAllByType('View').find(v=>v.props.pointerEvents==='none');
 assert.ok(decorative);assert.equal(decorative.props.accessible,false);
});

function profileFixture(){
 const profile={name:'Ada',age:28,gender:'undisclosed',country:'GB'};
 const changes=[];
 const respond=({url,method,body})=>{
  if(url==='/v1/me'){
   if(method==='PUT'){changes.push(body);Object.assign(profile,body.profile);return Response.json({profile});}
   return Response.json({sync:true,access:'included',adFree:true,profileCountry:true,profile,history:[],journalLimit:2000});
  }
  if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
  if(url==='/v1/notifications')return Response.json({items:[],unread:0,next:null});
  return Response.json({},{status:503});
 };
 return {respond,changes};
}

test('grouped production settings keeps discoverable V3 routes while separating care from app feedback',async t=>{
 const {respond,changes}=profileFixture();
 const app=await mount(t,{environment:config,signedIn:true,width:320,fontScale:1.5,respond});
 await app.tap('you');app.has('Profile');await app.tap('Account settings');
 for(const label of ['Preferences','Prayer and faith','Account and privacy','App support','My default Bible','Reminders & Focus','My care requests','Send feedback','App lock','Storage and offline use','Explore faith','Manage account','Host studio','Sign out'])app.has(label);
 const text=app.screen();
 assert.ok(text.indexOf('Prayer and faith')<text.indexOf('My care requests'));
 assert.ok(text.indexOf('Account and privacy')>text.indexOf('My care requests'));
 assert.ok(text.indexOf('App support')<text.indexOf('Send feedback'));
 assert.doesNotMatch(text,/Plan and billing|Help and support/);
 assert.equal(app.root.findAllByType('Pressable').filter(i=>i.props.accessibilityLabel==='My default Bible').length,1);
 await app.tap('Reminders & Focus');app.has('Reminders & Focus');await app.back();app.has('Account settings');
 await app.tap('Storage and offline use');app.has('Storage and offline use');
 const beforeFiles=app.calls.length;await app.tap('Offline files');app.has('Not downloaded');
 assert.doesNotMatch(app.screen(),/Download prayer files/);assert.equal(app.calls.length,beforeFiles);
 await app.back();app.has('Storage and offline use');await app.back();app.has('Account settings');
 await app.tap('My care requests');app.has('Requests');await app.back();app.has('Account settings');
 assert.deepEqual(changes,[]);
});

test('profile back prompts before discarding a changed first name and does not write until saved',async t=>{
 const {respond,changes}=profileFixture();
 const app=await mount(t,{environment:config,signedIn:true,confirm:false,platform:'android',respond});
 await app.tap('you');await app.tap('Edit profile');
 const field=()=>app.root.findAllByType('TextInput').find(v=>v.props.accessibilityLabel==='First name');
 await act(async()=>field().props.onChangeText('A different name'));
 await app.tap('Back');
 assert.equal(app.alerts.at(-1).title,'Discard profile changes?');
 await app.chooseAlert('Keep editing');
 assert.equal(field().props.value,'A different name');
 await app.back();assert.equal(app.alerts.at(-1).title,'Discard profile changes?');
 await app.chooseAlert('Discard');app.has('Ada');assert.equal(changes.length,0);
 await app.tap('Edit profile');assert.equal(field().props.value,'Ada');
 await act(async()=>field().props.onChangeText('Amina'));
 await app.tap('Save changes');
 assert.equal(changes.length,1);assert.equal(changes[0].profile.name,'Amina');
 assert.equal(Object.hasOwn(changes[0].profile,'country'),false);
 app.has('Amina');
});
