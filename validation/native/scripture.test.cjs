const {mountMember}=require('./member-session.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {act,create}=require('react-test-renderer');
const {loadScreen,mount}=require('./harness.cjs');
const {chapterText}=require('../../modules/recommendations/index.mjs');
const chapter=chapterText({chapter:'PSA.46',ref:'Psalm 46:1'});
const url='https://www.bible.com/bible/206/PSA.46';

async function invitation(t,options={}) {
  const actions=[],links=[],alerts=[],shares=[],calls=[];
  const {ScriptureInvitation}=loadScreen('ScriptureInvitation',{
    react:React,
    ...(options.respond?{'./readChapter.mjs':{readChapter:(passage,version,request)=>request('/api/media?id=worried&chapter=WEB')}}:{}),
    'react-native':{
      View:'View',Text:'Text',Pressable:'Pressable',ScrollView:'ScrollView',Modal:'Modal',
      StyleSheet:{create:styles=>styles},
      useWindowDimensions:()=>options.dimensions||{height:874,width:402,fontScale:1},
      Alert:{alert:text=>alerts.push(text)},
      Linking:{openURL:async value=>{links.push(value);if(options.failLink)throw Error('No handler');}},
      Share:{share:async value=>{shares.push(value);if(options.failShare)throw Error('Unavailable');}},
    },
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView'},
    'expo-status-bar':{StatusBar:'StatusBar'},
    'react-native-svg':{SvgXml:'SvgXml'},
    '@expo/vector-icons/Feather':'Icon',
  });
  const props={
    pro:!!options.pro,offline:!!options.offline,display:options.display,initialPrayer:options.initialPrayer,
    miniPlayer:options.miniPlayer,onBack:()=>actions.push('back'),onListen:()=>actions.push('listen'),
    api:(...args)=>{calls.push(args);return options.respond?options.respond(...args):chapter;},
  };
  let tree;
  const element=patch=>React.createElement(ScriptureInvitation,{...props,...patch});
  await act(async()=>{tree=create(element({}));});
  t.after(async()=>{await act(async()=>tree.unmount());});
  const text=n=>n.findAllByType('Text').map(item=>item.children.join('')).join(' ');
  const button=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label||text(n)===label);
  const tap=async label=>{
    const item=button(label);
    assert.ok(item,'Missing button '+label);assert.ok(!item.props.disabled,'Disabled button '+label);
    await act(async()=>item.props.onPress());
  };
  return {actions,calls,alerts,links,shares,button,tap,text:()=>text(tree.root),tree,
    update:patch=>act(async()=>tree.update(element(patch)))};
}

test('Psalm 46 opens in the three-verse excerpt, shares only the verse and opens the actual WEB URL',async t=>{
  const view=await invitation(t);
  const content=view.text();
  assert.match(content,/Scripture Tt Psalm 46 World English Bible/);
  for(const line of chapter.text.split('\n\n').slice(0,3))assert.ok(content.includes(line));
  assert.doesNotMatch(content,/There is a river|Worried|Save to Journey/);
  assert.ok(view.button('Read chapter · WEB'));
  assert.equal(view.button('Larger reading text').props.accessibilityState.checked,false);
  await view.tap('Larger reading text');
  assert.equal(view.button('Larger reading text').props.accessibilityState.checked,true);
  await view.tap('Pray with this verse');
  assert.match(view.text(),/Heavenly Father, you know what is weighing on my mind/);
  await view.tap('Finish prayer');assert.doesNotMatch(view.text(),/Heavenly Father/);
  assert.deepEqual(view.shares,[]);assert.deepEqual(view.links,[]);assert.deepEqual(view.calls,[]);
  await view.tap('Share Psalm 46:1');
  assert.deepEqual(view.shares,[{message:'God is our refuge and strength, a very present help in trouble.\nPsalm 46:1 · WEB\n'+url}]);
  await view.tap('Continue in Bible.com');assert.deepEqual(view.links,[url]);
  await view.tap('Open player · Still');await view.tap('Back');
  assert.deepEqual(view.actions,['listen','back']);
  assert.deepEqual(view.calls,[]);
});

test('an explicit reading opens the bundled chapter, renders all 11 verses and closes it',async t=>{
  const view=await invitation(t,{pro:true});
  assert.deepEqual(view.calls,[]);
  await view.tap('Read chapter · WEB');
  assert.equal(view.calls.length,0);
  for(const line of chapter.text.split('\n\n'))assert.ok(view.text().includes(line));
  assert.match(view.text(),/World English Bible\s+·\s+WEB/);assert.doesNotMatch(view.text(),/Public Domain/);
  await view.tap('Close chapter');assert.doesNotMatch(view.text(),/There is a river/);
  assert.equal(view.calls.length,0);assert.deepEqual(view.shares,[]);
});

