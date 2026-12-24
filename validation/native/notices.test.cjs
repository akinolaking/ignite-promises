const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {mount,loadScreen}=require('./harness.cjs');

const legacy={profile:{},history:[],adFree:false,sync:true,access:'free'};
const sections={terms:'Terms and conditions',privacy:'Privacy and data use',ai:'AI notice',providers:'Third-party services'};
const unavailable=()=>Response.json({}, {status:503});

test('the member gate blocks signed-out access even with stale account permissions',async t=>{
  const {MemberGate}=loadScreen('MemberCare',{react:React,'./Arrival':{},'./MemberProfile':{},
    './DeviceGate':{useDeviceVisible:()=>true},'expo-secure-store':{},'expo-crypto':{},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},'react-native-svg':{},
    '@expo/vector-icons/Feather':'Icon','react-native':{Text:'Text',StyleSheet:{create:value=>value}}});
  let tree;
  const account={userId:null,operations:true,api:()=>assert.fail('Signed-out members cannot load private notices')};
  await act(async()=>{tree=create(React.createElement(MemberGate,{account},()=>assert.fail('Opened the member area')));});
  t.after(async()=>{await act(async()=>tree.unmount());});
  assert.equal(tree.root.findByType('Text').children.join(''),'Sign in to continue.');
});

for(const down of [true,false]){
  test('read-only data choices remain available with '+(down?'a failed account lookup':'a legacy account'),async t=>{
    const app=await mount(t,{signedIn:true,respond:({method,url})=>{
      assert.equal(method,'GET');
      return !down&&url.startsWith('/v1/me')&&!url.startsWith('/v1/media')?Response.json(legacy):unavailable();
    }});
    if(!down){await app.tap('you');await app.tap('Privacy and data');}
    if(down){
      app.has('We couldn’t verify this account');
      app.has('You can still read the notices here.');
      app.has('Reconnect to verify your account.');
      assert.doesNotMatch(app.screen(), /Continue .*guest/);
    }else app.has('you can’t change your data choices right now');
    await app.tap(sections.privacy);
    app.has('Your check-ins can include personal details about your feelings and faith.');
    app.has('Clearing Journey does not erase separate support requests');
    assert.equal(app.root.findAllByProps({accessibilityRole:'checkbox'}).length,0);
    await app.tap('Close notice');
    assert.doesNotMatch(app.screen(),/Your check-ins can include personal details about your feelings and faith/);
    assert.deepEqual(app.links,[]);
  });
}

test('offline signed-in notices match every published paragraph, heading, address and edition without opening a browser',async t=>{
  const file=readFileSync(join(__dirname,'../../web/operations-notices.html'),'utf8');
  const edition=file.match(/<small>(.*?)<\/small>/)[1];
  const app=await mount(t,{signedIn:true,online:false,respond:unavailable});
  app.has('We couldn’t verify this account');
  assert.doesNotMatch(app.screen(), /Continue .*guest/);
  const callsAtOpen=app.calls.length;
  for(const [section,label] of Object.entries(sections)){
    const expanded=()=>app.root.findByProps({accessibilityLabel:label}).props.accessibilityState.expanded;
    assert.equal(expanded(),false);
    await app.tap(label);
    assert.equal(expanded(),true);
    app.has(edition);
    assert.doesNotMatch(app.screen(),/Spotify|Guest check-ins|Testing programme|This pilot|invited testers/i);
    const source=file.split('<section id="'+section+'">')[1].split('</section>')[0];
    const rows=[...source.matchAll(/<(h3|p)\b[^>]*>(.*?)<\/\1>/gs)];
    assert.ok(rows.length>0);
    for(const [,tag,html] of rows){
      const line=html.replace(/<[^>]*>/g,'');
      assert.ok(app.screen().includes(line),'Missing '+section+' '+tag+' '+line.slice(0,60));
    }
    for(const [,target] of source.matchAll(/href="([^"]+)"/g)){
      app.has(target.replace(/^mailto:/,'').split('?')[0]);
    }
    await app.tap('Close notice');
    assert.equal(expanded(),false);
  }
  assert.deepEqual(app.links,[]);
  assert.equal(app.calls.length,callsAtOpen);
});

test('online members can open every notice without leaving Promises',async t=>{
  const app=await mount(t,{testingHost:true,signedIn:true,respond:({method,url})=>{
    assert.equal(method,'GET');
    return url.startsWith('/v1/media')?unavailable():Response.json(legacy);
  }});
  await app.tap('you');await app.tap('Privacy and data');
  for(const label of Object.values(sections)){
    await app.tap(label);
    app.has('Related notices');
    await app.tap('Close notice');
  }
  assert.deepEqual(app.links,[]);
});

async function noticesView(t,props,openURL){
  const {Notices}=loadScreen('MemberCare',{react:React,'./Arrival':{},'./MemberProfile':{},'./DeviceGate':{},'expo-secure-store':{},'expo-crypto':{},'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
    'react-native-svg':{},'@expo/vector-icons/Feather':'Icon','react-native':{
      Modal:'Modal',ScrollView:'ScrollView',View:'View',Text:'Text',Pressable:'Pressable',StyleSheet:{create:value=>value},Linking:{openURL}
    }});
  let tree;
  await act(async()=>{tree=create(React.createElement(Notices,props));});
  t.after(async()=>{await act(async()=>tree.unmount());});
  const text=node=>node.findAllByType('Text').map(row=>row.children.join('')).join(' ');
  const press=label=>act(async()=>{await tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n)===label).props.onPress();});
  return {press,screen:()=>text(tree.root)};
}

