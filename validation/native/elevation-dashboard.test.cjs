const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {mount,loadScreen}=require('./harness.cjs');
const environment={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
 EXPO_PUBLIC_PROMISES_DASHBOARD_V2:'true',EXPO_PUBLIC_PROMISES_NOTIFICATIONS_V2:'true'};

test('actual application entry point opens real-inbox route with unread badge, updates state, navigates to Journey, preserves old fixtures',async t=>{
 const id='a'.repeat(64);
 let unread=true;const mutations=[];
 const app=await mount(t,{signedIn:true,environment,respond:({url,method,body,headers})=>{
   if(url==='/v1/me')return Response.json({sync:true,adFree:true,access:'included',profile:{name:'Ada',age:24,gender:'undisclosed'},history:[],journalLimit:2000});
   if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
   if(url==='/v1/notifications'){
     assert.equal(headers.authorization,'Bearer test-token');
     if(method==='POST'){mutations.push(body);unread=body.action==='unread';}
     return Response.json({items:[{id,kind:'checkin',at:'2026-12-25T12:00:00.000Z',read:!unread,title:'Check-in saved',detail:'Your check-in is saved in Journey.',destination:'journey'}],unread:unread?1:0,next:null});
   }
   assert.fail('Unexpected request '+method+' '+url);
 }});
 for(const label of ['Music','Go live','Pray','Prayer partners','Saved verses','Explore faith','Reminders','Your personal promise'])app.has(label);
 await app.tap('Notifications · 1 unread');
 app.has('Check-in saved');
 await app.tap('Mark all read');
 assert.deepEqual(mutations,[{action:'readAll'}]);
 await app.tap('Mark unread');
 assert.deepEqual(mutations.at(-1),{action:'unread',id});
 await app.tap('Unread: Check-in saved');
 assert.deepEqual(mutations.at(-1),{action:'read',id});
 app.has('Journey');
 await app.tap('Today');
 await app.tap('Notifications · No unread');
 app.has('Check-in saved');
 await app.tap('Listening activity');
 app.has('No activity yet');
});

test('dashboard refines greeting by exactly 15 percent and supports fold rhythm, while flags-off retains original size and route',async t=>{
 for(const width of [320,390,600]){
  const mocks={react:React,'react-native':{View:'View',ScrollView:'ScrollView',Pressable:'Pressable',Text:'Text',
    useWindowDimensions:()=>({width,height:844,fontScale:1}),StyleSheet:{create:s=>s}},
    '@expo/vector-icons/Feather':'Icon',
    'react-native-svg':{default:'Svg',SvgXml:'SvgXml',Path:'Path',__esModule:true}};
  const runs=[];
  for(const config of [{},environment]){
   const {Today}=loadScreen('Today',mocks,undefined,config);
   const routes=[];let tree;
   await act(async()=>{tree=create(React.createElement(Today,{signedIn:true,name:'Ada',go:id=>routes.push(id)}));});
   const text=tree.root.findAllByType('Text').find(n=>n.props.accessibilityRole==='header'&&n.children.join('').startsWith('Good '));
   const style=Object.assign({},...text.props.style.filter(Boolean));
   const bell=tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel==='Recent activity');
   await act(async()=>bell.props.onPress());assert.deepEqual(routes,['activity']);
   runs.push(style.fontSize);
   await act(async()=>tree.unmount());
  }
  assert.equal(runs[1],runs[0]*.85);
 }
});
test('optional country picker searches, stores canonical ISO code, and clears without inferring location',async t=>{
 const profile={name:'Ada',age:30,gender:'undisclosed',country:'NG'},calls=[];
 let stored={...profile};
 const mocks={react:React,'./Glyph':{Glyph:'Icon'},'./DeviceGate':{useScreenLock:()=>({enabled:false})},
  'react-native':{View:'View',Text:'Text',TextInput:'TextInput',Pressable:'Pressable',ScrollView:'ScrollView',
    Modal:({visible,children})=>visible?children:null,FlatList:({data,renderItem})=>data.map(item=>React.createElement(React.Fragment,{key:item[0]},renderItem({item}))),
    BackHandler:{addEventListener:()=>({remove(){}})},KeyboardAvoidingView:'KeyboardAvoidingView',Platform:{OS:'ios'},
    useWindowDimensions:()=>({width:390,height:844,fontScale:1}),StyleSheet:{create:s=>s}},
  'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'}};
 const {MemberProfile}=loadScreen('MemberProfile',mocks,undefined,{EXPO_PUBLIC_PROMISES_PROFILE_COUNTRY_V2:'true'});
 const api=async(url,method,data)=>{
   calls.push({url,method,data});
   if(method==='PUT'){stored={...stored,...data.profile};return {profile:stored};}
   return {sync:true,profile:stored};
 };
 let tree;const render=extra=>React.createElement(MemberProfile,{account:{userId:'owner',sync:true,api,profileCountry:true},profile:stored,onSave:()=>{},onClose:()=>{},initialEdit:true,...extra});
 await act(async()=>{tree=create(render({account:{userId:'owner',sync:true,api,profileCountry:false}}));});
 assert.ok(!tree.root.findAllByType('Pressable').some(n=>n.props.accessibilityLabel==='Country (optional)'));
 await act(async()=>tree.unmount());
 await act(async()=>{tree=create(render({}));});
 t.after(()=>act(async()=>tree.unmount()));
 const tap=async value=>{
  const row=tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===value||n.findAllByType('Text').map(x=>x.children.join('')).join(' ')===value);
  assert.ok(row,'Missing '+value);await act(async()=>row.props.onPress());
 };
 await tap('Country (optional)');
 const search=tree.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel==='Search countries');
 await act(async()=>search.props.onChangeText('United Kingdom'));
 await tap('United Kingdom');
 await tap('Save changes');assert.equal(calls[0].data.profile.country,'GB');
 await tap('Edit profile');await tap('Country (optional)');await tap('Prefer not to say / clear');await tap('Save changes');
 assert.equal(calls.filter(c=>c.method==='PUT').at(-1).data.profile.country,null);
});

test('native country capability mismatch leaves normal settings writable and retains other approved routes',async t=>{
 const patchCalls=[];let profile={name:'Ada',age:30,gender:'undisclosed',country:'NG'};
 const env={EXPO_PUBLIC_API_URL:'https://promises.invalid',EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_test_fake',
  EXPO_PUBLIC_PROMISES_PROFILE_COUNTRY_V2:'true',EXPO_PUBLIC_PROMISES_PROFILE_SYNC_V2:'true'};
 const app=await mount(t,{signedIn:true,environment:env,respond:({url,method,body})=>{
   if(url==='/v1/me'){
     if(method==='PUT'){patchCalls.push(body);assert.ok(!Object.hasOwn(body.profile,'country'));profile={...profile,...body.profile};return Response.json({profile});}
     return Response.json({sync:true,access:'free',adFree:false,profile,history:[],journalLimit:140});
   }
   if(url==='/v1/operations')return Response.json({version:'v1',consent:{version:'v1'},ministers:[],requests:[]});
   assert.fail(url);
 }});
 await app.tap('you');await app.tap('Account settings');await app.tap('Reading and display');
 await app.tap('6 days');await app.tap('Save settings');
 assert.equal(patchCalls.length,1);assert.equal(patchCalls[0].profile.goal,6);assert.equal(profile.country,'NG');
 app.has('How are you feeling?');app.has('Explore faith');
});