test('offline reading, prayer and text enlargement remain available without a request or an invented player state',async t=>{
  const view=await invitation(t,{pro:true,offline:true,initialPrayer:true,display:{large:true,contrast:true},
    dimensions:{width:320,height:568,fontScale:1.6},miniPlayer:React.createElement('SessionPlayer')});
  assert.equal(view.tree.root.findAllByType('SessionPlayer').length,1);
  assert.ok(!view.button('Open player · Still'));
  await view.tap('Read Psalm 46');
  assert.equal(view.button('Larger reading text').props.accessibilityState.checked,true);
  assert.ok(view.button('Continue in Bible.com').props.disabled);
  assert.match(view.text(),/Reconnect to continue/);
  assert.ok(view.button('Read chapter · WEB'));
  await view.tap('Pray with this verse');
  await act(async()=>view.tree.root.findByType('Modal').props.onRequestClose());
  assert.equal(view.tree.root.findAllByType('Modal').length,0);
  assert.deepEqual(view.calls,[]);assert.deepEqual(view.actions,[]);assert.deepEqual(view.links,[]);
});

test('incomplete chapter, failed native link and sharing all preserve the excerpt',async t=>{
  const view=await invitation(t,{pro:true,respond:()=>({...chapter,text:'1 partial response'}),failLink:true,failShare:true});
  await view.tap('Read chapter · WEB');assert.match(view.text(),/Couldn’t open this chapter/);
  await view.tap('Continue in Bible.com');await view.tap('Share Psalm 46:1');
  assert.deepEqual(view.alerts,['Couldn’t open Bible.com.','Couldn’t open sharing.']);
  assert.match(view.text(),/God is our refuge/);assert.doesNotMatch(view.text(),/partial response/);
});

test('leaving the passage aborts an active chapter read and late responses cannot extend the excerpt',async t=>{
  let resolve,pending;
  const view=await invitation(t,{pro:true,respond:()=>new Promise(done=>{resolve=done;})});
  await act(async()=>{pending=view.button('Read chapter · WEB').props.onPress();});
  assert.ok(view.button('Opening…').props.disabled);
  await view.update({moment:{...require('../../modules/recommendations/index.mjs').readings.find(r=>r.ref==='Psalm 46:1'),chapter:null}});
  assert.equal(view.calls[0][3].aborted,true);
  await act(async()=>{resolve(chapter);await pending;});
  assert.doesNotMatch(view.text(),/There is a river|Close chapter|Opening…/);
  assert.match(view.text(),/God is our refuge/);
});

test('the verse prayer never covers the device privacy curtain',async t=>{
  const view=await invitation(t);
  await view.tap('Pray with this verse');
  assert.equal(view.tree.root.findAllByType('Modal').length,1);
  await view.update({visible:false});
  assert.equal(view.tree.root.findAllByType('Modal').length,0);
  await view.update({visible:true});await view.tap('Finish prayer');
  assert.deepEqual(view.calls,[]);
});

test('Today → Scripture → prayer → Today never creates a mood or a Journey entry',async t=>{
  const app=await mountMember(t,{platform:'android'});
  await app.tap('Bible');app.has('World English Bible');
  await app.tap('Pray with this verse');app.has('Amen.');
  await app.tap('Finish prayer');
  await app.tap('Continue in Bible.com');assert.deepEqual(app.links,[url]);
  await app.tap('Share Psalm 46:1');assert.equal(app.shares.length,1);
  await app.tap('Back');app.has('How are you feeling?');
  await app.tap('journey');app.has('Choose a feeling to start your Journey.');
  assert.equal(app.calls.length,2);
});

test('a signed-in chapter opens offline and leaves Journey untouched',async t=>{
  const app=await mount(t,{signedIn:true,respond:({url,method,body,headers})=>{
    assert.equal(method,'GET');assert.equal(body,undefined);assert.equal(headers.authorization,'Bearer test-token');
    if(url==='/v1/me'||url==='/v1/me?access=1')return Response.json({profile:{},history:[],adFree:true,sync:true,access:'subscription'});
    assert.equal(url,'/v1/media?id=worried&chapter=WEB');return Response.json(chapter);
  }});
  await app.tap('Bible');assert.equal(app.calls.filter(c=>c.url.startsWith('/v1/media')).length,0);
  await app.tap('Read chapter · WEB');app.has('There is a river');
  await app.tap('Pray with this verse');
  await app.setAppState('background');
  assert.equal(app.root.findAllByType('Modal').length,0);
  await app.setAppState('active');
  app.has('Amen.');await app.back();
  app.has('Close chapter');await app.back();app.has('How are you feeling?');
  assert.equal(app.calls.filter(c=>c.url.startsWith('/v1/media')).length,0);
  assert.equal(app.calls.filter(c=>c.url.startsWith('/v1/entries')).length,0);
});

test('Scripture opens the approved player and a verse reached from the player returns there',async t=>{
  const app=await mountMember(t);
  await app.tap('Bible');await app.tap('Open player · Let go');
  app.has('Let go');app.has('Promises · Instrumental');
  assert.doesNotMatch(app.screen(),/Spotify|Hillsong Worship/i);
  await app.tap('Music queue');app.has('For this moment');
  const queued=app.root.findAllByType('Pressable').map(p=>p.props.accessibilityLabel)
    .filter(label=>label?.startsWith('Select queued song '));
  assert.equal(queued[0],'Select queued song Let go');
  await app.tap('Back');app.has('Let go');
  await app.tap('Read Psalm 46');app.has('World English Bible');
  await app.tap('Back');app.has('Let go');app.has('Promises · Instrumental');
  assert.deepEqual(app.deckEvents,[]);
  await app.tap('Minimise');app.has('How are you feeling?');
  assert.deepEqual(app.links,[]);assert.deepEqual(app.shares,[]);
  assert.equal(app.calls.length,2);
});