test('without any account configuration all four notices remain available locally',async t=>{
  const links=[];
  const {press,screen}=await noticesView(t,{},async url=>links.push(url));
  for(const label of Object.values(sections)){
    await press(label);
    assert.match(screen(),/Related notices/);
    assert.doesNotMatch(screen(),/Try the online notice again|You can still read the notices here/);
    await press('Close notice');
  }
  assert.deepEqual(links,[]);
});

test('a signup notice keeps related notices in the same sheet and returns without losing the form',async t=>{
  const app=await mount(t,{signedIn:true,testingHost:true,platform:'android',respond:({method,url})=>{
    assert.equal(method,'GET');
    if(url.startsWith('/v1/media'))return unavailable();
    if(url.startsWith('/v1/me'))return Response.json({...legacy,journalLimit:140});
    return Response.json({version:'2026-12-14.2',consent:null});
  }});
  const field=()=>app.root.findByProps({accessibilityLabel:'First name'});
  await act(async()=>field().props.onChangeText('Avery'));
  await app.tap('Terms');
  app.has('Promises is a Christian reflection and worship app');
  for(const [title,line] of [[sections.ai,'Before a check-in'],[sections.providers,'Clerk manages'],[sections.privacy,'On this phone']]){
    await app.tap(title);
    app.has(line);
    assert.equal(app.root.findAllByType('Modal').length,1);
    if(title===sections.ai)await app.back();
    else await app.tap('Back to Terms and conditions');
    assert.ok(!app.screen().includes(line));
  }
  await app.tap('Close notice');
  assert.equal(field().props.value,'Avery');
  assert.deepEqual(app.links,[]);
});

test('a failed consent status request allows reading notices before retrying without changing consent',async t=>{
  let attempts=0;
  const app=await mount(t,{signedIn:true,respond:({url,method})=>{
    assert.equal(method,'GET');
    if(url.startsWith('/v1/media'))return unavailable();
    if(url.startsWith('/v1/me'))return Response.json({...legacy,journalLimit:140});
    assert.equal(url,'/v1/operations');
    return ++attempts===1?unavailable():Response.json({version:'2026-12-14.2',consent:{version:'2026-12-14.2'}});
  }});
  app.has('Your notices couldn’t load.');
  assert.doesNotMatch(app.screen(), /Continue .*guest/);
  await app.tap(sections.privacy);
  app.has('Your check-ins can include personal details about your feelings and faith.');
  await app.tap('Close notice');
  assert.equal(attempts,1);
  await app.tap('Try again');
  app.has('What should we call you?');
  assert.equal(app.disabled('Finish setting up'),true);
  assert.equal(attempts,2);
  assert.deepEqual(app.links,[]);
});

test('newer terms cannot be accepted using an older copy bundled with the app',async t=>{
  const app=await mount(t,{signedIn:true,respond:({method,url})=>{
    assert.equal(method,'GET');
    if(url.startsWith('/v1/media'))return unavailable();
    if(url.startsWith('/v1/me'))return Response.json({...legacy,journalLimit:140});
    return Response.json({version:'2027-01-19.1',consent:null});
  }});
  app.has('Your notices have changed');
  app.has('Sign out');app.has('Delete account');
  assert.equal(app.root.findAllByProps({accessibilityRole:'checkbox'}).length,0);
  assert.deepEqual(app.links,[]);
});

test('reconnecting from a cached session keeps the member screen mounted and uses fresh consent',async t=>{
  const {MemberGate}=loadScreen('MemberCare',{react:React,'./Arrival':{},'./MemberProfile':{},
    './DeviceGate':{useDeviceVisible:()=>true},'expo-secure-store':{},'expo-crypto':{},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},'react-native-svg':{},
    '@expo/vector-icons/Feather':'Icon','react-native':{Text:'Text',StyleSheet:{create:value=>value}}});
  const version='2026-12-14.2';
  const account={userId:'member',operations:true,profile:{name:'Ada',age:32,gender:'undisclosed'},
    cache:{allowed:()=>true},cacheState:{version},api:()=>assert.fail('Duplicate operations request')};
  let mounts=0;
  function Member({home}){
    React.useEffect(()=>{mounts++;},[]);
    return React.createElement('Text',null,home.workspaces.join(',')||'offline');
  }
  const render=props=>React.createElement(MemberGate,{account:{...account,...props}},
    home=>React.createElement(Member,{home}));
  let tree;
  await act(async()=>{tree=create(render({fromCache:true}));});
  t.after(async()=>{await act(async()=>tree.unmount());});
  assert.equal(tree.root.findByType('Text').children[0],'offline');
  await act(async()=>tree.update(render({resumeHome:{version,consent:{version},workspaces:['ministry']}})));
  assert.equal(tree.root.findByType('Text').children[0],'ministry');
  assert.equal(mounts,1);
});
